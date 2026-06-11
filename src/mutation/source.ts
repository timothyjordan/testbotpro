/** Replace the half-open byte range [start, end) of `source` with `replacement`. */
export function spliceRange(source: string, start: number, end: number, replacement: string): string {
  return source.slice(0, start) + replacement + source.slice(end);
}

/**
 * Convert a 1-based line / 0-based column (the mutation-testing report schema
 * Stryker uses) into a 0-based string offset into `source`.
 */
export function offsetOf(source: string, line: number, column: number): number {
  let offset = 0;
  let currentLine = 1;
  while (currentLine < line && offset < source.length) {
    const nl = source.indexOf('\n', offset);
    if (nl === -1) break;
    offset = nl + 1;
    currentLine++;
  }
  return offset + column;
}
