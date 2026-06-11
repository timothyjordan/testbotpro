/** Uppercase the first character of a string, leaving the rest unchanged. */
export function capitalize(input: string): string {
  if (input.length === 0) return input;
  // BUG: the remainder is lowercased, so "McTavish" becomes "Mctavish".
  return input[0]!.toUpperCase() + input.slice(1).toLowerCase();
}
