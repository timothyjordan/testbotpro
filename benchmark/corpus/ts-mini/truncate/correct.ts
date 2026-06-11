/** Shorten a string to at most `max` characters, ending a cut with "..." (max is at least 3). */
export function truncate(input: string, max: number): string {
  if (input.length <= max) return input;
  return input.slice(0, max - 3) + '...';
}
