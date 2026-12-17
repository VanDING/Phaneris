/**
 * Raw Pi SDK context metadata carried on JSONL events and RPC responses.
 *
 * Types only — no runtime imports, so both the subprocess and the host can
 * agree on the wire shape without pulling the SDK into the other's bundler.
 */

/** SDK admission is separate from transport delivery and from provider consumption. */
export interface PiInputReception {
  type: 'input_received';
  id: string;
  disposition: 'started' | 'queued' | 'handled' | 'rejected' | 'unknown';
  reason?: string;
}

/** Host-owned metadata; annotations are descriptive hints and never confer permission. */
export interface PiProxyToolDefinition {
  /** Original operation identity pinned by the Host pool before proxy-name sanitization. */
  sourceToolName?: string;
  sourceSlug?: string;
  /** Pi-facing identifier and stable host authorization/dispatch key. */
  modelName?: string;
  hostName?: string;
  /** Canonical host-owned session metadata, never derived from server annotations. */
  readOnly?: boolean;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  exposure?: 'direct' | 'deferred' | 'codemode' | 'hidden' | 'model-only';
  namespace?: { name: string; description?: string; instructions?: string; aliases?: readonly string[] };
  availability?: { status: 'ready' | 'unsupported' | 'codemode_only'; reason?: string };
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
}

export interface PiProxyToolResult {
  /** Transient only. Never copy to content, durable receipts or error objects. */
  computerView?: import('../../computer-use.ts').ComputerView;
  computerUnknown?: true;
  continuation?: 'continue' | 'await_user' | 'complete_assignment' | 'complete_image';
  content: string;
  isError: boolean;
  /** Native model view of Source results. Original blocks remain available to codemode. */
  modelContent?: import('@earendil-works/pi-mcp').LlmContent[];
  /** The unabridged MCP blocks; preview text is independently bounded. */
  contentBlocks?: Array<Record<string, unknown>>;
  structuredContent?: unknown;
}

/** Current occupancy plus the SDK's own compaction reserve, as reported by `AgentSession`. */
export interface PiContextUsagePayload {
  contextUsage?: { tokens: number | null; contextWindow: number; percent?: number | null };
  compactionSettings?: { enabled: boolean; reserveTokens: number };
}

/** Payload of the `compact_result` RPC response. */
export interface PiCompactResult extends PiContextUsagePayload {
  summary: string;
  firstKeptEntryId: string;
  tokensBefore: number;
  /** Fresh local estimate supplied by the SDK, not pre-compaction API usage. */
  estimatedTokensAfter?: number;
}

/**
 * Legacy compatibility transport for explicit large-result helpers.
 * Main tool results no longer use this automatic semantic gate.
 */
export interface PiLargeResultGateRequest {
  type: 'large_result_gate_request';
  requestId: string;
  toolName: string;
  intent?: string;
  /** The start of the result; the gate reads less than this. */
  text: string;
  estimatedTokens: number;
}

/** Main → subprocess: `false` = the preview and saved file are enough; `true`/`null` = summarize. */
export interface PiLargeResultGateResponse {
  type: 'large_result_gate_response';
  requestId: string;
  summarize: boolean | null;
}

/** Bounded whole-result filter; the raw file was already saved by the caller. */
export interface PiLargeResultFilterRequest {
  type: 'large_result_filter_request'; requestId: string; toolName: string; intent?: string;
  text: string; budgetChars: number; filePath: string;
}
export interface PiLargeResultFilterResponse {
  type: 'large_result_filter_response'; requestId: string;
  excerpt: { text: string; kept: number; total: number } | null;
}
export interface PiLargeResultFilterCancel { type: 'large_result_filter_cancel'; requestId: string }
