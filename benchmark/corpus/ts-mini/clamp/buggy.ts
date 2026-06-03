/** Constrain a number to the inclusive range [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  // BUG: upper bound is never enforced — values above max pass through unchanged.
  return value;
}
