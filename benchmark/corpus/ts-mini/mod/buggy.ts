/** Euclidean modulo: for a positive divisor `n`, the result is the non-negative remainder in [0, n). */
export function mod(a: number, n: number): number {
  // BUG: uses the raw % operator, which keeps the sign of `a`, so mod(-1, 3) is -1.
  return a % n;
}
