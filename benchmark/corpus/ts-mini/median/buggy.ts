/** Return the median of a list of numbers. */
export function median(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('median of empty array');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  // BUG: even-length lists return the upper-middle element instead of the
  // average of the two middle values (median of [1,2,3,4] should be 2.5, not 3).
  return sorted[mid]!;
}
