// Match persisted source and skill folder names, including existing hyphenated IDs.
export const RESOURCE_SLUG_PATTERN = /^[a-z0-9-]+$/

export function suggestResourceSlug(slug: string): string {
  return slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').replace(/-+/g, '-') || 'valid-slug-name'
}
