# Permissions

Select a mode in the input toolbar. A change affects subsequent actions. It cannot recall an external request already in progress. These are application policies, not operating system isolation.

| Mode | What happens |
| --- | --- |
| Explore (`safe`) | Investigate and plan. Disallowed writes fail. Session plans and data, configured write paths and specific product operations can have exceptions. |
| Ask to Edit (`ask`) | Prompts for actions requiring approval. Explicitly allowed paths and previously approved folders can skip the file prompt. |
| Guarded (`guarded`) | Uses risk assessment for eligible operations. Ordinary in-project edits can proceed. Writes outside the working directory and session plans/data require confirmation, as do risky results, timeouts and unavailable verdicts. If the feature is disabled the mode falls back to Ask to Edit. |
| Execute (`allow-all`) | Allows more actions without prompting within the permitted scope. Explicit tool blocks and user-only decisions still apply. |

## What approval covers

Review the proposed action, target path or service, and its consequences. Approving a particular edit does not grant general permission to send, publish or delete. The user controls [Artifact acceptance](phaneris://docs/go-further/file-reader) and [Page publication](phaneris://docs/go-further/pages) where available.

The [browser](phaneris://docs/browser/overview) blocks uploads, paste, clipboard writes and unrestricted script evaluation in Explore. A click can still submit a form. Disable browser access when you need a stronger boundary. [Computer Use](phaneris://docs/core-concepts/computer-use) also requires a current target grant.

## Rules and scope

Application defaults and workspace or source permission files extend the allowed operations. Missing or invalid app defaults are reinstalled. A newer bundled version can merge additional patterns and hints. Maintain your changes in the appropriate workspace or source configuration. Use restrictive `tool-call-rules.json` rules for explicit blocks. Execute and codemode still respect these rules. Managed configuration paths may require dedicated configuration tools.

## Unattended Tasks

A [Task](phaneris://docs/go-further/tasks) requires an explicit `defaults.permissionMode` or a mode on every node, including on resume. Missing declarations prevent dispatch. Unattended work cannot answer a permission request. Guarded mutations that need an attended decision are blocked. Review the definition and file scope before starting.

## Next steps

- [Sources](phaneris://docs/sources/overview) — what the agent can reach, and how to bound it.
- [Automations](phaneris://docs/automations/overview) — the same modes apply to work that runs without you.
