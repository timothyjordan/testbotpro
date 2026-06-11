/** The greatest common divisor of two non-negative integers (gcd(n, 0) = n). */
export function gcd(a: number, b: number): number {
  if (b === 0) return a;
  return gcd(b, a % b);
}
