/**
 * Core Agent Types
 *
 * Shared types used by PiAgent.
 * These types define the interfaces for core functionality that is
 * provider-agnostic and shared across all agent implementations.
 */

import type { LoadedSource } from '../../sources/types.ts';
import type { Workspace } from '../../config/storage.ts';
import type { SessionConfig } from '../../sessions/storage.ts';
import type { McpSourceFeatures } from '../../mcp/mcp-pool.ts';

// Re-export common types from mode-types for convenience
// These are the types needed by permission evaluation
export type {
  PermissionMode,
  ModeConfig,
  CompiledApiEndpointRule,
  CompiledBashPattern,
  MismatchAnalysis,
  PermissionPaths,
} from '../mode-types.ts';

export {
  PERMISSION_MODE_ORDER,
  PERMISSION_MODE_CONFIG,
  SAFE_MODE_CONFIG,
} from '../mode-types.ts';

// Re-export ToolCheckResult from mode-manager
export type { ToolCheckResult } from '../mode-manager.ts';

/**
 * Message type for recovery context building.
 * Used when SDK session resume fails and we need to inject previous conversation context.
 */
export interface RecoveryMessage {
  type: 'user' | 'assistant';
  content: string;
  /** Original body before material was appended. Only this text can select skills. */
  mentionText?: string;
  /** Original user goal or accepted scope; do not clip its meaning during recovery. */
  preserveContent?: boolean;
}

/**
 * Configuration for PermissionManager
 */
export interface PermissionManagerConfig {
  /** Session ID for mode state */
  sessionId: string;
}

/**
 * Configuration for SourceManager
 */
export interface SourceManagerConfig {
  /** Debug callback for logging */
  onDebug?: (message: string) => void;
  /**
   * What a connected MCP source offers beyond tools (resources, prompts, server
   * instructions), read from the session's MCP pool when formatting source state.
   */
  getSourceFeatures?: (slug: string) => McpSourceFeatures | undefined;
}

/**
 * Configuration for PromptBuilder
 */
export interface PromptBuilderConfig {
  /** Workspace configuration */
  workspace: Workspace;
  /** Session configuration */
  session?: SessionConfig;
  /** Read current task metadata once per turn, outside the stable system prefix. */
  getSessionTaskContext?: () => import('../../sessions/types.ts').SessionTaskContext | undefined;
  /** Whether debug mode is enabled */
  debugMode?: {
    enabled: boolean;
    logFilePath?: string;
  };
  /** System prompt preset ('default' | 'mini' | custom string) */
  systemPromptPreset?: 'default' | 'mini' | string;
  /** Whether running in headless mode */
  isHeadless?: boolean;
  /** Optional pre-resolved project snapshot for prompt injection (lets tests pin a value) */
  project?: import('../../projects/types.ts').ProjectPromptContext;
}

/**
 * Context block options for building system prompt context
 */
export interface ContextBlockOptions {
  userTimeZone?: string;
  /** Current permission mode (optional - included in session state via formatSessionState) */
  permissionMode?: string;
  /** Plans folder path */
  plansFolderPath?: string;
  /** Data folder path (transform_data tool output) */
  dataFolderPath?: string;
  /** Active source slugs */
  activeSources?: string[];
  /** Inactive source slugs */
  inactiveSources?: LoadedSource[];
  /** Whether local MCP is enabled */
  localMcpEnabled?: boolean;
}

/**
 * Configuration for PathProcessor
 */
export interface PathProcessorConfig {
  /** Home directory (defaults to os.homedir()) */
  homeDir?: string;
}

/**
 * Configuration for ConfigValidator
 */
export interface ConfigValidatorConfig {
  /** Workspace path for config files */
  workspacePath?: string;
}

/**
 * Result of config validation
 */
export interface ConfigValidationResult {
  /** Whether the config is valid */
  valid: boolean;
  /** Validation errors if invalid */
  errors?: string[];
  /** Validation warnings (valid but potentially problematic) */
  warnings?: string[];
}

/**
 * Detected config file type
 */
export type ConfigFileType = 'json' | 'toml' | 'yaml' | null;
