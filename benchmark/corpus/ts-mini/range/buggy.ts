/** The ascending integers from `start` up to but not including `end`. */
export function range(start: number, end: number): number[] {
  const out: number[] = [];
  // BUG: uses <= so `end` is included, e.g. range(0, 3) yields [0, 1, 2, 3].
  for (let i = start; i <= end; i++) out.push(i);
  return out;
}
