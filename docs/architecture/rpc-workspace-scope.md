# Session and task RPC workspace scope

Status: accepted

The server token grants server access. A connection's claimed workspace selects a routing scope. A deployment with per-account isolation requires server-owned authorization. Unbound legacy clients retain explicit workspace access. Global unread summaries and explicit cross-workspace imports are intentional.

The [session handlers](../../packages/server-core/src/handlers/rpc/sessions.ts) and [task handlers](../../packages/server-core/src/handlers/rpc/tasks.ts) own the operation contracts. The [workspace scope workflow](../../scripts/verification/workspace-scope-workflow.ts) exercises bound, unbound and switched connections. The [task publication workflow](../../scripts/verification/task-publish-boundary-workflow.ts) exercises target ownership before publication.
