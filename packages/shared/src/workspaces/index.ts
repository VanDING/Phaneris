/**
 * Workspace Module
 *
 * Re-exports types and storage functions for workspaces.
 */

// Types
export type {
  WorkspaceConfig,
  AssistantMemoryPolicy,
  CreateWorkspaceInput,
  LoadedWorkspace,
  WorkspaceSummary,
} from './types.ts';
export { parseAssistantMemoryPolicy, readAssistantMemoryPolicy } from './assistant-memory-policy';
export type { AssistantMemoryPolicyStatus } from './assistant-memory-policy';

// Chat starters (workspace-level prompt chips) — type, limits and validation
export type { ChatStarter } from './chat-starters.ts';
export {
  MAX_CHAT_STARTERS,
  MAX_CHAT_STARTER_LABEL_LENGTH,
  MAX_CHAT_STARTER_PROMPT_LENGTH,
  ChatStarterValidationError,
  normalizeChatStarters,
  readChatStarters,
} from './chat-starters.ts';

// Storage functions
export {
  // Path utilities
  getDefaultWorkspacesDir,
  ensureDefaultWorkspacesDir,
  getWorkspacePath,
  getWorkspaceSourcesPath,
  getWorkspaceSessionsPath,
  getWorkspaceSkillsPath,
  // Config operations
  loadWorkspaceConfig,
  saveWorkspaceConfig,
  // Load operations
  loadWorkspace,
  getWorkspaceSummary,
  // Create/Delete operations
  generateSlug,
  generateUniqueWorkspacePath,
  createWorkspaceAtPath,
  isValidWorkspace,
  renameWorkspaceFolder,
  // Auto-discovery
  // Constants
  CONFIG_DIR,
  DEFAULT_WORKSPACES_DIR,
} from './storage.ts';
