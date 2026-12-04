import { AsyncLocalStorage } from 'node:async_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import {
  McpAuthRequiredError, McpHttpError, McpClient, McpInitializeRejectedError, McpTimeoutError, STATELESS_PROTOCOL_VERSION,
  StdioTransport, StreamableHttpTransport, isJsonRpcRequest,
  type McpProtocolMode, type McpTransport, type ServerCapabilities, type Tool,
  type ListResourcesResult, type ListResourceTemplatesResult, type ReadResourceResult,
} from '@earendil-works/pi-mcp';
import { GetPromptResultSchema, ListPromptsResultSchema } from '@modelcontextprotocol/core';
import type { GetPromptResult, ListPromptsResult } from '@modelcontextprotocol/client';
import { PRODUCT_SLUG } from '../identity.generated.ts';
import type { DurableToolExecutionIdentity } from '../durable-runtime/types.ts';
import { durableToolMeta } from './durable-tool-meta.ts';

/**
 * HTTP transport config for remote MCP servers
 */
export interface HttpMcpClientConfig {
  transport: 'http';
  protocol?: McpProtocolMode;
  url: string;
  /** One-shot connection tests do not need a server-to-client event stream. */
  openGetStream?: boolean;
  authProvider?: import('@earendil-works/pi-mcp').AuthProvider;
  headers?: Record<string, string>;
}

/**
 * Stdio transport config for local MCP servers (spawns subprocess)
 */
export interface StdioMcpClientConfig {
  transport: 'stdio';
  protocol?: McpProtocolMode;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  /**
   * Working directory for the spawned process.
   *
   * Plugin-provided servers always run from their plugin root so their
   * relative-path view stays inside the package (design §5.4.1).
   */
  cwd?: string;
}

/**
 * Unified config supporting both transport types
 */
export type McpClientConfig = HttpMcpClientConfig | StdioMcpClientConfig;

/**
 * Sensitive environment variables that should NOT be passed to MCP subprocesses.
 * These could contain API keys, tokens, or credentials that MCP servers don't need
 * and shouldn't have access to.
 * NOTE: This list is duplicated in packages/session-tools-core/src/handlers/transform-data.ts (BLOCKED_ENV_VARS).
 * If you add a new entry here, update it there too.
 */
const BLOCKED_ENV_VARS = [
  // Claude/Anthropic credentials
  'ANTHROPIC_API_KEY',
  'CLAUDE_CODE_OAUTH_TOKEN',

  // AWS credentials
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',

  // Common API keys/tokens
  'GITHUB_TOKEN',
  'GH_TOKEN',
  'OPENAI_API_KEY',
  'GOOGLE_API_KEY',
  'STRIPE_SECRET_KEY',
  'NPM_TOKEN',
];

/**
 * Per-call options for PoolClient.callTool.
 * Forwarded to the MCP SDK's RequestOptions so aborts become protocol-level
 * cancellation notifications instead of orphaned in-flight requests.
 */
export interface PoolCallToolOptions {
  /** Host metadata; never injected into external MCP arguments. */
  intent?: string;
  /** Cancels the in-flight request when aborted */
  signal?: AbortSignal;
  /** Request timeout in ms (SDK default applies when omitted) */
  timeoutMs?: number;
  /** Durable execution identity forwarded as MCP request metadata. */
  durableTool?: DurableToolExecutionIdentity;
}

/**
 * Interface for clients managed by McpClientPool.
 * Both CraftMcpClient (remote MCP sources) and ApiSourcePoolClient (API sources) implement this.
 */
export interface PoolClient {
  listTools(): Promise<Tool[]>;
  onToolListChanged?: () => void;
  callTool(name: string, args: Record<string, unknown>, options?: PoolCallToolOptions): Promise<unknown>;
  close(): Promise<void>;
  getServerCapabilities?(): ServerCapabilities | undefined;
  getInstructions?(): string | undefined;
  listResources?(cursor?: string, options?: PoolRequestOptions): Promise<ListResourcesResult>;
  listResourceTemplates?(cursor?: string, options?: PoolRequestOptions): Promise<ListResourceTemplatesResult>;
  readResource?(uri: string, options?: PoolRequestOptions): Promise<ReadResourceResult>;
  listPrompts?(cursor?: string, options?: PoolRequestOptions): Promise<ListPromptsResult>;
  getPrompt?(name: string, args?: Record<string, string>, options?: PoolRequestOptions): Promise<GetPromptResult>;
}

export type PoolRequestOptions = Pick<PoolCallToolOptions, 'signal' | 'timeoutMs'>;

// Pi's high-level callTool owns validation, header binding and protocol retries. Attach
// our journal identity only to its outgoing tools/call, including concurrent calls.
const toolIdentity = new AsyncLocalStorage<DurableToolExecutionIdentity | undefined>();
function withToolMetadata(transport: McpTransport): McpTransport {
  return {
    start: () => transport.start(), close: () => transport.close(),
    onMessage: listener => transport.onMessage(listener), onError: listener => transport.onError(listener),
    onClose: listener => transport.onClose(listener), sendsHeaders: transport.sendsHeaders,
    setProtocolVersion: version => transport.setProtocolVersion?.(version),
    async send(message, options) {
      const identity = toolIdentity.getStore();
      if (identity && isJsonRpcRequest(message) && message.method === 'tools/call') {
        const params = message.params as { _meta?: Record<string, unknown> };
        message = { ...message, params: { ...params, _meta: { ...params._meta, ...durableToolMeta(identity) } } };
      }
      try {
        await transport.send(message, options);
      } catch (error) {
        // Source callers also consume the HTTP status as code and the server's auth diagnostic.
        if (error instanceof McpHttpError) {
          Object.assign(error, { code: error.status });
          if (error instanceof McpAuthRequiredError && error.body) error.message += `: ${error.body}`;
        }
        throw error;
      }
    },
  };
}

export class CraftMcpClient implements PoolClient {
  private client?: McpClient;
  private opening?: Promise<McpClient>;
  private closing?: Promise<void>;
  private toolsReady?: Promise<void>;
  private initialTools?: Tool[];
  private readonly shutdown = new AbortController();
  onToolListChanged?: () => void;

  constructor(private readonly config: McpClientConfig, private readonly onStderr?: (chunk: string) => void) {}

  private transport(): McpTransport {
    const config = this.config;
    if (config.transport === 'http') return new StreamableHttpTransport({ url: config.url, headers: config.headers, authProvider: config.authProvider, openGetStream: config.openGetStream });
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && !BLOCKED_ENV_VARS.includes(key.toUpperCase())) env[key] = value;
    }
    return new StdioTransport({ command: config.command, args: config.args, cwd: config.cwd,
      inheritEnv: false, env: { ...env, ...config.env }, onStderr: this.onStderr });
  }

  /** Separate handshake and listing so the stdio diagnostics can time each phase. */
  async openTransport(): Promise<McpClient> {
    this.shutdown.signal.throwIfAborted();
    if (this.opening) return this.opening;
    if (this.client?.connectionState === 'connected') return this.client;
    this.opening = this.open(this.config.protocol ?? 'auto').finally(() => { this.opening = undefined; });
    return this.opening;
  }

  private async open(protocol: McpProtocolMode): Promise<McpClient> {
    const client = new McpClient({ name: PRODUCT_SLUG, version: '1.0.0', protocol, requestTimeoutMs: 60_000 });
    this.client = client;
    this.toolsReady = undefined;
    this.initialTools = undefined;
    client.onNotification('notifications/tools/list_changed', () => {
      if (this.client !== client || this.shutdown.signal.aborted) return;
      this.initialTools = undefined;
      this.onToolListChanged?.();
    });
    try {
      await client.connect(withToolMetadata(this.transport()));
    } catch (error) {
      // Some stateless-only stdio servers exit immediately after rejecting initialize.
      if (!this.shutdown.signal.aborted && this.config.transport === 'stdio' && protocol === 'auto'
          && error instanceof McpInitializeRejectedError && !(error.discoverError instanceof McpTimeoutError)) {
        return this.open(STATELESS_PROTOCOL_VERSION);
      }
      throw error;
    }
    this.shutdown.signal.throwIfAborted();
    if (this.onToolListChanged && client.protocolVersion === STATELESS_PROTOCOL_VERSION && client.serverCapabilities?.tools?.listChanged) {
      void this.watchTools(client);
    }
    return client;
  }

  private async watchTools(client: McpClient): Promise<void> {
    const signal = this.shutdown.signal;
    const current = () => !signal.aborted && this.client === client && client.connectionState === 'connected';
    let retryMs = 250;
    while (current()) {
      try {
        const sub = await client.listen({ toolsListChanged: true }, { signal });
        if (!sub.notifications.toolsListChanged) { sub.close(); return; }
        // Refresh once on acknowledgement, including after a gap in the subscription.
        if (current()) this.onToolListChanged?.();
        await sub.closed;
      } catch { /* The server can close a subscription independently of the connection. */ }
      if (!current()) return;
      await delay(retryMs, undefined, { signal, ref: false }).catch(() => {});
      retryMs = Math.min(retryMs * 2, 30_000);
    }
  }

  // Listing initializes Pi's per-tool MCP header bindings, including after a reconnect.
  private prepareTools(client: McpClient, options?: PoolRequestOptions): Promise<void> {
    return this.toolsReady ??= (async () => {
      try {
        const tools = client.serverCapabilities?.tools ? await client.listTools(options) : [];
        if (this.client === client) this.initialTools = tools;
      } catch (error) {
        await client.close().catch(() => {});
        throw error;
      }
    })();
  }

  async connect(): Promise<void> {
    await this.prepareTools(await this.openTransport());
  }

  async listTools(options?: PoolRequestOptions): Promise<Tool[]> {
    const client = await this.openTransport();
    await this.prepareTools(client, options);
    const initial = this.initialTools;
    this.initialTools = undefined;
    return initial ?? (client.serverCapabilities?.tools ? client.listTools(options) : []);
  }

  getServerCapabilities() { return this.client?.serverCapabilities; }
  getInstructions() { return this.client?.instructions; }
  getServerInfo() { return this.client?.serverInfo; }
  async listResources(cursor?: string, options?: PoolRequestOptions) {
    return (await this.openTransport()).listResourcesPage(cursor, options);
  }
  async listResourceTemplates(cursor?: string, options?: PoolRequestOptions) {
    return (await this.openTransport()).listResourceTemplatesPage(cursor, options);
  }
  async readResource(uri: string, options?: PoolRequestOptions) {
    return (await this.openTransport()).readResource(uri, options);
  }
  async listPrompts(cursor?: string, options?: PoolRequestOptions) {
    const client = await this.openTransport();
    return ListPromptsResultSchema.parse(await client.request('prompts/list', cursor === undefined ? undefined : { cursor }, options));
  }
  async getPrompt(name: string, args?: Record<string, string>, options?: PoolRequestOptions) {
    const client = await this.openTransport();
    return GetPromptResultSchema.parse(await client.request('prompts/get', { name, arguments: args }, options));
  }
  async callTool(name: string, args: Record<string, unknown>, options?: PoolCallToolOptions) {
    const client = await this.openTransport();
    await this.prepareTools(client);
    options?.signal?.throwIfAborted();
    return toolIdentity.run(options?.durableTool, () => client.callTool(name, args, options));
  }

  close(): Promise<void> {
    this.shutdown.abort(new Error('MCP connection cancelled'));
    return this.closing ??= Promise.all([this.client?.close(), this.opening?.catch(() => {})]).then(() => {});
  }
}
