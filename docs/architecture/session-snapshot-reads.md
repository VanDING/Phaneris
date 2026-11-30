# Session snapshot storage and bounded reads

Status: accepted

Full history reads retain the complete `Session` contract for search, Map, Trajectory and other consumers that need the entire transcript. Ordinary chat can start from the latest page.

- `sessions:readMessages(sessionId, cursor?)` captures an immutable snapshot on the first call. Later calls pull up to 512 KiB of UTF-8 JSONL bytes using the returned read ID and offset. Binary RPC encoding keeps each envelope below the existing 16 MiB limit, even for a single message larger than that limit.
- `sessions:readHistory(sessionId, before?)` opens the latest chat page or the page before a cursor. Each page contains at most 20 user turns and 256 records. Multi-chunk pages use the full-read transport for subsequent chunks. A missing endpoint or invalidated history cursor sends the client through the existing full-read path.
- The first record contains session metadata and the message count. Following records contain messages. The client validates offsets, lengths, UTF-8 and message count, expands snapshot references, and publishes only the complete result.
- Multi-chunk leases belong to one client, workspace and session. They expire after 120 seconds of inactivity and close on completion, read failure or client disconnect. Limits are two reads per client, sixteen globally, 512 MiB per compact snapshot and 1 GiB of total reserved snapshot bytes. Single-chunk reads finish inline. Multi-chunk temporary files use owner-only permissions and may survive a process crash.
- Full reads assemble the complete frontend transcript. Oversized snapshots fail explicitly. Ordinary oversized RPC replies return `PAYLOAD_TOO_LARGE` while a healthy connection stays open. Queue pressure protections remain in place.

## Snapshot references

Both synchronous JSONL writes and the persistence queue use a stream-local dictionary for `promptSnapshot` and `contextSnapshot.tools`. The first occurrence stays inline with a versioned `__craftSnapshotRefs` marker; subsequent identical values carry only references. SHA-256 keys include the snapshot kind. Changing prompts or tool definitions create new entries. Other message and context fields remain intact.

The decoder accepts existing full records and the compact format, restores all public fields, and shares duplicate tool arrays. Missing, conflicting or unsupported references fail the read instead of silently dropping evidence. Existing portable session paths still expand when a session moves.

Existing session files are not bulk-migrated. They become compact on their next normal atomic save. Old application binaries do not understand compact references; use this version to read or export newly saved sessions. The legacy RPC response remains expanded for older clients, subject to its size limit. New clients fall back to that RPC only when connected to an older server without the bounded-read channel.

During a multi-chunk read, renderer hydration merges historical messages with newer live messages by ID, including when the active turn finishes before loading completes.
