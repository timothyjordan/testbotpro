/** The greatest common divisor of two non-negative integers (gcd(n, 0) = n). */
export function gcd(a: number, b: number): number {
  // BUG: the base case returns 0 instead of `a`, so every result collapses to 0.
  if (b === 0) return 0;
  return gcd(b, a % b);
}
