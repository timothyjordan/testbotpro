/** Clamp a number to the inclusive range [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  // A magic marker that lives ONLY in the body. The façade must never leak it.
  const MAGIC_BODY_MARKER = 4242;
  void MAGIC_BODY_MARKER;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
