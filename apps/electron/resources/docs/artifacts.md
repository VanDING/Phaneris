# Artifacts and File Delivery

Artifacts keep a proposed file revision separate from the final destination until the user reviews and accepts it. Read this guide before creating or changing a user deliverable. Use the live tool schemas for exact arguments.

## Choose the delivery path

| Task | Path |
|------|------|
| Inspect or display an existing file without changing it | Open the existing file in the file reader |
| Show a temporary query result or analysis table in chat | `datatable`, `spreadsheet`, or a Preview block as appropriate |
| Create or change a report, Office document, PDF, image, or other user deliverable | Managed Artifact draft → inspect → submit → user accepts |
| Generate or edit an AI image | `image_generate` validates the file and submits it. A ready card completes the request. Leave visual review to the user unless they explicitly request analysis. |
| Build a persistent HTML page or app in the workspace | Pages tools and [pages.md](./pages.md) |
| Change repository code/configuration as part of development | Normal authorized repository tools and project rules; do not wrap each source edit in an Artifact |

Reading an existing file leaves its ownership and delivery state intact. After submission, the Artifact card opens the exact revision in the file reader. A PDF rendered from that revision can appear alongside the main file.

Omit `connectionSlug` and `model` unless the user requests a specific override. The host honors a saved image choice, otherwise it prefers the current chat connection when supported. Chat and image models have different IDs.

For OpenRouter and Agnes AI, pass `aspectRatio` (for example `"16:9"`) and a resolution tier in `size` (for example `"2K"`). Available sizes depend on the model. Agnes Image 2.5 Flash uses the same connection as Agnes chat, supports 1K through 4K and defaults to 1K. Omit background and quality for Agnes. OpenAI image connections accept pixel dimensions such as `"1536x1024"` in `size`.

Use `image_generate` for an edit only when the user asks to change the image. A quotation or a question about a region can be answered directly. To edit, pass the current session's `referenceArtifactId` and exact `referenceRevision`. An OpenAI Images connection must support `/images/edits`. OpenRouter requires a model that accepts images. Agnes accepts a reference on `/images/generations`. The host handles these routes.

For a region edit, copy the three fields on the `image_generate` line in the file follow-up exactly. The `editRegion` fields `x`, `y`, `width` and `height` are percentages from the top left. Add the user's requested change as the prompt. Omit size, format and destination. The host creates a new PNG at the original dimensions and preserves the pixels outside the rectangle. Never expand the selection, switch to text-only generation or repeat a potentially billed operation automatically.

## Paths and revisions

- `sourcePath`: intended final destination. Creating or submitting a draft does **not** write this path. Relative target paths resolve from the session working directory; use an absolute path to avoid ambiguity.
- `editablePath`: mutable managed checkout returned while the Artifact is a draft. Direct file-producing tools write here, not over `sourcePath`.
- `activePath`: immutable revision used for inspection, or the accepted source path after acceptance. Do not edit it.
- `draftRevision`: revision identifier. Use the latest returned revision as `expectedRevision` for edits/submission. External edits are snapshotted by inspection, which can change the revision.
- `initialPath`: optional existing file to copy into a new draft. Useful when a tool has already generated a temporary file. It does not make that temporary file the final deliverable.

Only one of `initialPath`, `initialText`, and `initialBase64` may be supplied when creating a draft. Paths must satisfy the session's allowed roots.

## Workflow

1. Call `artifact_create` with `kind`, `sourcePath`, and optionally `title` and initial content. Choose the kind appropriate to the content (for example `document`, `spreadsheet`, `presentation`, `pdf`, `image`, `html`, `data`, or `text`).
2. For text/JSON, use `artifact_apply` with `artifactId`, `expectedRevision`, and a supported operation (`set_text`, `set_json`, `replace_text`). For Office/PDF/binary generation, write to the returned `editablePath` with the appropriate CLI. If output was already generated at a temporary path, import it with `initialPath` at creation.
3. Call `artifact_inspect`. It snapshots checkout edits, validates the active revision, and refreshes previews where supported. `artifact_render` is an alias: do not call both.
4. Check the actual content and layout as required for the deliverable. Structural validation or an Office Markdown preview alone does not prove pagination, fonts, cropping, formulas, or visual fidelity. For presentations, use `pptx-tool lint` and `pptx-tool render` when visual review is needed; for other formats use an appropriate render/inspection tool.
5. Fix problems in the draft, inspect again, then call `artifact_submit` with the latest revision. The state becomes `ready`, meaning **ready for user review**, not accepted or saved at the final path.
6. For a PDF rendered from that exact draft, pass both `matchingPdfPath` and `expectedRevision` when submitting. The PDF is copied into the Artifact as a revision-bound preview. If the PDF is itself an independent requested deliverable, submit its own Artifact.
7. The Artifact card opens the submitted revision in the file reader. The user can review its contents and destination, then accept it or discard it from the action menu. Report the submission and any remaining validation limitations.

Example arguments for `artifact_create` (subsequent calls use the actual returned ID/revision):

```json
{
  "kind": "text",
  "sourcePath": "/workspace/reports/findings.md",
  "title": "Findings",
  "initialText": "# Findings\n\nVerified results and remaining limitations.\n"
}
```

## Recovery and state

| Situation | Response |
|-----------|----------|
| Revision conflict | Read `artifact_status`, compare current content, and reconcile before applying another edit. Do not blindly replace the expected revision. |
| User edit lease active | Preserve the user's work. Wait for the edit to finish or ask for the necessary handoff; do not bypass the lease with direct writes. |
| Validation failure | Inspect errors, repair the draft, and reinspect before submission. |
| `ready` Artifact needs changes | The session tools do not expose a revise operation. Ask the user to return it to draft in the file reader, or create a clearly identified replacement proposal from the intended content. Do not edit the immutable ready revision. |
| Final source changed since the draft began | The reader opens both versions and can save the reviewed bytes as a sibling copy. A new draft can use the file now on disk, while the earlier proposal stays available for reference. |
| Tool response lost or uncertain | Query `artifact_status` before repeating creation/submission. |
| Tool unavailable or mode blocks creation | Explain the limitation and continue permitted inspection/planning. Do not bypass the review workflow by writing the final path directly. |

In Explore mode, `artifact_status` and `artifact_inspect` are allowed, but create/apply/submit and image generation are blocked. Inspection may refresh managed validation/preview metadata; it does not authorize changing the final file.
