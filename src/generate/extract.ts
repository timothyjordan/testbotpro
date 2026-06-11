/**
 * Extract the test code from a model/subagent response. Generators are
 * instructed to return raw code (or a single fenced block), but models
 * occasionally prepend prose ("Here is the test file.") or append sign-offs no
 * matter how hard the prompt insists, so the pipeline is robust to it rather
 * than relying on prompt compliance:
 *
 *   1. A fenced code block wins (whole-fence contents, verbatim).
 *   2. Otherwise leading lines are dropped until the first line that plausibly
 *      starts a TS module, and trailing prose lines are dropped symmetrically.
 *   3. Nothing between the first and last code lines is ever modified.
 */
export function extractTestCode(response: string): string {
  const fenced = /```(?:ts|typescript|js|javascript)?\s*\n([\s\S]*?)```/i.exec(response);
  if (fenced && fenced[1]) return fenced[1].trim();

  const lines = response.split('\n');

  let start = 0;
  while (start < lines.length && !CODE_START_RE.test(lines[start]!)) start++;
  if (start === lines.length) return response.trim(); // nothing looks like code

  let end = lines.length - 1;
  while (end > start && isTrailingProse(lines[end]!)) end--;

  return lines.slice(start, end + 1).join('\n').trim();
}

const CODE_START_RE =
  /^\s*(?:import[\s{'"]|export[\s{]|\/\/|\/\*|\*|describe\s*\(|it\s*\(|test\s*\(|const\s|let\s|var\s|function\s|async\s|await\s|class\s|type\s|interface\s|enum\s|@\w)/;

/**
 * A trailing line is prose when it is blank or carries none of the structural
 * characters code lines have. Conservative on purpose: a line containing any of
 * `;{}()=` or backticks is kept, so real code is never trimmed.
 */
function isTrailingProse(line: string): boolean {
  const t = line.trim();
  if (t === '') return true;
  return !/[;{}()=`]/.test(t) && !CODE_START_RE.test(line);
}
