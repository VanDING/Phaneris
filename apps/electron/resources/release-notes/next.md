# Pending Release Notes

This file accumulates release notes for the next unreleased version. PRs that add user-visible behavior should append a bullet to the relevant section here. Versioned files (`X.Y.Z.md`) are owned by the release skill — never create them in feature commits. The in-app loader only reads `X.Y.Z.md` files, so this file is never shown to users.

## Features

- MCP Sources now negotiate the stateless 2026-07-28 protocol and refresh available tools when a server announces changes.
- Decision settings now offer OpenCode Go, OpenCode Zen and Baseten classifiers from the Pi catalog.
- WebUI users can sign in to ChatGPT with a device code. OpenRouter image editing can use a saved session image as a reference.
- Decision settings now include OpenAI, GitHub Copilot account classifiers and Cloudflare Workers AI. Image-capable classifiers can evaluate a session image.

## Improvements

- **Pi SDK 1.8.0** — OpenRouter image generation now supports models served through its dedicated Images API. The image tool accepts OpenRouter aspect ratios and resolution tiers.
- Source tool additions and removals take effect during an open conversation. Structured `call_llm` results are validated against the requested schema.
- OpenRouter decision costs include reported upstream BYOK charges. Chat and classification share the Copilot account catalog.

## Bug Fixes

- Updated Windows local MCP process launching to cross-spawn 7.1.2.

## Breaking Changes
