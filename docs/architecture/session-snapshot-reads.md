# Session snapshot compatibility

Status: accepted

Chat opens the latest page. Search, Map and Trajectory need the entire transcript. Saved sessions acquire compact snapshot references on their next atomic save. Operators need a current client to read or export those files. The legacy RPC returns expanded records within its existing message-size limit.

The [wire contract](../../packages/shared/src/protocol/session-read.ts) and [history page implementation](../../packages/server-core/src/sessions/session-history-page.ts) own chunk and page limits. The [transport tests](../../packages/server-core/src/transport/__tests__/session-read.test.ts) and [storage tests](../../packages/shared/src/sessions/__tests__/snapshot-storage.test.ts) exercise compatibility, corruption and interrupted reads. The [backpressure workflow](../../scripts/verification/session-snapshot-backpressure-workflow.ts) checks overlapping requests and disconnects. The [renderer store tests](../../apps/electron/src/renderer/atoms/__tests__/sessions.isolated.ts) cover live messages arriving during hydration.
