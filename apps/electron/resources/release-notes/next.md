# Pending Release Notes

This file accumulates release notes for the next unreleased version. PRs that add user-visible behavior should append a bullet to the relevant section here. Versioned files (`X.Y.Z.md`) are owned by the release skill — never create them in feature commits. The in-app loader only reads `X.Y.Z.md` files, so this file is never shown to users.

## Features

- Follow Windows app actions in a local workbench preview, review recent steps, pause or take over. Mark selected apps read-only before sending.

## Breaking changes

- Start with an empty data directory. Set PHANERIS_CONFIG_DIR to a new folder before launching if you have an existing profile. Older profiles, workspaces and backups are left in place. Reconnect accounts and set up any rules you want to use again.
- Update the desktop app, CLI, WebUI and server together. Connections require RPC protocol 2.0. Only current session and resource bundles (v2) and workspace backups (v3) are accepted.
- Theme selection now applies to the whole app. Drafts and private artifacts belong to their individual conversations.
- If a task's previous dispatch cannot be verified, the task pauses for review. A missing model connection requires an explicit replacement.

## Improvements

- Configure the optional `decide` tool in Settings > Models. Automatic decision checks and the separate decision views have been removed. Existing Guarded configurations fall back to Ask to Edit, and automations with retired semantic conditions stay paused for review.

- Computer Use can compare text across selected windows, return changes since the previous observation and yield to keyboard and mouse activity before foreground input.

## Bug Fixes

## Breaking Changes
