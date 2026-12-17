/**
 * Re-export all types from @phaneris/core
 */

// Workspace and config types
export type {
  WorkspaceInfo,
  Workspace,
  RemoteServerConfig,
  McpAuthType,
  AuthType,
  OAuthCredentials,
  StoredConfig,
} from './workspace.ts';

// Session types
export type {
  Session,
  StoredSession,
  SessionMetadata,
  SessionStatus,
} from './session.ts';

// Context occupancy (agent → host → renderer)
export type { ContextUsageSnapshot } from './context-usage.ts';

export * from './message-references.ts';

// Message types
export type {
  MessageRole,
  ToolStatus,
  ToolDisplayMeta,
  AttachmentType,
  MessageAttachment,
  RequestContextSnapshot,
  StoredAttachment,
  ContentBadge,
  AnnotationAuthor,
  AnnotationBody,
  AnnotationIntent,
  AnnotationStatus,
  AnnotationBlockType,
  AnnotationSelector,
  AnnotationTarget,
  AnnotationV1,
  AutomationInputSource,
  AutomationRunTrigger,
  Message,
  StoredMessage,
  TokenUsage,
  AgentEventUsage,
  PiUsage,
  AssistantMetrics,
  TrajectorySourceBlock,
  RecoveryAction,
  ErrorCode,
  TypedError,
  PermissionRequest,
  PermissionRisk,
  // Ask-user questions (interactive agent → human question, answered in place)
  AskUserQuestionOption,
  AskUserQuestionIntent,
  AskUserQuestion,
  AskUserRequest,
  AskUserAnswerItem,
  AskUserResponse,
  AgentEvent,
  // Auth-related types
  CredentialInputMode,
  AuthRequestType,
  AuthStatus,
} from './message.ts';
export { generateMessageId } from './message.ts';

// Message persistence mappers
export { messageToStored, storedToMessage } from './message-mapper.ts';
export { EXECUTION_PROMPT_PRESETS } from './session-execution.ts';
export type { ToolObservationReference, SourceMaterialReference, ScenarioMaterialReference, KnowledgeMaterialReference, RequiredSourceResource } from './session-execution.ts';
export type { ExecutionPromptPreset, SessionArtifactBaseline, SessionExecutionConfig, ResolvedSessionExecutionConfig, SessionDelegationInput, MemoryLifecycleState, MemoryMaterialReference, SessionExecutionAttempt, SessionInputExecutionsPage } from './session-execution.ts';
export type { AssistantDispatchBrief, AssistantTaskDispatch, WorkPreparationBinding } from './session-execution.ts';

// Server types (headless operations)
export type {
  ServerStatus,
  ServerHealth,
  SessionProcessingStatus,
  ActiveSessionInfo,
} from './server.ts';

// Page types (workspace-scoped mini dashboards)
export type {
  PageKind,
  PageScriptRuntime,
  PageRefreshSpec,
  PageRefreshStatus,
  PageSeriesPoint,
  PageDataSnapshot,
  PageActionHttpMethod,
  PageActionDescriptor,
  PageActionGrant,
  PageRenderLease,
  PageActionInvocation,
  PageActionRequest,
  PageActionResult,
  PageShareInfo,
  PageThumbnailInfo,
  PageConfig,
} from './page.ts';
