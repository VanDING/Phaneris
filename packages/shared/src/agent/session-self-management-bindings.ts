/**
 * Session Self-Management Bindings
 *
 * Attaches session-scoped tool properties (session management, tasks,
 * messaging, Artifacts, Pages, decide) to a SessionToolContext using
 * Object.defineProperty with non-memoized lazy getters. Each access resolves
 * the callback from the session-scoped tool callback registry at call time,
 * so late merges and callback replacements are immediately visible without
 * recreating the context.
 *
 * Used by both the Claude and Pi agent paths to ensure a single binding
 * implementation — the root cause of #511 was that PiAgent's context was
 * missing these bindings entirely.
 *
 * Design rules:
 * - Each getter calls getSessionScopedToolCallbacks() fresh — NO memoization
 * - Returns undefined when the callback is missing — NO no-ops, NO fake data
 * - getSessionInfo is the only field that wraps (for sid ?? sessionId defaulting)
 * - All other fields return the raw registry callback directly (signatures match)
 */

import type { SessionToolContext } from '@phaneris/session-tools-core';
import { getSessionScopedToolCallbacks } from './session-scoped-tool-callback-registry.ts';

/**
 * Attach session self-management bindings to a SessionToolContext.
 *
 * Defines lazy getters for session-management, messaging, task, Artifact,
 * image-generation, and Pages callbacks.
 *
 * @param context - The SessionToolContext to augment (mutated in place)
 * @param sessionId - The session ID for registry lookup and getSessionInfo defaulting
 */
export function attachSessionSelfManagementBindings(
  context: SessionToolContext,
  sessionId: string,
): void {
  Object.defineProperty(context, 'assistantCoordinate', { get: () => getSessionScopedToolCallbacks(sessionId)?.assistantCoordinateFn, configurable: true, enumerable: true });
  for (const key of ['productCapabilities', 'inspectProduct', 'configureProduct'] as const) {
    Object.defineProperty(context, key, { get: () => getSessionScopedToolCallbacks(sessionId)?.[key], configurable: true, enumerable: true });
  }
  Object.defineProperty(context, 'reportTaskResult', { get: () => getSessionScopedToolCallbacks(sessionId)?.reportTaskResultFn, configurable: true, enumerable: true });
  Object.defineProperty(context, 'assistantContext', { get: () => getSessionScopedToolCallbacks(sessionId)?.assistantContextFn, configurable: true, enumerable: true });
  Object.defineProperty(context, 'assistantWorkerControl', { get: () => getSessionScopedToolCallbacks(sessionId)?.assistantWorkerControlFn, configurable: true, enumerable: true });
  // Direct pass-through bindings — signatures match, no wrapping needed.
  for (const [key, callback] of [['assistantMethod', 'assistantMethodFn'], ['assistantScenarioCapture', 'assistantScenarioCaptureFn'], ['assistantScenarioSearch', 'assistantScenarioSearchFn'], ['assistantMemoryInspect', 'assistantMemoryInspectFn'], ['assistantMemoryMaintenance', 'assistantMemoryMaintenanceFn'], ['assistantContextHistory', 'assistantContextHistoryFn'], ['assistantMemoryUpdate', 'assistantMemoryUpdateFn'], ['assistantDelegate', 'assistantDelegateFn'], ['assistantWorkerOptions', 'assistantWorkerOptionsFn'], ['assistantWork', 'assistantWorkFn'], ['assistantCancelWork', 'assistantCancelWorkFn'], ['delegationCreate', 'delegationCreateFn'], ['delegationAmend', 'delegationAmendFn'], ['delegationQuery', 'delegationQueryFn'], ['delegationControl', 'delegationControlFn'], ['delegationVerify', 'delegationVerifyFn']] as const) {
    Object.defineProperty(context, key, {
      get: () => getSessionScopedToolCallbacks(sessionId)?.[callback],
      configurable: true, enumerable: true,
    });
  }
  Object.defineProperty(context, 'assistantMemorySearch', {
    get: () => getSessionScopedToolCallbacks(sessionId)?.assistantMemorySearchFn,
    configurable: true, enumerable: true,
  });
  Object.defineProperty(context, 'assistantHistorySearch', {
    get: () => getSessionScopedToolCallbacks(sessionId)?.assistantHistorySearchFn,
    configurable: true,
  });
  Object.defineProperty(context, 'assistantDeliveryAck', {
    get: () => getSessionScopedToolCallbacks(sessionId)?.assistantDeliveryAckFn,
    configurable: true,
  });
  Object.defineProperty(context, 'assistantMemoryRead', {
    get: () => getSessionScopedToolCallbacks(sessionId)?.assistantMemoryReadFn,
    configurable: true, enumerable: true,
  });
  // Each getter resolves fresh from the registry on every access.
  Object.defineProperty(context, 'appendProjectMemory', {
    get: () => getSessionScopedToolCallbacks(sessionId)?.appendProjectMemoryFn,
    configurable: true, enumerable: true,
  });
  Object.defineProperty(context, 'readProjectMemory', { get: () => getSessionScopedToolCallbacks(sessionId)?.readProjectMemoryFn, configurable: true, enumerable: true });
  Object.defineProperty(context, 'searchProjectMemory', { get: () => getSessionScopedToolCallbacks(sessionId)?.searchProjectMemoryFn, configurable: true, enumerable: true });
  Object.defineProperty(context, 'readSessionMessages', {
    get: () => getSessionScopedToolCallbacks(sessionId)?.readSessionMessagesFn,
    configurable: true, enumerable: true,
  });
  Object.defineProperty(context, 'mcpSources', {
    get: () => getSessionScopedToolCallbacks(sessionId)?.mcpSources,
    configurable: true, enumerable: true,
  });

  Object.defineProperty(context, 'setSessionLabels', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.setSessionLabelsFn;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'setSessionStatus', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.setSessionStatusFn;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'updateSessionPlanning', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.updateSessionPlanningFn;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'archiveSession', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.archiveSessionFn;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'listSessions', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.listSessionsFn;
    },
    configurable: true,
    enumerable: true,
  });

  // listBackgroundTasks defaults sid → sessionId (like getSessionInfo)
  Object.defineProperty(context, 'listBackgroundTasks', {
    get() {
      const fn = getSessionScopedToolCallbacks(sessionId)?.listBackgroundTasksFn;
      if (!fn) return undefined;
      return (sid?: string) => fn(sid ?? sessionId);
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'resolveLabels', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.resolveLabelsFn;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'resolveStatus', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.resolveStatusFn;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'sendAgentMessage', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.sendAgentMessageFn;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'activateSourceInSession', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.activateSourceInSessionFn;
    },
    configurable: true,
    enumerable: true,
  });

  // Messaging gateway bindings
  Object.defineProperty(context, 'getMessagingBindings', {
    get() {
      const fn = getSessionScopedToolCallbacks(sessionId)?.getMessagingBindingsFn;
      if (!fn) return undefined;
      return (sid: string) => fn(sid ?? sessionId);
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'unbindMessagingChannel', {
    get() {
      const fn = getSessionScopedToolCallbacks(sessionId)?.unbindMessagingChannelFn;
      if (!fn) return undefined;
      return (sid: string, platform?: string) => fn(sid ?? sessionId, platform);
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'createTask', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.createTaskFn;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'artifactStatus', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.artifactStatusFn;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'artifactCreate', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.artifactCreateFn;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'artifactApply', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.artifactApplyFn;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'artifactInspect', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.artifactInspectFn;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'artifactSubmit', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.artifactSubmitFn;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'pages', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.pages;
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'decide', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.decide;
    },
    configurable: true,
    enumerable: true,
  });

  // getSessionInfo needs wrapping to default sid → sessionId
  Object.defineProperty(context, 'getSessionInfo', {
    get() {
      const fn = getSessionScopedToolCallbacks(sessionId)?.getSessionInfoFn;
      if (!fn) return undefined;
      return (sid?: string) => fn(sid ?? sessionId);
    },
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(context, 'imageGenerate', {
    get() {
      return getSessionScopedToolCallbacks(sessionId)?.imageGenerateFn;
    },
    configurable: true,
    enumerable: true,
  });
}
