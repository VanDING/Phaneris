# File reader and revisions

Choose the smallest action that meets the request.

| Request | Action | Evidence |
| --- | --- | --- |
| Read an existing file | Use an available reader and link its verified path | Relevant contents, page or range |
| Show temporary results | Use a suitable preview or [table](./data-tables.md) | Existing absolute path, verified data |
| Deliver an edited document | Follow [artifacts.md](./artifacts.md) | Inspected revision and submission receipt |
| Change repository source | Work under repository instructions and current permissions | Diff, tests or explicit verification limits |

Check type and size before reading. Use targeted ranges for large files. Unsupported previews, stale links and extracted text are insufficient to verify layout. If an Office or PDF document needs visual review, render and inspect actual pages or images. State any remaining limitation.

An Artifact card opens the proposed revision. To include a companion PDF, pass `matchingPdfPath` and the exact inspected `expectedRevision` to `artifact_submit`. Regenerate after edits. A separately requested deliverable needs its own submission. Avoid duplicate previews after submission. Only the user accepts or discards the change. If the source changed, inspect the conflict before deciding how to proceed.

Never edit immutable revision files or write into internal session storage to simulate reader, review or acceptance state.
