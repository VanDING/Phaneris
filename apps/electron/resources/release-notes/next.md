# Pending Release Notes

This file accumulates release notes for the next unreleased version. PRs that add user-visible behavior should append a bullet to the relevant section here. Versioned files (`X.Y.Z.md`) are owned by the release skill — never create them in feature commits. The in-app loader only reads `X.Y.Z.md` files, so this file is never shown to users.

## Features

- Add Agnes AI once to use its API key for both chat and image generation. Existing connections to its official API base are recognized automatically.

- Review generated images in chat, compare several images side by side, quote an image or select a rectangle to edit. Each edit opens as a separate draft and preserves the original.

## Improvements

- Image generation follows the current chat when supported. Set a preferred connection or image model directly below utility models in AI Settings.

- Automatic OpenAI image generation now uses GPT Image 2.6 Sunburst. Choose Flare for quick iterations. Image approval shows the request, model and potential charge.

## Bug Fixes

- Find the image tool with Chinese queries and check output destinations before sending a paid request. Failed requests can be brought back to the composer for review.

## Breaking Changes
