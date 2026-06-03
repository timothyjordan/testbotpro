/** Convert a string into a URL-friendly slug. */
export function slugify(input: string): string {
  // BUG: leading/trailing hyphens are never stripped, so "!Hello!" -> "-hello-".
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
}
