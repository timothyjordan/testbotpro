/** Uppercase the first character of a string, leaving the rest unchanged. */
export function capitalize(input: string): string {
  if (input.length === 0) return input;
  return input[0]!.toUpperCase() + input.slice(1);
}
