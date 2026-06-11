/** Euclidean modulo: for a positive divisor `n`, the result is the non-negative remainder in [0, n). */
export function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}
