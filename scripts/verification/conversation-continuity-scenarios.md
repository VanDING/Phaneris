# Conversation continuity acceptance

| Scenario | Failure to inject | Expected result |
| --- | --- | --- |
| CC01 | Assistant writer held when Host starts, then released | Same Host retries acquisition and loads the same assistant |
| CC02 | Task projection database at a future version | The current conversation produces a safe context, task data is unavailable |
| CC03 | An oversized optional selection in two consecutive resident turns | Both inputs reach inference after removing optional material, independently oversized current input is preserved and reported |
| CC04 | Completed handoff points to a deleted child | Parent accepts and starts a new unrelated input, no deleted data is recreated |
| CC05 | Process exits after saving acknowledgement, before execution | Restart recovers the exact pending input, confirmed or uncertain deliveries are never blindly repeated |
| CC06 | The same client submission arrives twice | One input receipt and queue entry, conflicting payload rejected, identical text with a fresh ID accepted |
| CC07 | Stop with queued attachment-only and ordinary messages, or retry a failed queued entry | Exact saved inputs remain accessible, can be resumed by ID, attachments and skills are preserved, the interrupted turn offers a retry tied to its original input |
| CC08 | A tool asks for human input through a channel without inline buttons | Prompt and supporting detail are rendered in all response modes, an authorized attributed reply or skip resolves the correct question |
| CC09 | Rename, reconnect, or answer from a second client during approval | Unrelated events preserve the prompt, snapshot identifies live requests, settlement removes only the matching ID |
| CC10 | Second send fails while first is running, user drafts a third message or switches sessions | First turn remains controllable, submitted input is retained with its payload, newer draft remains editable |
| CC11 | Model directory is loading or stale | User can submit through Host validation, a confirmed missing connection has a recovery path |
| CC12 | Only session metadata is mounted | Submit uses the real session ID or preserves a local draft with a visible error |

Run from the repository root. The Host and Pi workflows write a manifest, command, per-scenario results and artifact hashes under `.cache/verification`.

```powershell
bun run server:build:subprocess
bun scripts/verification/conversation-continuity-workflow.ts
bun scripts/verification/conversation-crash-recovery-workflow.ts
bun scripts/verification/conversation-capacity-workflow.ts
bun scripts/verification/input-reception-workflow.ts
bun scripts/verification/harness-input-continuity-workflow.ts
bun run test:native-client
```

The browser workflow records its assertions and screenshot in `.cache/capability-integration/input-reception.json` and `.cache/capability-integration/input-reception.png`. The native workflow records the disposable Electron run under `.cache/verification/native-client-*`. Provider and messaging fixtures use local or simulated endpoints.
