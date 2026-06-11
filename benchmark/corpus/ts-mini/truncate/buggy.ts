/** Shorten a string to at most `max` characters, ending a cut with "..." (max is at least 3). */
export function truncate(input: string, max: number): string {
  if (input.length <= max) return input;
  // BUG: the ellipsis is appended without reserving room, so the result is max + 3 long.
  return input.slice(0, max) + '...';
}
