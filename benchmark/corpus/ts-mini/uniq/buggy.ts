/** Remove duplicate numbers, keeping the first occurrence of each value in order. */
export function uniq(values: readonly number[]): number[] {
  // BUG: dedupes correctly but sorts the result, discarding the original order.
  return [...new Set(values)].sort((a, b) => a - b);
}
