/** Count the whitespace-separated words in a string. */
export function wordCount(input: string): number {
  // BUG: an empty or whitespace-only string splits to [""] and is counted as 1 word.
  return input.trim().split(/\s+/).length;
}
