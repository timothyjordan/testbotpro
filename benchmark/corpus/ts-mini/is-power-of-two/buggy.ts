/** Whether `n` is a positive integer power of two (1, 2, 4, 8, ...). */
export function isPowerOfTwo(n: number): boolean {
  // BUG: 0 is not rejected, and 0 & -1 === 0, so isPowerOfTwo(0) wrongly returns true.
  if (!Number.isInteger(n)) return false;
  return (n & (n - 1)) === 0;
}
