# Permissions Configuration Guide

This guide explains how to configure custom permission rules for Explore mode.

> When the CLI is enabled, use its supported permission commands. Otherwise follow the tools and current scope exposed by the host.
> - `phaneris permission --help`
> - Canonical command reference: [phaneris-cli.md](./phaneris-cli.md)

## Overview

Explore mode is a read-only mode that blocks potentially destructive operations.
Custom permission rules let you allow specific operations that would otherwise be blocked.

The application installs `~/.phaneris/permissions/default.json` if missing or invalid. A newer bundle can merge new patterns and hints. For narrower changes use the relevant workspace or source.

- Workspace: `~/.phaneris/workspaces/{slug}/permissions.json`
- Source: `~/.phaneris/workspaces/{slug}/sources/{source}/permissions.json`

## Auto-Scoping for Source Permissions

**Important:** MCP patterns in a source's `permissions.json` are automatically scoped to that source.

When you write:
```json
{
  "allowedMcpPatterns": [
    { "pattern": "list", "comment": "Allow list operations" }
  ]
}
```

The system converts it to `mcp__<sourceSlug>__.*list` internally. This means:
- Simple patterns like `list` only affect tools from that source
- No risk of accidentally allowing `list` tools from other sources
- Workspace-level patterns still apply globally (for intentional cross-source rules)

## permissions.json Schema

```json
{
  "allowedMcpPatterns": [
    { "pattern": "list", "comment": "Allow list operations" },
    { "pattern": "get", "comment": "Allow get operations" },
    { "pattern": "search", "comment": "Allow search operations" }
  ],
  "allowedApiEndpoints": [
    { "method": "GET", "path": ".*", "comment": "All GET requests" },
    { "method": "POST", "path": "^/search", "comment": "Search POST" }
  ],
  "allowedBashPatterns": [
    { "pattern": "^ls\\s", "comment": "Allow ls commands" }
  ],
  "allowedWritePaths": [
    "/tmp/**",
    "/path/to/project/output/**"
  ],
  "blockedCommandHints": [
    {
      "command": "printf",
      "reason": "printf is not in the default Explore-mode allowlist.",
      "context": "Explore mode keeps a narrow read-only command set.",
      "tryInstead": [
        "Use echo for simple output",
        "Switch to Ask mode for this command"
      ],
      "example": "echo '--- separator ---'"
    },
    {
      "command": "sed",
      "reason": "Only print-only sed is allowed by default.",
      "whenNotMatching": "^sed\\s+-n\\b"
    }
  ]
}
```

## Rule Types

### allowedMcpPatterns

Regex patterns for MCP tool names to allow in Explore mode.

For **source-level** permissions.json, use simple patterns (auto-scoped):
```json
{
  "allowedMcpPatterns": [
    { "pattern": "list", "comment": "All list operations for this source" },
    { "pattern": "get", "comment": "All get operations for this source" },
    { "pattern": "search", "comment": "All search operations for this source" }
  ]
}
```

For **workspace-level** permissions.json (global rules), use full patterns:
```json
{
  "allowedMcpPatterns": [
    { "pattern": "^mcp__.*__list", "comment": "List operations across all sources" }
  ]
}
```

### allowedApiEndpoints

Fine-grained rules for API source requests.

```json
{
  "allowedApiEndpoints": [
    { "method": "GET", "path": ".*", "comment": "All GET requests" },
    { "method": "POST", "path": "^/search", "comment": "Search POST" },
    { "method": "POST", "path": "^/v1/query$", "comment": "Query endpoint" }
  ]
}
```

The workspace assistant has a separate reading/management role. Ordinary endpoint allowances do not grant it business writes. In a Source's own `permissions.json`, a trusted read-only POST operation can be declared explicitly:

```json
{
  "allowedApiEndpoints": [
    { "method": "POST", "path": "^/v1/query$", "readOnly": true }
  ]
}
```

For this role, `readOnly` is honored only for POST with an anchored literal path, matched exactly against the tool's `path` argument. Wildcards, remote annotations and ordinary POST allowances cannot grant this capability. The declaration describes an operation that is read-only for its accepted requests; it cannot turn a mixed read/write endpoint into a query adapter. The Host republishes the constrained schema and checks the current Source policy at every call. Worker execution remains subject to its own permission ceiling.

### allowedBashPatterns

Regex patterns for bash commands to allow.

```json
{
  "allowedBashPatterns": [
    { "pattern": "^ls\\s", "comment": "ls commands" },
    { "pattern": "^git\\s+status", "comment": "git status" },
    { "pattern": "^pwd$", "comment": "pwd command" }
  ]
}
```

### Legacy blockedTools field

`blockedTools` is accepted by the configuration schema for compatibility but is not applied by the current custom-permission parser/merger. Do not use it to enforce a custom deny rule. Core blocked tools come from the built-in mode policy; custom permission files extend allow rules. For an explicit restriction use the supported `tool-call-rules.json` policy. Check scope, tool and argument matches in the current schema. Execute and codemode do not override an applicable block.

### Workspace restrictions

Only edit the workspace's `tool-call-rules.json` if the user authorized this scope. The schema takes `version: 1` and a `rules` list. Each rule blocks a matching tool by exact name (or `*`). The optional `when` condition checks a top-level argument by `equals` or `startsWith`. An invalid rules file blocks calls. A successful `config_validate` check on permissions.json does not validate this separate policy.

Example for a specific tool and target argument, using illustrative names. Check the actual tool name and arguments before applying it.

```json
{
  "version": 1,
  "rules": [
    {
      "id": "hold-public-export",
      "tool": "example_export",
      "when": { "field": "visibility", "equals": "public" },
      "reason": "Keep this workspace's exports private."
    }
  ]
}
```

### Approval policy

Ask to Edit can skip prompts for explicitly allowed paths and approved folders. Guarded allows ordinary project edits but asks about writes outside the working directory and session plans/data. Guarded requires confirmation on a risky, missing or timed-out decision for assessed operations. If Guarded is disabled it falls back to Ask to Edit. Do not assume an unattended worker can approve its own actions. See [tasks.md](./tasks.md) and [computer-use.md](./computer-use.md).

### allowedWritePaths

Glob patterns for directories where writes are allowed. Applies in **Explore** and **Ask to Edit** mode: writes to a matching path run without a prompt, writes elsewhere are blocked in Explore and prompt in Ask to Edit. Use it to let automations run in Ask to Edit instead of Execute.

```json
{
  "allowedWritePaths": [
    "/tmp/**",
    "/path/to/project/output/**"
  ]
}
```

### blockedCommandHints

Command-specific guidance shown when a Bash command is blocked in Explore mode.
This provides deterministic explanations for known commands instead of relying only on closest-pattern heuristics.

```json
{
  "blockedCommandHints": [
    {
      "command": "printf",
      "reason": "printf is not in the default Explore-mode allowlist.",
      "context": "Explore mode keeps a narrow read-only command set.",
      "tryInstead": [
        "Use echo for simple output",
        "Switch to Ask mode for this command"
      ],
      "example": "echo '--- separator ---'"
    },
    {
      "command": "sed",
      "reason": "Only print-only sed is allowed by default.",
      "whenNotMatching": "^sed\\s+-n\\b"
    }
  ]
}
```

Fields:
- `command` (required): Base command name (e.g. `printf`, `sed`)
- `reason` (required): Primary explanation shown to the user
- `context` (optional): Additional policy/risk context
- `tryInstead` (optional): Suggested alternatives
- `example` (optional): Example command
- `whenNotMatching` (optional): Regex condition; hint applies only when command does **not** match this pattern

## Default Behavior in Explore Mode

**Blocked by default:**
- Bash commands (except read-only commands listed below)
- Write, Edit, MultiEdit tools
- MCP tools with write semantics (create, update, delete)
- API POST/PUT/DELETE requests

**Allowed by default:**
- Read, Glob, Grep
- WebFetch, WebSearch
- TodoWrite
- Browser tools (`browser_*` and `mcp__session__browser_*`)
- MCP tools with read semantics (list, get, search)
- Writes within the exact session `plansFolderPath` and `dataFolderPath` from `<session_state>`
- File writes matching configured `allowedWritePaths` (subject to other runtime checks)

Browser tool availability does not authorize changing external data. In Explore, use the browser for inspection; do not use clicks, typing, uploads, or evaluation to bypass the requested read-only scope. See [browser-tools.md](./browser-tools.md#authorization-and-permission-modes).

### Read-Only Bash Commands

These commands are allowed in Explore mode without custom configuration:

| Category | Commands |
|----------|----------|
| **File exploration** | `ls`, `tree`, `cat`, `head`, `tail`, `nl`, `file`, `stat`, `wc`, `du`, `df` |
| **Search** | `find`, `grep`, `rg`, `ag`, `fd`, `locate`, `which` |
| **Git (read-only)** | `git status`, `git log`, `git diff`, `git show`, `git branch`, `git blame`, `git reflog` |
| **GitHub CLI** | `gh pr view/list`, `gh issue view/list`, `gh repo view` |
| **Package managers** | `npm ls/list/outdated`, `yarn list`, `pip list`, `cargo tree` |
| **Quality checks (read-only)** | `bun run typecheck`, `bun run typecheck:all`, `bunx tsc --noEmit`, `tsc --noEmit`, `npm run typecheck`, `yarn typecheck`, `pnpm typecheck` |
| **Browser helper** | `bun run browser-tool --help`, `bun run browser-tool list`, `bun run browser-tool template ...`, `bun run browser-tool parse-url <url>` |
| **System info** | `pwd`, `whoami`, `env`, `ps`, `uname`, `hostname`, `date`, `echo` |
| **Text processing** | `awk`/`gawk`/`mawk`/`nawk` (safe forms), `jq`, `yq`, `sort`, `uniq`, `cut`, `column` |
| **Network diagnostics** | `ping`, `dig`, `nslookup`, `netstat` |
| **Version checks** | `node --version`, `python --version`, etc. |

Notes:
- `echo` is allowed for literal output formatting (e.g. `echo ---`), but redirects and command substitution are still blocked.
- `awk` family commands are allowed for read-only text processing, but dangerous execution primitives (for example `system(...)`, command-pipe `getline`, or `print | "cmd"`) are blocked.

### Compound Commands

Compound commands using `&&`, `||`, and `|` are **allowed** when all parts are safe:

| Construct | Example | Behavior |
|-----------|---------|----------|
| **Logical AND** | `git status && git log` | ✅ Allowed if both commands are safe |
| **Logical OR** | `git status \|\| echo "failed"` | ✅ Allowed if both commands are safe |
| **Pipes** | `git log \| head` | ✅ Allowed if all commands are safe |

Each command is validated independently. If any command is not in the allowlist, the entire compound command is blocked.

### Blocked Shell Constructs

These constructs are blocked by the ordinary Explore Bash check, even if the base command is allowed. The dedicated plans/data write validator can allow supported write commands targeting those exact directories; this is not a general redirect or shell-execution exemption.

| Construct | Examples | Why Blocked |
|-----------|----------|-------------|
| **Background execution** | `&` | Runs asynchronously, could hide activity |
| **Redirects** | `>`, `>>` | Could overwrite files |
| **Command substitution** | `$()`, backticks, `<()`, `>()` | Execute embedded commands |
| **Control characters** | newlines, carriage returns | Act as command separators |

Example: `git status > file.txt` is blocked because `>` could overwrite files.

## Cascading Rules

Rules combine built-in policy and app-level defaults → workspace → active sources:
1. App defaults supply the baseline allow patterns
2. Workspace rules extend that baseline
3. Active-source rules extend it for the session; MCP patterns are scoped as described above

There is no separate agent-level permission file in the current merge context.

Rules are additive - they can only allow more operations, not restrict further.

## Best Practices

1. **Be specific with patterns** - Use anchors (^, $) to avoid over-matching
2. **Add comments** - Explain why each rule exists
3. **Test patterns** - Verify regex matches expected tool names
4. **Minimal permissions** - Only allow what's needed

## Examples

### Read-only Linear access:
```json
{
  "allowedMcpPatterns": [
    { "pattern": "^mcp__linear__(list|get|search)", "comment": "Read operations" }
  ]
}
```

### Search-only API:
```json
{
  "allowedApiEndpoints": [
    { "method": "GET", "path": ".*" },
    { "method": "POST", "path": "^/search" }
  ]
}
```

### Safe git commands:
```json
{
  "allowedBashPatterns": [
    { "pattern": "^git\\s+(status|log|diff|branch)", "comment": "Read-only git" }
  ]
}
```

## Planning in Explore Mode

In Explore mode, you can create implementation plans that the user can accept to transition to execution. Submit a plan when implementation is wanted; a request for analysis alone does not require a plan or a mode change. In Ask/Execute, do not invent an additional SubmitPlan gate for work the user already authorized unless the user explicitly requested plan review.

### When to Create Plans

Create a plan when:
- The task has multiple complex steps
- You want user approval before making changes
- You've gathered enough context and are ready to implement

### Creating a Plan

1. Write your plan to a markdown file in the session's plans folder
2. Call `SubmitPlan` with the file path
3. The user sees a formatted plan with an "Accept Plan" button
4. Clicking "Accept Plan" exits Explore mode and begins implementation

### Plan Format

```markdown
# Plan Title

## Summary
Brief description of what this plan accomplishes.

## Steps
1. **Step description** - Details and approach
2. **Another step** - More details
3. ...
```

### Explore → Implementation Workflow

The recommended workflow:
1. **Explore** - Read files, search code, understand the codebase
2. **Plan** - Write a structured plan to the plans folder
3. **Submit** - Call `SubmitPlan` to present to user
4. **Accept** - User clicks "Accept Plan" to exit Explore mode
5. **Execute** - Re-read the latest `<session_state>` and implement the accepted scope under the resulting mode. Acceptance does not bypass other tool policies or user-only review actions.

This provides a smooth transition from exploration to implementation with user oversight.
