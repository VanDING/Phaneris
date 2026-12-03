import { randomUUID } from 'node:crypto';
/**
 * Centralized MCP Client Pool
 *
 * Owns all MCP source connections in the main Electron process.
 * All backends (Claude, Pi) receive proxy tool definitions
 * and route tool calls through this pool instead of managing MCP connections
 * themselves.
 *
 * Benefits:
 * - One MCP code path for all backends
 * - Shared clients across sessions (e.g., same Linear connection)
 * - No credential cache files — main process has direct access
 * - Runtime source switching without session restart
 */

import { CraftMcpClient, type McpClientConfig, type PoolCallToolOptions, type PoolClient } from './client.ts';
import { ApiSourcePoolClient } from './api-source-pool-client.ts';
import { proxyToolName } from './proxy-tool-name.ts';
import type { AgentMcpServerConfig } from '../agent/backend/types.ts';
import type { Tool, Resource, ResourceTemplate } from '@earendil-works/pi-mcp';
import type { Prompt, ContentBlock } from '@modelcontextprotocol/sdk/types.js';
import type { PoolRequestOptions } from './client.ts';
import type { PiProxyToolDefinition, PiProxyToolResult } from '../agent/backend/pi/protocol.ts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { isLocalMcpEnabled } from '../workspaces/storage.ts';
import { guardLargeResult } from '../utils/large-response.ts';
import {
  saveBinaryResponse,
  detectExtensionFromMagic,
  getMimeExtension,
  sanitizeFilename,
} from '../utils/binary-detection.ts';

/**
 * Proxy tool definition — the format passed to backends for registration.
 * Uses mcp__{slug}__{toolName} naming convention.
 */
export interface ProxyToolDef extends PiProxyToolDefinition {}

/**
 * Result of an MCP tool call, matching the subprocess protocol format.
 */
export interface McpToolResult extends PiProxyToolResult {
  /** Source slug for error attribution (set on failure) */
  sourceSlug?: string;
}

/**
 * Convert AgentMcpServerConfig (used by backend types) to CraftMcpClient config.
 */
function agentMcpConfigToClientConfig(config: AgentMcpServerConfig): McpClientConfig | null {
  if (config.type === 'http' || config.type === 'sse') {
    return {
      transport: 'http',
      protocol: config.protocol,
      url: config.url,
      headers: config.headers,
    };
  }
  if (config.type === 'stdio') {
    return {
      transport: 'stdio',
      protocol: config.protocol,
      command: config.command,
      args: config.args,
      env: config.env,
      cwd: config.cwd,
    };
  }
  return null;
}

/**
 * Check if an MCP source's config has changed in a way that requires reconnection.
 * Compare the fields actually passed to the connection transport.
 */
function mcpConfigChanged(oldConfig: AgentMcpServerConfig, newConfig: AgentMcpServerConfig): boolean {
  return connectionSignature(oldConfig) !== connectionSignature(newConfig);
}

function connectionSignature(config: AgentMcpServerConfig): string {
  if (config.type === 'stdio') {
    return JSON.stringify({ type: config.type, protocol: config.protocol ?? 'auto', command: config.command, args: config.args ?? [],
      env: Object.entries(config.env ?? {}).sort(([a], [b]) => a.localeCompare(b)), cwd: config.cwd });
  }
  // HTTP header names are case-insensitive; record insertion order is irrelevant.
  const headers = [...new Headers(config.headers).entries()];
  return JSON.stringify({ type: config.type, protocol: config.protocol ?? 'auto', url: config.url, headers });
}

function snapshotMcpConfig(config: AgentMcpServerConfig): AgentMcpServerConfig {
  if (config.type === 'stdio') {
    return { ...config, args: config.args ? [...config.args] : undefined,
      env: config.env ? { ...config.env } : undefined, envVars: config.envVars ? [...config.envVars] : undefined };
  }
  return { ...config, headers: config.headers ? { ...config.headers } : undefined };
}

export class McpClientPool {
  /** Active MCP clients keyed by source slug */
  private clients = new Map<string, PoolClient>();

  /** Configs used for active MCP connections (for change detection during sync) */
  protected activeConfigs = new Map<string, AgentMcpServerConfig>();

  private connecting = new Map<string, {
    config?: AgentMcpServerConfig; server?: McpServer; client?: PoolClient; promise: Promise<void>;
  }>();
  private closing = new Map<string, Promise<void>>();

  /** Cached tool lists keyed by source slug */
  private toolCache = new Map<string, Tool[]>();
  private features = new Map<string, McpSourceFeatures>();
  private featureProbes = new Map<string, Promise<void>>();

  /** Proxy tool name → { slug, originalName } (e.g., "mcp__linear__createIssue" → { slug: "linear", originalName: "createIssue" }) */
  private proxyTools = new Map<string, { slug: string; originalName: string }>();

  /** Optional debug logger */
  private debugFn: ((msg: string) => void) | undefined;

  /** Workspace root path for local MCP filtering */
  private workspaceRootPath?: string;

  /** Session storage path for saving large responses */
  private sessionPath?: string;

  /** Summarize callback for large response handling */
  private summarizeCallback?: (prompt: string) => Promise<string | null>;

  /** Called after sync() connects/disconnects sources, so clients can be notified */
  onToolsChanged?: () => void;
  private readonly toolListListeners = new Set<() => void>();

  subscribeToolListChanges(listener: () => void): () => void {
    this.toolListListeners.add(listener);
    return () => { this.toolListListeners.delete(listener); };
  }

  constructor(options?: { debug?: (msg: string) => void; workspaceRootPath?: string; sessionPath?: string }) {
    this.debugFn = options?.debug;
    this.workspaceRootPath = options?.workspaceRootPath;
    this.sessionPath = options?.sessionPath;
  }

  /**
   * Set the summarize callback for large response handling.
   * Typically called after agent creation: pool.setSummarizeCallback(agent.getSummarizeCallback())
   */
  setSummarizeCallback(fn: (prompt: string) => Promise<string | null>): void {
    this.summarizeCallback = fn;
  }

  private debug(msg: string): void {
    this.debugFn?.(`[McpClientPool] ${msg}`);
  }

  // ============================================================
  // Connection Lifecycle
  // ============================================================

  protected createRemoteClient(_slug: string, config: McpClientConfig): PoolClient {
    return new CraftMcpClient(config);
  }

  /**
   * Register a client: connect, cache tools, build proxy mappings.
   * Shared logic for both remote MCP and in-process API sources.
   */
  protected async registerClient(slug: string, client: PoolClient, isCurrent: () => boolean = () => true): Promise<void> {
    let dirty = false;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing || this.clients.get(slug) !== client) return;
      refreshing = true;
      try {
        while (dirty && this.clients.get(slug) === client) {
          dirty = false;
          const updated = await client.listTools();
          if (this.clients.get(slug) !== client) return;
          this.replaceTools(slug, updated);
          this.onToolsChanged?.();
          for (const listener of this.toolListListeners) listener();
        }
      } catch (error) {
        this.debug(`Could not refresh tools for ${slug}: ${errorMessage(error)}`);
      } finally {
        refreshing = false;
        if (dirty && this.clients.get(slug) === client) void refresh();
      }
    };
    client.onToolListChanged = () => { dirty = true; void refresh(); };
    const tools = await client.listTools();
    if (!isCurrent()) throw new Error(`MCP connection cancelled: ${slug}`);
    this.clients.set(slug, client);
    this.replaceTools(slug, tools);
    if (dirty) void refresh();
    this.debug(`Connected source ${slug}: ${tools.length} tools`);
    const probe = this.probeFeatures(slug, client).then(features => {
      if (this.clients.get(slug) === client && features) this.features.set(slug, features);
    }).catch(error => this.debug(`Feature probe failed for ${slug}: ${String(error)}`));
    this.featureProbes.set(slug, probe);
  }

  private replaceTools(slug: string, tools: Tool[]): void {
    for (const [name, entry] of this.proxyTools) {
      if (entry.slug === slug) this.proxyTools.delete(name);
    }
    this.toolCache.set(slug, tools);

    for (const tool of tools) {
      const proxyName = proxyToolName(slug, tool.name);
      const existing = this.proxyTools.get(proxyName);
      if (existing && existing.originalName !== tool.name) {
        // Two distinct MCP tool names sanitized to the same proxy name (e.g.
        // `pat.batch` and `pat_batch`). Keep the first; a silent overwrite would
        // route later calls to the wrong original tool (#864). Known limitation:
        // the skipped tool is not callable this session — deterministic
        // disambiguation (suffixing) is a possible follow-up if this ever hits
        // a real server. Warn loudly so a "missing" tool is diagnosable.
        console.warn(`[McpClientPool] Proxy name collision on ${proxyName} (source ${slug}): keeping ${existing.originalName}, skipping ${tool.name} — the skipped tool will not be callable`);
        this.debug(`Proxy name collision on ${proxyName}: keeping ${existing.originalName}, skipping ${tool.name}`);
        continue;
      }
      this.proxyTools.set(proxyName, { slug, originalName: tool.name });
    }
  }

  /**
   * Connect to an MCP source server (remote HTTP/SSE/stdio).
   * If already connected, this is a no-op.
   */
  async connect(slug: string, config: AgentMcpServerConfig): Promise<void> {
    if (this.clients.has(slug)) return;
    const snapshot = snapshotMcpConfig(config);
    const clientConfig = agentMcpConfigToClientConfig(snapshot);
    if (!clientConfig) {
      this.debug(`Unknown MCP server type for ${slug}: ${(config as { type: string }).type}`);
      return;
    }
    await this.connectClient(slug, () => this.createRemoteClient(slug, clientConfig), snapshot);
  }

  /**
   * Connect to an in-process MCP server (API source) via in-memory transport.
   */
  async connectInProcess(slug: string, mcpServer: McpServer): Promise<void> {
    if (this.clients.has(slug)) return;
    await this.connectClient(slug, () => new ApiSourcePoolClient(mcpServer), undefined, mcpServer);
  }

  private connectClient(slug: string, createClient: () => PoolClient, config?: AgentMcpServerConfig, server?: McpServer): Promise<void> {
    const existing = this.connecting.get(slug);
    if (existing && (config ? !!existing.config && !mcpConfigChanged(existing.config, config) : !existing.config && server === existing.server)) {
      return existing.promise;
    }

    const previous = this.disconnect(slug);
    const attempt = { config, server, client: undefined as PoolClient | undefined, promise: Promise.resolve() };
    this.connecting.set(slug, attempt);
    const isCurrent = () => this.connecting.get(slug) === attempt;
    attempt.promise = (async () => {
      try {
        await previous;
        if (!isCurrent()) throw new Error(`MCP connection cancelled: ${slug}`);
        const client = attempt.client = createClient();
        try {
          await this.registerClient(slug, client, isCurrent);
          if (!isCurrent()) throw new Error(`MCP connection cancelled: ${slug}`);
          if (config) this.activeConfigs.set(slug, config);
        } catch (error) {
          await client.close().catch(() => {});
          throw error;
        }
      } finally {
        if (isCurrent()) this.connecting.delete(slug);
      }
    })();
    return attempt.promise;
  }

  /**
   * Ensure one source is connected with the given config, without touching
   * other pool members (unlike sync(), which reconciles the full set).
   * Reconnects when the config changed (e.g. refreshed OAuth token), and
   * applies the same local-MCP gate as sync(): stdio configs are refused
   * when local MCP is disabled for this workspace.
   *
   * @throws Error for stdio configs while local MCP is disabled, and on
   *   connection failure (propagated from connect()).
   */
  async ensureConnected(slug: string, config: AgentMcpServerConfig): Promise<void> {
    if (config.type === 'stdio' && this.workspaceRootPath && !isLocalMcpEnabled(this.workspaceRootPath)) {
      throw new Error(`Local MCP is disabled for this workspace — cannot connect stdio source "${slug}"`);
    }

    const pending = this.connecting.get(slug);
    if (pending) {
      const snapshot = snapshotMcpConfig(config);
      const clientConfig = agentMcpConfigToClientConfig(snapshot);
      if (clientConfig) await this.connectClient(slug, () => this.createRemoteClient(slug, clientConfig), snapshot);
      return;
    }
    if (this.clients.has(slug)) {
      const oldConfig = this.activeConfigs.get(slug);
      if (!oldConfig || !mcpConfigChanged(oldConfig, config)) return;
      this.debug(`Config changed for ${slug}, reconnecting with fresh credentials`);
      const snapshot = snapshotMcpConfig(config);
      const clientConfig = agentMcpConfigToClientConfig(snapshot);
      if (clientConfig) await this.connectClient(slug, () => this.createRemoteClient(slug, clientConfig), snapshot);
      return;
    }

    await this.connect(slug, config);
  }

  /**
   * Disconnect a source and remove its tools from the pool.
   */
  async disconnect(slug: string): Promise<void> {
    const pending = this.connecting.get(slug);
    this.connecting.delete(slug);
    const client = this.clients.get(slug);
    this.clients.delete(slug);

    // Remove proxy tool entries for this slug
    for (const [proxyName, info] of this.proxyTools) {
      if (info.slug === slug) this.proxyTools.delete(proxyName);
    }
    this.toolCache.delete(slug);
    this.features.delete(slug);
    this.featureProbes.delete(slug);
    this.activeConfigs.delete(slug);
    const previous = this.closing.get(slug);
    const clients = new Set([client, pending?.client].filter((value): value is PoolClient => !!value));
    const closing = Promise.allSettled([
      previous, pending?.promise, ...[...clients].map(value => value.close()),
    ]).then(() => {});
    this.closing.set(slug, closing);
    try { await closing }
    finally { if (this.closing.get(slug) === closing) this.closing.delete(slug) }
    this.debug(`Disconnected source: ${slug}`);
  }

  /**
   * Disconnect all sources and clear all state.
   */
  async disconnectAll(): Promise<void> {
    const slugs = new Set([...this.clients.keys(), ...this.connecting.keys(), ...this.closing.keys()]);
    await Promise.all([...slugs].map(slug => this.disconnect(slug)));
    this.debug('Disconnected all MCP clients');
  }

  // ============================================================
  // Sync: Reconcile active sources
  // ============================================================

  /**
   * Sync the pool to match a desired set of MCP + API sources.
   * Connects new sources, disconnects removed ones, keeps existing ones.
   *
   * @param mcpServers - Map of slug → config for desired MCP sources
   * @param apiServers - Map of slug → in-process McpServer for desired API sources
   * @returns List of slugs that failed to connect
   */
  async sync(
    mcpServers: Record<string, AgentMcpServerConfig>,
    apiServers: Record<string, McpServer> = {}
  ): Promise<string[]> {
    // Filter out stdio sources when local MCP is disabled for this workspace.
    const localEnabled = !this.workspaceRootPath || isLocalMcpEnabled(this.workspaceRootPath);
    const filteredMcp: Record<string, AgentMcpServerConfig> = {};
    for (const [slug, config] of Object.entries(mcpServers)) {
      if (config.type === 'stdio' && !localEnabled) {
        this.debug(`Filtering out stdio source "${slug}" (local MCP disabled)`);
        continue;
      }
      filteredMcp[slug] = config;
    }

    // API server values are McpServer instances directly
    const apiSlugs = new Map<string, McpServer>(Object.entries(apiServers));

    const desiredSlugs = new Set([...Object.keys(filteredMcp), ...apiSlugs.keys()]);
    const currentSlugs = new Set([...this.clients.keys(), ...this.connecting.keys()]);
    const failures: string[] = [];

    // Disconnect sources no longer desired — run in parallel, failures are non-fatal.
    await Promise.all(
      [...currentSlugs].filter(slug => !desiredSlugs.has(slug)).map(slug => this.disconnect(slug))
    );

    // Build a list of (slug, connectFn) pairs for sources that need to come up.
    // Changed sources (token refresh, URL change) are disconnected first, then
    // queued alongside new sources so all connections run concurrently.
    const toConnect: Array<{ slug: string; connectFn: () => Promise<void> }> = [];

    // Connect new MCP sources + reconnect existing ones whose config changed (e.g. refreshed token)
    for (const [slug, config] of Object.entries(filteredMcp)) {
      toConnect.push({ slug, connectFn: () => this.ensureConnected(slug, config) });
    }

    // Connect new API sources (in-process McpServer instances keyed by slug)
    for (const [slug, server] of apiSlugs) {
      if (!this.clients.has(slug)) {
        toConnect.push({ slug, connectFn: () => this.connectInProcess(slug, server) });
      }
    }

    // Connect all new/reconnected sources in parallel and collect failures.
    const connectResults = await Promise.allSettled(toConnect.map(({ connectFn }) => connectFn()));
    connectResults.forEach((result, i) => {
      if (result.status === 'rejected') {
        const slug = toConnect[i]!.slug;
        const msg = result.reason instanceof Error ? result.reason.message : String(result.reason);
        console.warn(`[McpClientPool] Failed to connect source "${slug}": ${msg}`);
        this.debug(`Failed to connect source ${slug}: ${msg}`);
        failures.push(slug);
      }
    });

    this.onToolsChanged?.();
    return failures;
  }

  // ============================================================
  // Tool Discovery
  // ============================================================

  /**
   * Get cached tools for a source. Returns empty array if not connected.
   */
  getTools(slug: string): Tool[] {
    return this.toolCache.get(slug) || [];
  }

  /**
   * Get all connected source slugs.
   */
  getConnectedSlugs(): string[] {
    return Array.from(this.clients.keys());
  }

  /**
   * Check if a source is connected.
   */
  isConnected(slug: string): boolean {
    return this.clients.has(slug);
  }

  /**
   * Generate proxy tool definitions for all connected sources (or a subset).
   * These are passed to backends for tool registration.
   */
  getProxyToolDefs(slugs?: string[]): ProxyToolDef[] {
    const targetSlugs = slugs || Array.from(this.toolCache.keys());
    const defs: ProxyToolDef[] = [];
    const seen = new Set<string>();

    for (const slug of targetSlugs) {
      const tools = this.toolCache.get(slug) || [];
      for (const tool of tools) {
        const name = proxyToolName(slug, tool.name);
        // Skip a name that collided after sanitization — keep the first, matching
        // registerClient so the emitted defs and the dispatch map stay in sync (#864).
        if (seen.has(name)) continue;
        seen.add(name);
        // Strip $schema — AJV (Pi agent) fails on unregistered meta-schema URIs.
        // Same pattern as getToolDefsAsJsonSchema() in tool-defs.ts.
        const { $schema, ...cleanSchema } = (tool.inputSchema as Record<string, unknown>) || {};
        defs.push({
          name,
          sourceToolName: tool.name,
          description: tool.description || `Tool from ${slug}`,
          inputSchema: Object.keys(cleanSchema).length > 0 ? cleanSchema : { type: 'object', properties: {} },
          ...(tool.outputSchema ? { outputSchema: tool.outputSchema as Record<string, unknown> } : {}),
          ...(tool.annotations ? { annotations: tool.annotations } : {}),
          namespace: { name: `mcp__${slug}`, description: `Connected source: ${slug}` },
          // Discovery replaces the growing per-request schema dump.
          exposure: 'deferred',
        });
      }
    }

    return defs;
  }

  // ============================================================
  // Tool Execution
  // ============================================================

  /**
   * Execute an MCP tool by its proxy name (mcp__{slug}__{toolName}).
   * Returns a result matching the subprocess protocol format.
   */
  async callTool(proxyName: string, args: Record<string, unknown>, options?: PoolCallToolOptions): Promise<McpToolResult> {
    const info = this.proxyTools.get(proxyName);
    if (!info) {
      return {
        content: `Unknown MCP proxy tool: ${proxyName}`,
        isError: true,
      };
    }

    const { slug, originalName } = info;

    const client = this.clients.get(slug);
    if (!client) {
      return {
        content: `MCP client for source "${slug}" is not connected.`,
        isError: true,
        sourceSlug: slug,
      };
    }

    try {
      const result = await client.callTool(originalName, args, options) as {
        content?: Array<{ type: string; text?: unknown; data?: string; mimeType?: string }>;
        isError?: boolean;
        structuredContent?: unknown;
      };

      const contentBlocks = result.content || [];
      const fullResult = {
        contentBlocks: contentBlocks as Array<Record<string, unknown>>,
        ...(result.structuredContent !== undefined ? { structuredContent: result.structuredContent } : {}),
      };
      const parts: string[] = [];

      // 1. Process each content block — handle text, image, audio
      for (const block of contentBlocks) {
        if (block.type === 'text') {
          // Handle non-string text fields (e.g., objects from non-conforming servers)
          if (typeof block.text === 'string') {
            parts.push(block.text);
          } else if (block.text !== undefined && block.text !== null) {
            parts.push(JSON.stringify(block.text, null, 2));
          }
        } else if ((block.type === 'image' || block.type === 'audio') && block.data && this.sessionPath) {
          // Decode base64 binary content and save to downloads/
          try {
            const buffer = Buffer.from(block.data, 'base64');
            const ext = detectExtensionFromMagic(buffer) || '.bin';
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            const safeName = sanitizeFilename(proxyName);
            const filename = `${safeName}_${timestamp}${ext}`;
            const saved = saveBinaryResponse(this.sessionPath, filename, buffer, block.mimeType ?? null);
            if (saved.type === 'file_download') {
              parts.push(`[${block.type.charAt(0).toUpperCase() + block.type.slice(1)} saved: ${saved.path} (${saved.sizeHuman})]`);
            }
          } catch {
            // Base64 decode failed — skip this block
          }
        } else if (block.type === 'resource_link' || block.type === 'resource') {
          // Retain links and embedded resources both in the preview and structured output.
          parts.push(JSON.stringify(block));
        }
      }

      // 2. Combine parts (fallback to JSON.stringify if no content extracted)
      const text = parts.join('\n') || JSON.stringify(result);

      // 3. Centralized binary + large response handling
      if (!result.isError && this.sessionPath) {
        const guarded = await guardLargeResult(text, {
          sessionPath: this.sessionPath,
          toolName: proxyName,
          input: args,
          intent: options?.intent,
          signal: options?.signal,
          summarize: this.summarizeCallback,
          deferTextProjection: true,
        });
        if (guarded) {
          return { content: guarded, isError: false, ...fullResult };
        }
      }

      return {
        content: text,
        isError: !!result.isError,
        ...fullResult,
      };
    } catch (err) {
      return {
        content: `MCP tool "${originalName}" (source: ${slug}) failed: ${err instanceof Error ? err.message : String(err)}`,
        isError: true,
        sourceSlug: slug,
      };
    }
  }

  /**
   * Check if a tool name is an MCP proxy tool managed by this pool.
   */
  isProxyTool(toolName: string): boolean {
    return this.proxyTools.has(toolName);
  }

  async whenFeaturesProbed(slug: string): Promise<void> {
    await this.featureProbes.get(slug);
  }

  private async probeFeatures(slug: string, client: PoolClient): Promise<McpSourceFeatures | undefined> {
    const capabilities = client.getServerCapabilities?.();
    if (!capabilities) return undefined;

    const options: PoolRequestOptions = { timeoutMs: FEATURE_PROBE_TIMEOUT_MS };
    const countFirstPage = async (label: string, readPage: (() => Promise<ListPage<unknown>>) | undefined): Promise<McpListCount | undefined> => {
      if (!readPage) return undefined;
      try {
        const page = await readPage();
        return { count: page.items.length, more: !!page.nextCursor };
      } catch (error) {
        this.debug(`Could not list ${label} of ${slug}: ${errorMessage(error)}`);
        return undefined;
      }
    };
    const [resources, resourceTemplates, prompts] = await Promise.all([
      countFirstPage('resources', capabilities.resources && client.listResources ? resourcePages(client, options) : undefined),
      countFirstPage('resource templates', capabilities.resources && client.listResourceTemplates ? resourceTemplatePages(client, options) : undefined),
      countFirstPage('prompts', capabilities.prompts && client.listPrompts ? promptPages(client, options) : undefined),
    ]);
    const instructions = client.getInstructions?.()?.trim() || undefined;

    return {
      ...(instructions ? { instructions } : {}),
      ...(resources ? { resources } : {}),
      ...(resourceTemplates ? { resourceTemplates } : {}),
      ...(prompts ? { prompts } : {}),
    };
  }

  getSourceFeatures(slug: string): McpSourceFeatures | undefined {
    return this.features.get(slug);
  }

  private requireFeature(slug: string, feature: 'resources' | 'prompts'): PoolClient {
    const client = this.clients.get(slug);
    if (!client) {
      throw new Error(`Source "${slug}" is not connected (it may need authentication or have failed to connect).`);
    }
    if (FEATURE_METHODS[feature].some(method => typeof client[method] !== 'function')) {
      throw new Error(`Source "${slug}" is an API source; only MCP sources offer resources and prompts.`);
    }
    if (!client.getServerCapabilities!()?.[feature]) {
      throw new Error(`Source "${slug}" does not offer ${feature}: its MCP server did not declare the ${feature} capability.`);
    }
    return client;
  }

  async listResources(slug: string, options?: PoolRequestOptions): Promise<McpResourceListing> {
    const client = this.requireFeature(slug, 'resources');
    const [resources, templates] = await Promise.allSettled([
      readAllPages(resourcePages(client, options)),
      readAllPages(resourceTemplatePages(client, options)),
    ]);
    options?.signal?.throwIfAborted();
    if (resources.status === 'rejected') throw resources.reason;
    if (templates.status === 'rejected') {
      this.debug(`Could not list resource templates of ${slug}: ${errorMessage(templates.reason)}`);
    }
    const templateItems = templates.status === 'fulfilled' ? templates.value : { items: [], truncated: false };
    return {
      resources: resources.value.items,
      resourceTemplates: templateItems.items,
      truncated: resources.value.truncated || templateItems.truncated,
    };
  }

  async readResource(slug: string, uri: string, options?: PoolRequestOptions & { onTargetContent?: () => void }): Promise<string> {
    const client = this.requireFeature(slug, 'resources');
    const { contents = [] } = await client.readResource!(uri, options);
    options?.signal?.throwIfAborted();
    const parts = contents.map(item => {
      const content = 'text' in item && typeof item.text === 'string'
        ? item.text
        : 'blob' in item && typeof item.blob === 'string'
          ? this.saveBase64(`${slug}_resource`, 'Resource', item.blob, item.mimeType)
          : undefined;
      if (item.uri === uri && content?.trim()) options?.onTargetContent?.();
      const body = content ?? ('blob' in item ? `[Binary content (${item.mimeType ?? 'unknown type'}) could not be saved]` : '');
      return contents.length > 1 ? `--- ${item.uri}${item.mimeType ? ` (${item.mimeType})` : ''} ---\n${body}` : body;
    });
    const text = parts.join('\n\n') || `Resource ${uri} has no content.`;
    return this.guardText(text, 'source_read_resource', { sourceSlug: slug, uri });
  }

  async listPrompts(slug: string, options?: PoolRequestOptions): Promise<McpPromptListing> {
    const client = this.requireFeature(slug, 'prompts');
    const { items, truncated } = await readAllPages(promptPages(client, options));
    return { prompts: items, truncated };
  }

  async getPrompt(slug: string, name: string, args?: Record<string, string>, options?: PoolRequestOptions): Promise<string> {
    const client = this.requireFeature(slug, 'prompts');
    const result = await client.getPrompt!(name, args, options);
    options?.signal?.throwIfAborted();
    const sections = (result.messages ?? []).map(message => `[${message.role}]\n${this.renderPromptContent(slug, message.content)}`);
    if (sections.length === 0) return `Prompt "${name}" returned no messages.`;
    const text = [...(result.description ? [`Description: ${result.description}`] : []), ...sections].join('\n\n');
    return this.guardText(text, 'source_get_prompt', { sourceSlug: slug, name, ...(args ? { arguments: args } : {}) });
  }

  private renderPromptContent(slug: string, content: ContentBlock): string {
    switch (content.type) {
      case 'text':
        return content.text;
      case 'resource': {
        const { resource } = content;
        const label = `${resource.uri}${resource.mimeType ? ` (${resource.mimeType})` : ''}`;
        if ('text' in resource && typeof resource.text === 'string') return `[Resource ${label}]\n${resource.text}`;
        if ('blob' in resource && typeof resource.blob === 'string') {
          return this.saveBase64(`${slug}_resource`, 'Resource', resource.blob, resource.mimeType)
            ?? `[Binary resource ${label} could not be saved]`;
        }
        return `[Resource ${label}]`;
      }
      case 'image':
      case 'audio': {
        const kind = content.type === 'image' ? 'Image' : 'Audio';
        return this.saveBase64(`${slug}_prompt`, kind, content.data, content.mimeType)
          ?? `[${kind} (${content.mimeType}) could not be saved]`;
      }
      case 'resource_link':
        return `[Resource link: ${content.uri}${content.name ? ` (${content.name})` : ''}. Read it with source_read_resource.]`;
      default:
        return `[${(content as { type?: string }).type ?? 'Unknown'} content omitted]`;
    }
  }

  private saveBase64(label: string, kind: string, data: string, mimeType?: string): string | null {
    if (!this.sessionPath) return null;
    try {
      const buffer = Buffer.from(data, 'base64');
      const ext = detectExtensionFromMagic(buffer) || getMimeExtension(mimeType ?? null) || '.bin';
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `${sanitizeFilename(label)}_${timestamp}_${randomUUID().slice(0, 8)}${ext}`;
      const saved = saveBinaryResponse(this.sessionPath, filename, buffer, mimeType ?? null);
      return saved.type === 'file_download' ? `[${kind} saved: ${saved.path} (${saved.sizeHuman})]` : null;
    } catch {
      // Base64 decode failed
      return null;
    }
  }

  private async guardText(text: string, toolName: string, input: Record<string, unknown>, intent?: string): Promise<string> {
    if (!this.sessionPath) return text;
    const guarded = await guardLargeResult(text, {
      sessionPath: this.sessionPath,
      toolName,
      input,
      intent,
      summarize: this.summarizeCallback,
      deferTextProjection: true,
    });
    return guarded ?? text;
  }
}

export interface McpListCount {
  count: number;
  /** The server returned a next-page cursor, so `count` is a lower bound */
  more: boolean;
}

export interface McpSourceFeatures {
  /** The server's `instructions` from the initialize handshake */
  instructions?: string;
  resources?: McpListCount;
  resourceTemplates?: McpListCount;
  prompts?: McpListCount;
}

export interface McpResourceListing {
  resources: Resource[];
  resourceTemplates: ResourceTemplate[];
  /** Listing stopped at the page cap while the server still had pages */
  truncated: boolean;
}

export interface McpPromptListing {
  prompts: Prompt[];
  /** Listing stopped at the page cap while the server still had pages */
  truncated: boolean;
}

const MAX_LIST_PAGES = 10;

const FEATURE_PROBE_TIMEOUT_MS = 3_000;

const FEATURE_METHODS = {
  resources: ['getServerCapabilities', 'listResources', 'listResourceTemplates', 'readResource'],
  prompts: ['getServerCapabilities', 'listPrompts', 'getPrompt'],
} as const satisfies Record<'resources' | 'prompts', ReadonlyArray<keyof PoolClient>>;

interface ListPage<T> {
  items: T[];
  nextCursor?: string;
}

const resourcePages = (client: PoolClient, options?: PoolRequestOptions) =>
  async (cursor?: string): Promise<ListPage<Resource>> => {
    const page = await client.listResources!(cursor, options);
    return { items: page.resources, nextCursor: page.nextCursor };
  };

const resourceTemplatePages = (client: PoolClient, options?: PoolRequestOptions) =>
  async (cursor?: string): Promise<ListPage<ResourceTemplate>> => {
    const page = await client.listResourceTemplates!(cursor, options);
    return { items: page.resourceTemplates, nextCursor: page.nextCursor };
  };

const promptPages = (client: PoolClient, options?: PoolRequestOptions) =>
  async (cursor?: string): Promise<ListPage<Prompt>> => {
    const page = await client.listPrompts!(cursor, options);
    return { items: page.prompts, nextCursor: page.nextCursor };
  };

async function readAllPages<T>(readPage: (cursor?: string) => Promise<ListPage<T>>): Promise<{ items: T[]; truncated: boolean }> {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_LIST_PAGES; page++) {
    const result = await readPage(cursor);
    items.push(...result.items);
    if (!result.nextCursor) return { items, truncated: false };
    if (seen.has(result.nextCursor)) return { items, truncated: true };
    seen.add(result.nextCursor);
    cursor = result.nextCursor;
  }
  return { items, truncated: true };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
