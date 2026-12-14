# Workspaces

A **workspace** is a fully isolated configuration. It has its own sources,
skills, statuses, labels, automations, projects, pages, and sessions — and its own
directory on disk.

Use separate workspaces for distinct resource and credential contexts. This is application-level organization, not an OS sandbox; explicitly authorized external files or global model connections may still be shared. That isolation is the whole point:
it is the difference between "the agent has access to my GitHub" and "the agent
has access to my work GitHub while I am doing personal work".

## What is inside one

```
~/.phaneris/workspaces/{workspaceId}/
  config.json        workspace settings (name, root path, defaults)
  sessions/          one directory per conversation
  sources/           connections to external services
  skills/            workspace-scoped skills
  statuses/          the workflow states for this workspace
  labels/            the label tree
  automations.json   scheduled and event-driven rules
  projects/ pages/ work-items/   project and page data
  sessions/<id>/artifacts/   managed file revisions for that session
```

The workspace's **root path** is where its work happens by default — the
directory a new session starts in unless you point it elsewhere.

## Switching

The workspace switcher in the top bar changes the whole context: sidebar,
sessions, sources. Each window remembers its own workspace, so you can keep a
work window and a personal window open side by side.

Unread counts are tracked per workspace and shown in the switcher, which is how
you notice that an automation in another workspace did something.

## Moving work between workspaces

Use the session transfer action. The destination applies its own sources, credentials, permissions and paths. Recheck these before continuing. A remote handoff can supply a one-time summary on the first turn. It condenses the original goal, recent corrections and unresolved work. Check consequential details against the original conversation.

Open managed files from the session in the [File Reader](phaneris://docs/go-further/file-reader). Older workspaces may retain a top-level artifacts folder from before migration.

## Remote workspaces

A workspace can live on a remote server rather than on this machine. The desktop
app then talks to it over the network, and the same workspace can be reached from
the browser client or the CLI at the same time.

Session handoff between a local and a remote workspace carries a summary of the
conversation as one-shot context on the destination's first turn, so the agent
there knows what was already decided without replaying the whole transcript.

## Choosing how many to have

**One per context that needs different credentials.** This is the real axis. If
two kinds of work authenticate as different people, they want different
workspaces.

**Not one per project.** Projects are entities inside a workspace; making a
workspace per project multiplies configuration without adding isolation you
needed.

**Two is a fine number.** Most people need a work one and a personal one, and
nothing else. Adding a third is worth doing when you can say what it isolates.

## Backup and recovery

Stop writers before using `bun run workspace:backup create --workspace <dir> --output <new-dir>`, verify with `bun run workspace:verify verify --backup <dir>`, and restore to a separate empty target with `bun run workspace:restore restore --backup <dir> --workspace <target>`. Manifests bind file SHA-256 values; Runtime SQLite uses a consistent snapshot. Non-empty targets refuse by default; explicit force keeps a pre-restore safety copy. Corruption, invalid paths and unsupported links refuse before replacement.

Restoring elsewhere rebases owned live Session, Artifact, workspace-default and local-source paths inside the original workspace. Historical messages, revision bytes and Runtime facts remain unchanged. External content directories and global credentials/keys are outside a workspace backup. Inspect sessions, attachments, Artifact revisions/checkouts and parked effects after startup; do not replay an unknown T1 automatically.

## Next steps

- [Sources](phaneris://docs/sources/overview) — the connections a workspace owns.
- [Skills](phaneris://docs/skills/overview) — and how they resolve across scopes.
- [App Settings](phaneris://docs/reference/config-file) — the workspace list and app-wide defaults.
