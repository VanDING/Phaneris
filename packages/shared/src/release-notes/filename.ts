/** The in-app feed publishes numeric release files. Pending notes live in next.md. */
export function isReleaseNoteFilename(filename: string): boolean {
  return /^\d+\.\d+\.\d+\.md$/.test(filename);
}
