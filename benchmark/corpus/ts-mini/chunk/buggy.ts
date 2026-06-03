/** Split an array into consecutive sub-arrays of at most `size` elements. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (size <= 0) throw new RangeError('size must be a positive integer');
  const out: T[][] = [];
  // BUG: loop condition `i + size <= length` drops the final partial chunk.
  for (let i = 0; i + size <= items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}
