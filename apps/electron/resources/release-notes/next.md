# Pending Release Notes

This file accumulates release notes for the next unreleased version. PRs that add user-visible behavior should append a bullet to the relevant section here. Versioned files (`X.Y.Z.md`) are owned by the release skill — never create them in feature commits. The in-app loader only reads `X.Y.Z.md` files, so this file is never shown to users.

## Features

- On Windows x64, attach windows, an application with its dialogs, or the local desktop for one turn. Computer Use follows the session permission mode for typing, shortcuts and other actions. The composer shows which model can receive text and screenshots. Pause, take over or stop at any time.
- On Windows x64, drag between visible windows across monitors and drop files from the picker or File Explorer. Select an elevated window explicitly and confirm Windows UAC to let Computer Use work with its controls for the current turn.
- Sign in to a Radius membership with a device code. Phaneris loads the chat models enabled for that account.
- Choose GPT-6.3 Astra with an OpenAI API key or a ChatGPT account.

## Improvements

- The connection picker groups subscriptions separately from OpenRouter credits, API keys and local models. Provider marks follow the light and dark themes.
- Main conversations identify the selected model after a switch. CodeMode can look up a connected tool's inputs and result types by name.

## Bug Fixes

- MCP tools with input field names that providers reject stay available through CodeMode. Searching, preparing a task or reopening a session keeps those fields out of direct model declarations.
- Local MCP sources on Windows can finish disconnecting when a launcher leaves its output pipe open. Closing the host also cleans up active launcher process trees.
- Turning thinking off now works for Qwen3.8, DeepSeek V4 and Kimi K3.1 models that support it on Qwen Token Plan.

## Breaking Changes

- Radius retired its `balanced` model. New connections prefer `deepseek-v4.1-flash` when the account includes it. Sessions pinned to a retired model can select a replacement in the model menu.
