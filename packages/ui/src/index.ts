/**
 * @phaneris/ui - Shared React UI components for Phaneris
 *
 * This package provides platform-agnostic UI components that work in both:
 * - Electron desktop app (full interactive mode)
 * - Web session viewer (read-only mode)
 *
 * Key components:
 * - SessionViewer: Read-only session transcript viewer (used by web viewer)
 * - TurnCard: Email-like display for assistant turns
 * - Markdown: Customizable markdown renderer with syntax highlighting
 *
 * Platform abstraction:
 * - PlatformProvider/usePlatform: Inject platform-specific actions
 */

// Context
export {
  PlatformProvider,
  usePlatform,
  type PlatformActions,
  type PlatformProviderProps,
  ShikiThemeProvider,
  useShikiTheme,
  type ShikiThemeProviderProps,
} from './context'

// Chat components
export { ShareSelectionContext, ShareSelectableMessage } from './components/chat/ShareSelection'
export {
  AutomationRunCard,
  SessionViewer,
  TurnCard,
  TurnCardActionsMenu,
  ResponseCard,
  UserMessageBubble,
  SystemMessage,
  FileTypeIcon,
  getFileTypeLabel,
  asRecord,
  getAnnotationNoteText,
  getAnnotationFollowUpState,
  isAnnotationFollowUpSent,
  extractAnnotationSelectedText,
  normalizeFollowUpText,
  // Inline execution for EditPopover
  InlineExecution,
  mapToolEventToActivity,
  SIZE_CONFIG,
  ActivityStatusIcon,
  canBranchFromTurn,
  type SessionViewerProps,
  type SessionViewerMode,
  type TurnCardProps,
  type TurnCardActionsMenuProps,
  type ResponseCardProps,
  type UserMessageBubbleProps,
  type SystemMessageProps,
  type SystemMessageType,
  type FileTypeIconProps,
  type ActivityItem,
  type ActivityStatus,
  type ResponseContent,
  type TodoItem,
  type InlineExecutionProps,
  type InlineExecutionStatus,
  type InlineActivityItem,
} from './components/chat'

export {
  readDurationPreference, readViewPreference, saveDurationPreference, saveViewPreference, RUN_VIEWS,
} from './components/trajectory/preferences'

// Trajectory (DSH-style turn-aware ledger)
export {
  TrajectoryView,
  RunOverview,
  RunContextView,
  RunDecisionView,
  TrajectoryTable,
  TrajectoryToolbar,
  TrajectoryStrip,
  TrajectoryMapView,
  RecordInspector,
  type TrajectoryViewProps,
  type TrajectoryStripProps,
  type TrajectoryMapViewProps,
  type TrajectorySessionMap,
  type TrajectoryMapSession,
  type TrajectoryMapLayout,
  type TrajectoryMapNode,
  type TrajectoryMapEdge,
  type RunDecisionIntent,
  type RunDecisionSlot,
  type RunDecisionSummary,
  type RunReliabilityFacts,
  type RunViewState,
  type RunOverviewProps,
  type RunContextViewProps,
  type RunDecisionViewProps,
  type RunDecisionState,
  type RunDecisionFilter,
  buildTrajectorySessionMapLayout,
  selectTrajectorySessionFamily,
} from './components/trajectory'
export {
  buildTrajectorySnapshot,
  type TrajectorySessionInput,
} from './components/trajectory/trajectory-snapshot'
export {
  EMPTY_TRAJECTORY_SNAPSHOT,
  type TrajectorySnapshot,
  type TrajectoryContribution,
  type WorkbenchFocus,
} from './components/trajectory/trajectory-contract'
export {
  deriveRequestContexts,
  requestContextDelta,
  type TrajectoryRequestContext,
  type TrajectoryContextGroup,
  type TrajectoryContextItem,
  type TrajectoryContextCategory,
} from './components/trajectory/trajectory-context'
export {
  deriveTrajectoryLayout,
  flattenTurnRecords,
  collapseTurnRecords,
  collapseAssistantRecords,
  formatElapsedSeconds,
  formatDurationMillis,
  trajectoryRecordId,
  type TrajectoryTurnModel,
  type TrajectoryGroupModel,
  type TrajectoryCellProps,
  type TrajectoryCellKind,
  type TrajectoryRenderRecord,
  type AssistantMetricDetail,
} from './components/trajectory/trajectory-layout'
export {
  searchTrajectory,
  filterRecords,
  recordDisplayText,
} from './components/trajectory/trajectory-search-index'
export {
  projectVirtualRows,
  CONTENT_ROW_HEIGHT,
  COLLAPSED_SUMMARY_HEIGHT,
} from './components/trajectory/trajectory-virtual-rows'

// Markdown
export {
  Markdown,
  MemoizedMarkdown,
  CodeBlock,
  InlineCode,
  CollapsibleMarkdownProvider,
  useCollapsibleMarkdown,
  MarkdownDatatableBlock,
  MarkdownSpreadsheetBlock,
  MarkdownImageBlock,
  MarkdownPdfBlock,
  MarkdownHtmlBlock,
  MarkdownDocBlock,
  ImageCardStack,
  type MarkdownProps,
  type RenderMode,
  type TiptapMarkdownEditorProps,
  type MarkdownEngine,
  type MarkdownDatatableBlockProps,
  type MarkdownSpreadsheetBlockProps,
  type MarkdownImageBlockProps,
  type MarkdownPdfBlockProps,
  type MarkdownHtmlBlockProps,
  type MarkdownDocBlockProps,
  type ImageCardStackProps,
  type ImageCardStackItem,
} from './components/markdown'

// State surfaces
export {
  StateSurface,
  EmptyState,
  ErrorState,
  ErrorBanner,
  type StateSurfaceProps,
  type StateVariant,
  type ErrorBannerProps,
  type BannerTone,
} from './components/state/StateSurface'

// UI primitives
export {
  Spinner,
  ThinkingIndicator,
  LoadingIndicator,
  SimpleDropdown,
  SimpleDropdownItem,
  PreviewHeader,
  PreviewHeaderBadge,
  PREVIEW_BADGE_VARIANTS,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuShortcut,
  StyledDropdownMenuContent,
  StyledDropdownMenuItem,
  StyledDropdownMenuSeparator,
  StyledDropdownMenuLabel,
  StyledDropdownMenuSubTrigger,
  StyledDropdownMenuSubContent,
  Menu,
  renderMenuEntries,
  type MenuProps,
  type MenuEntry,
  type MenuItemEntry,
  type MenuSeparatorEntry,
  type MenuLabelEntry,
  type MenuSubmenuEntry,
  BrowserShader,
  InlineExpand,
  BrowserControls,
  BrowserEmptyStateCard,
  FilterableSelectPopover,
  Island,
  IslandContentView,
  IslandFollowUpContentView,
  useIslandNavigation,
  type SpinnerProps,
  type LoadingIndicatorProps,
  type SimpleDropdownProps,
  type SimpleDropdownItemProps,
  type PreviewHeaderProps,
  type PreviewHeaderBadgeProps,
  type PreviewBadgeVariant,
  type BrowserShaderProps,
  type InlineExpandProps,
  type BrowserControlsProps,
  type BrowserEmptyStateCardProps,
  type BrowserEmptyPromptSample,
  type FilterableSelectPopoverProps,
  type FilterableSelectRenderState,
  type IslandProps,
  type IslandContentViewProps,
  type IslandTransitionConfig,
  type IslandActiveViewSize,
  type IslandMorphTarget,
  type IslandFollowUpContentViewProps,
  type IslandFollowUpMode,
  type IslandNavigation,
  type IslandDialogBehavior,
  type AnchorX,
  type AnchorY,
} from './components/ui'

// Tooltip
export {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
} from './components/tooltip'

// Code viewer components
export {
  ShikiCodeViewer,
  ShikiDiffViewer,
  getDiffStats,
  UnifiedDiffViewer,
  getUnifiedDiffStats,
  DiffViewerControls,
  DiffSplitIcon,
  DiffUnifiedIcon,
  DiffBackgroundIcon,
  LANGUAGE_MAP,
  getLanguageFromPath,
  formatFilePath,
  truncateFilePath,
  type ShikiCodeViewerProps,
  type ShikiDiffViewerProps,
  type UnifiedDiffViewerProps,
  type DiffViewerControlsProps,
} from './components/code-viewer'

// Terminal components
export {
  TerminalOutput,
  parseAnsi,
  stripAnsi,
  isGrepContentOutput,
  parseGrepOutput,
  ANSI_COLORS,
  type TerminalOutputProps,
  type ToolType,
  type AnsiSpan,
  type GrepLine,
} from './components/terminal'

// Overlay components
export {
  // Base overlay components
  FullscreenOverlayBase,
  FullscreenOverlayBaseHeader,
  PreviewOverlay,
  ContentFrame,
  ReadingFrame,
  type ReadingLayout,
  CopyButton,
  type FullscreenOverlayBaseProps,
  type FullscreenOverlayBaseHeaderProps,
  type OverlayTypeBadge,
  type PreviewOverlayProps,
  type ContentFrameProps,
  type BadgeVariant,
  type CopyButtonProps,
  // Specialized overlays
  CodePreviewOverlay,
  MultiDiffPreviewOverlay,
  TerminalPreviewOverlay,
  GenericOverlay,
  JSONPreviewOverlay,
  DataTableOverlay,
  DocumentFormattedMarkdownOverlay,
  ImagePreviewOverlay,
  PDFPreviewOverlay,
  detectLanguage,
  detectLanguageFromPath,
  type CodePreviewOverlayProps,
  type MultiDiffPreviewOverlayProps,
  type FileChange,
  type DiffViewerSettings,
  computeChangeStats,
  createFileSections,
  type FileSection,
  type TerminalPreviewOverlayProps,
  type GenericOverlayProps,
  type JSONPreviewOverlayProps,
  type DataTableOverlayProps,
  type DocumentFormattedMarkdownOverlayProps,
  type ImagePreviewOverlayProps,
  type PDFPreviewOverlayProps,
  ActivityCardsOverlay,
  type ActivityCardsOverlayProps,
} from './components/overlay'

// Utilities
export { cn } from './lib/utils'
export { useInitialFocus } from './lib/use-initial-focus'
export { pressable, activateOnKey } from './lib/pressable'
export { fileKind, type FileKind } from './lib/file-kind'
export {
  MOTION_DURATION,
  MOTION_EASE,
  MOTION_DISTANCE,
  MOTION_SCALE,
  MOTION_SPRING,
  motionTween,
  motionSpring,
  type MotionPace,
  type MotionEase,
} from './lib/motion'
export {
  openExternalUrl,
  type OpenExternalUrlResult,
} from './lib/open-external-url'
export {
  setDismissibleLayerBridge,
  getDismissibleLayerBridge,
  type DismissibleLayerBridge,
  type DismissibleLayerRegistration,
  type DismissibleLayerSnapshot,
  type DismissibleLayerType,
} from './lib/dismissible-layer-bridge'

// Layout primitives — Stack / Cluster / Center / Truncate / Switcher
export { Stack, Cluster, Center, Truncate, Switcher } from './components/layout'

// Form atoms — shared by every host so both products inherit one control
export { Button, buttonVariants, type ButtonProps } from './components/ui/Button'

// Layout constants and hooks
export {
  CHAT_LAYOUT,
  CHAT_CLASSES,
  OVERLAY_LAYOUT,
  useOverlayMode,
  type OverlayMode,
} from './lib/layout'

// Tool result parsers
export {
  parseReadResult,
  parseBashResult,
  parseGrepResult,
  parseGlobResult,
  extractOverlayData,
  extractOverlayCards,
  type ReadResult,
  type BashResult,
  type GrepResult,
  type GlobResult,
  type CodeOverlayData,
  type TerminalOverlayData,
  type GenericOverlayData,
  type JSONOverlayData,
  type DocumentOverlayData,
  type OverlayData,
  type OverlayCard,
} from './lib/tool-parsers'

// Turn utilities (pure functions)
export * from './components/chat/turn-utils'

// Icons
export { StaticMarkdownContext } from './components/markdown/static-render-context'
export { PreviewHeaderIconButton } from './components/ui/PreviewHeader'
export {
  FileKindIcon,
  Icon_Folder,
  Icon_Home,
  Icon_Inbox,
  type IconProps,
} from './components/icons'



export { FileReadingSurface } from './components/overlay/FileReadingSurface'
export { AnnotatableMarkdownDocument, type AnnotatableMarkdownDocumentProps } from './components/overlay/AnnotatableMarkdownDocument'
export { AnnotationIslandMenu } from './components/annotations/AnnotationIslandMenu'
export { buildSelectionEntryTransition } from './components/annotations/island-motion'
