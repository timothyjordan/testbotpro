/** Whether `n` is a positive integer power of two (1, 2, 4, 8, ...). */
export function isPowerOfTwo(n: number): boolean {
  if (!Number.isInteger(n) || n <= 0) return false;
  return (n & (n - 1)) === 0;
}
