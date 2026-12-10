/**
 * Extract the test code from a model/subagent response. Generators are
 * instructed to return raw code (or a single fenced block), but models
 * occasionally prepend prose ("Here is the test file.") or append sign-offs no
 * matter how hard the prompt insists, so the pipeline is robust to it rather
 * than relying on prompt compliance:
 *
 *   1. An outer line-anchored fenced code block (appearing before any code
 *      line) wins, matching through the last line-anchored closing fence so
 *      triple-backtick fixtures inside the code are never truncated.
 *   2. Otherwise leading lines are dropped until the first line that plausibly
 *      starts a TS module, and trailing prose lines are dropped symmetrically.
 *   3. Nothing between the first and last code lines is ever modified.
 */
const OPEN_FENCE_LINE_RE = /^```([a-zA-Z0-9_-]*)\s*$/;
const CLOSE_FENCE_LINE_RE = /^```\s*$/;

const NON_TEST_FENCE_TAGS = new Set([
  'bash',
  'sh',
  'shell',
  'zsh',
  'console',
  'json',
  'yaml',
  'yml',
  'toml',
  'text',
  'txt',
  'diff',
]);

const FENCE_ALIASES: Record<string, readonly string[]> = {
  ts: ['ts', 'typescript', 'js', 'javascript'],
  typescript: ['ts', 'typescript', 'js', 'javascript'],
  js: ['js', 'javascript', 'ts', 'typescript'],
  javascript: ['js', 'javascript', 'ts', 'typescript'],
  py: ['py', 'python'],
  python: ['py', 'python'],
  rs: ['rs', 'rust'],
  rust: ['rs', 'rust'],
  rb: ['rb', 'ruby'],
  ruby: ['rb', 'ruby'],
};

const NON_TS_CODE_START_RE = /^\s*(?:from\s+\S+\s+import\s|def\s|package\s|func\s|use\s|fn\s|pub\s|#\[)/;

export function extractTestCode(response: string, preferredLang?: string): string {
  const normalized = response.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const isTsOrUnspecified =
    !preferredLang || FENCE_ALIASES.ts!.includes(preferredLang.toLowerCase());
  const acceptedPreferred = preferredLang
    ? new Set(FENCE_ALIASES[preferredLang.toLowerCase()] ?? [preferredLang.toLowerCase()])
    : undefined;

  let fallbackBlock: string | undefined;

  // Scan lines before any code line for an outer line-anchored opening fence.
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (CODE_START_RE.test(line) || (!isTsOrUnspecified && NON_TS_CODE_START_RE.test(line))) {
      break;
    }

    const openMatch = OPEN_FENCE_LINE_RE.exec(line);
    if (!openMatch) continue;

    const tag = (openMatch[1] ?? '').toLowerCase();
    const isNonTestTag =
      NON_TEST_FENCE_TAGS.has(tag) && !(acceptedPreferred && acceptedPreferred.has(tag));

    if (isNonTestTag) {
      // Skip leading non-test blocks (e.g. a `bash` install snippet) by
      // advancing past their closing fence, keeping the first as a fallback.
      let closeIdx = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (CLOSE_FENCE_LINE_RE.test(lines[j]!)) {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx !== -1) {
        const body = lines.slice(i + 1, closeIdx).join('\n').trim();
        if (body.length > 0 && fallbackBlock === undefined) fallbackBlock = body;
        i = closeIdx;
        continue;
      }
      break;
    }

    // Match the LAST line-anchored closing fence so inner triple-backtick
    // fixtures inside the test code are preserved verbatim.
    let lastClose = -1;
    for (let j = lines.length - 1; j > i; j--) {
      if (CLOSE_FENCE_LINE_RE.test(lines[j]!)) {
        lastClose = j;
        break;
      }
    }
    if (lastClose !== -1) {
      const body = lines.slice(i + 1, lastClose).join('\n').trim();
      if (body.length > 0) return body;
    }
    break;
  }

  if (fallbackBlock !== undefined) return fallbackBlock;

  // Only apply the TS/JS prose-trimming heuristic for TS/JS (or unspecified) targets;
  // other languages start with `package`, `from ... import`, `use`, etc.
  if (!isTsOrUnspecified) {
    return normalized.trim();
  }

  let start = 0;
  while (start < lines.length && !CODE_START_RE.test(lines[start]!)) start++;
  if (start === lines.length) return normalized.trim(); // nothing looks like code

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
