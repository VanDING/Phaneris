# File Reader

Open a file link or an Artifact card to inspect the file in the workbench. Start with the file name, path and revision. A link to the original and a card for a proposed revision can show different content.

## Reading and reviewing

- For an existing file, use the available preview or open it in a suitable local app. Some formats have only metadata or a download action.
- For a draft, review the proposed changes. Markdown can offer visual editing when the document can round-trip safely. Use source editing for complex syntax.
- For an Office document, check diagrams, line breaks and tables in the rendered version. When the agent supplies a matching PDF, it belongs to that revision. After edits, check the new rendering.

## Where changes land

A submitted Artifact is ready for your review. **Accept** writes the reviewed version to its destination. **Discard** rejects the proposal. If the original changed, check the conflict before accepting. A link to a file or a chat preview has no acceptance step of its own.

Repository tools can change a working tree directly. Review these changes in Changed and in version control. Check the [Run](phaneris://docs/go-further/run) for the actual actions. See also [Document Tools](phaneris://docs/go-further/document-tools).
