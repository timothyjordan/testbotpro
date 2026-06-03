/** Return the median of a list of numbers. */
export function median(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('median of empty array');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}
