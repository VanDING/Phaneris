/**
 * Sessions Module
 *
 * Public exports for workspace-scoped session management.
 *
 * Sessions are stored in JSONL format:
 * - Line 1: SessionHeader (metadata for fast list loading)
 * - Lines 2+: StoredMessage (one message per line)
 */

// Types
export type {
  SessionStatus,
  SessionTokenUsage,
  StoredMessage,
  SessionConfig,
  StoredSession,
  SessionMetadata,
  SessionHeader,
  SessionPersistentField,
  SessionPlanningFields,
  SessionTaskContext,
} from './types.ts';

// Field constants
export { SESSION_PERSISTENT_FIELDS } from './types.ts';
export { resolveSessionWorkingDirectory, sessionPathResolver } from './paths.ts';
export {
  readAssistantSessionId, registerAssistantSessionLocation, sessionDirectoryEntries,
  ordinarySessionDirectoryEntries, scanOrdinarySessionHeaders, isOrdinarySessionHeaderScanCurrent, type OrdinarySessionHeaderScan,
} from './assistant-location';

// Storage functions
export {
  // Directory utilities
  ensureSessionsDir,
  ensureSessionDir,
  getSessionPath,
  getSessionFilePath,
  getSessionAttachmentsPath,
  getSessionPlansPath,
  ensureAttachmentsDir,
  // ID generation
  generateSessionId,
  // Session CRUD
  createSession,
  getOrCreateSessionById,
  saveSession,
  loadSession,
  listSessions,
  deleteSession,
  clearSessionMessages,
  getOrCreateLatestSession,
  // Metadata updates
  updateSessionSdkId,
  updateSessionMetadata,
  canUpdateSdkCwd,
  flagSession,
  unflagSession,
  setSessionStatus,
  setSessionLabels,
  setSessionProjectId,
  unbindProjectFromSessions,
  // Pending plan execution (Accept & Compact flow)
  setPendingPlanExecution,
  markCompactionComplete,
  markPendingPlanExecutionDispatched,
  clearPendingPlanExecution,
  getPendingPlanExecution,
  // Session filtering
  listFlaggedSessions,
  listCompletedSessions,
  listInboxSessions,
  // Archive management
  archiveSession,
  unarchiveSession,
  listArchivedSessions,
  listActiveSessions,
  deleteOldArchivedSessions,
  // Plan storage
  formatPlanAsMarkdown,
  parsePlanFromMarkdown,
  savePlanToFile,
  loadPlanFromFile,
  loadPlanFromPath,
  listPlanFiles,
  deletePlanFile,
  getMostRecentPlanFile,
  // Async persistence queue
  sessionPersistenceQueue,
  // Header metadata signature (for self-triggered event suppression)
  getHeaderMetadataSignature,
} from './storage.ts';

// JSONL helpers (for direct access if needed)
export {
  readSessionHeader,
  readSessionHeaderAsync,
  readSessionJsonl,
  readSessionJsonlAsync,
  writeSessionJsonl,
  createSessionHeader,
  expandSessionPath,
  makeSessionPathPortable,
} from './jsonl.ts';

// Field utilities
export { pickSessionFields } from './utils.ts';
export { getSessionSourceIndex, registerSessionSourceIndex, sessionSourceSignature, sessionSourceIndexMetrics, releaseSessionSourceIndex } from './source-index.ts';

// Slug generator utilities
export {
  generateDatePrefix,
  generateHumanSlug,
  generateUniqueSessionId,
  parseSessionId,
  isHumanReadableId,
} from './slug-generator.ts';

// Word lists (for customization if needed)
export { ADJECTIVES, NOUNS } from './word-lists.ts';

// Session ID validation (security)
export {
  validateSessionId,
  sanitizeSessionId,
} from './validation.ts';

// Session bundle (export/import/dispatch)
export type { BundleFile } from '../utils/bundle-files.ts';
export type {
  SessionBundle,
  BundleBranchInfo,
  DispatchMode,
} from './bundle.ts';
export {
  serializeSession,
  validateBundle,
  copySessionContent,
  sessionFromBundle,
  restoreSessionBundle,
} from './bundle.ts';

export { getSessionDraft, setSessionDraft, deleteSessionDraft, getAllSessionDrafts, getCatalogDrafts } from './drafts.ts';
export { accessReaderFollowUps } from './reader-follow-ups.ts';


