# Tasks, commissions and runs

| Intent | Mechanism | What the receipt proves |
| --- | --- | --- |
| Plan current work | `update_session_planning` | Changed the session's planning fields |
| Add work for later | `create_task` | Created a backlog task. Execution has not started |
| Delegate a result through the workspace assistant | Use current commission tools and host receipts | The recorded operation and its specific revision |
| Define repeatable work with dependencies | A `task.yaml` definition and a separate explicit run | Definition, dispatch and completion are distinct events |
| Run on a schedule or event | [Automations](./automations.md) | A configured trigger, separate from the outcome of a run |

## Coordination

Respect design-only, review-only and pause requests. A status question does not authorize dispatch. Check current state before changing a brief or resuming work. Update only affected tasks. For a dependent step, wait for the required result. Treat worker responses as evidence to verify against the brief. Review the exact returned revision, distinguishing submitted, reviewed, accepted and published work.

## Execution

For a DAG, specify `defaults.permissionMode` or a permission mode on every node. Validate dependencies, inputs, paths, budgets and acceptance criteria before starting or resuming. Unattended runs cannot grant their own approvals. Report the missing decision and preserve recoverable work. Review [permissions.md](./permissions.md) for restrictive rules.

After interruption check actual tool receipts, run state and external effects before retrying. A queued message does not establish delivery to the model. A completed model turn does not close the board task or accept a file. Leave closed statuses and [Artifact acceptance](./artifacts.md) to the user.
