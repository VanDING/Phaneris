# Pending Release Notes

This file accumulates release notes for the next unreleased version. PRs that add user-visible behavior should append a bullet to the relevant section here. Versioned files (`X.Y.Z.md`) are owned by the release skill — never create them in feature commits. The in-app loader only reads `X.Y.Z.md` files, so this file is never shown to users.

## Features

## Improvements

- Inspect the source, size and changes of system prompt modules in Run. Conversations load detailed tool instructions for the current task. Quick edits focus on configuration tools.
- Read English and Simplified Chinese help on the workspace Assistant, task types, memory, the unified reader, Run, tool discovery and Windows Computer Use.

## Bug Fixes

- The workspace Assistant can run a separately authorized copy of a scheduled action using the saved schedule revision. Rechecking an existing occurrence retains its original receipt.

- Computer Use instructions follow the current turn’s available actions. Permission guidance now reflects Guarded confirmation and supported configuration rules.
- Remote handoff summaries prioritize the original goal and recent corrections. Relative dates distinguish the user’s time zone from the host clock.

## Breaking Changes
