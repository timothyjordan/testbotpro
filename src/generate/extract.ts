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
const OPEN_FENCE_LINE_RE = /^ {0,3}(`{3,})([a-zA-Z0-9_-]*)\s*$/;
const CLOSE_FENCE_LINE_RE = /^ {0,3}(`{3,})\s*$/;

function isClosingFenceLine(line: string, minLen = 3): boolean {
  const m = CLOSE_FENCE_LINE_RE.exec(line);
  return m !== null && m[1]!.length >= minLen;
}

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

const FENCE_SCAN_CODE_START_RE =
  /^\s*(?:import[\s{'"]|export[\s{]|describe\s*\(|it\s*\(|test\s*\(|const\s|let\s|var\s|function\s|async\s|await\s|class\s|type\s|interface\s|enum\s)/;

const NON_TS_CODE_START_RE =
  /^\s*(?:from\s+\S+\s+import\s|def\s|package\s|func\s|use\s|fn\s|pub\s|#\[)/;

/**
 * Return true if scanning `lines[start .. end)` (skipping string literals and
 * comments) ends inside an unclosed JS/TS template literal. Used to distinguish
 * an embedded triple-backtick fixture inside a template literal from a real
 * outer closing fence.
 */
function endsInsideTemplateLiteral(lines: string[], start: number, end: number): boolean {
  let state: 'code' | 'single' | 'double' | 'template' | 'blockComment' = 'code';
  for (let i = start; i < end; i++) {
    const line = lines[i]!;
    if (state === 'template' && OPEN_FENCE_LINE_RE.test(line)) continue;
    for (let c = 0; c < line.length; c++) {
      const ch = line[c]!;
      const next = line[c + 1];
      if (state === 'code') {
        if (ch === '/' && next === '/') break;
        if (ch === '/' && next === '*') {
          state = 'blockComment';
          c++;
        } else if (ch === "'") {
          state = 'single';
        } else if (ch === '"') {
          state = 'double';
        } else if (ch === '`') {
          state = 'template';
        }
      } else if (state === 'blockComment') {
        if (ch === '*' && next === '/') {
          state = 'code';
          c++;
        }
      } else if (state === 'single') {
        if (ch === '\\') c++;
        else if (ch === "'") state = 'code';
      } else if (state === 'double') {
        if (ch === '\\') c++;
        else if (ch === '"') state = 'code';
      } else if (state === 'template') {
        if (ch === '\\') c++;
        else if (ch === '`') state = 'code';
      }
    }
    if (state === 'single' || state === 'double') state = 'code';
  }
  return state === 'template';
}

/**
 * True when a line between two fences looks like prose/blank separator rather
 * than a continuation of code (allows inline backtick code spans and parens
 * like "Run it with `pnpm vitest` (Node 22):").
 */
function isProseBetweenFences(line: string): boolean {
  const t = line.trim();
  if (t === '') return true;
  if (FENCE_SCAN_CODE_START_RE.test(line)) return false;
  if (/[;{}]$/.test(t)) return false;
  let backticks = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '`') backticks++;
  }
  if (backticks % 2 !== 0) return false;
  return true;
}

/**
 * Find the closing fence for an outer opening fence at `openIdx`, preserving
 * embedded triple-backtick fixtures inside the code while excluding any
 * trailing fenced blocks (tagged or untagged) that follow the test block after
 * prose.
 */
function findOuterClosingFence(lines: string[], openIdx: number, openFenceLen: number): number {
  let searchEnd = lines.length - 1;
  while (searchEnd > openIdx) {
    let lastClose = -1;
    for (let j = searchEnd; j > openIdx; j--) {
      if (isClosingFenceLine(lines[j]!, openFenceLen)) {
        lastClose = j;
        break;
      }
    }
    if (lastClose === -1) return -1;

    // Check whether `lastClose` closes a separate trailing fenced block
    // (any tag or untagged) that follows an earlier closing fence separated
    // only by prose/blank lines.
    let trailingOpen = -1;
    for (let k = lastClose - 1; k > openIdx; k--) {
      const m = OPEN_FENCE_LINE_RE.exec(lines[k]!);
      if (m && m[1]!.length >= openFenceLen) {
        trailingOpen = k;
        break;
      }
    }

    if (trailingOpen !== -1) {
      let prevClose = -1;
      for (let p = trailingOpen - 1; p > openIdx; p--) {
        if (isClosingFenceLine(lines[p]!, openFenceLen)) {
          prevClose = p;
          break;
        }
        if (!isProseBetweenFences(lines[p]!)) break;
      }
      if (prevClose !== -1 && !endsInsideTemplateLiteral(lines, openIdx + 1, prevClose)) {
        searchEnd = prevClose;
        continue;
      }
    }

    return lastClose;
  }
  return -1;
}

const INLINE_CLOSE_FENCE_RE = /`{3,}\s*$/;

export function extractTestCode(response: string, preferredLang?: string): string {
  const normalized = response.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const isTsOrUnspecified =
    !preferredLang || FENCE_ALIASES.ts!.includes(preferredLang.toLowerCase());
  const acceptedPreferred = preferredLang
    ? new Set(FENCE_ALIASES[preferredLang.toLowerCase()] ?? [preferredLang.toLowerCase()])
    : undefined;

  let untaggedFallback: string | undefined;
  let preferredFallback: string | undefined;
  let fallbackBlock: string | undefined;

  // Scan lines before any code line for an outer line-anchored opening fence.
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (
      FENCE_SCAN_CODE_START_RE.test(line) ||
      (!isTsOrUnspecified && NON_TS_CODE_START_RE.test(line))
    ) {
      break;
    }

    const openMatch = OPEN_FENCE_LINE_RE.exec(line);
    if (!openMatch) continue;

    const fenceLen = openMatch[1]!.length;
    const tag = (openMatch[2] ?? '').toLowerCase();
    const isNonTestTag =
      NON_TEST_FENCE_TAGS.has(tag) && !(acceptedPreferred && acceptedPreferred.has(tag));
    const isOtherLangTag =
      tag.length > 0 && acceptedPreferred !== undefined && !acceptedPreferred.has(tag);
    const isUntaggedWithPreferred = tag === '' && acceptedPreferred !== undefined;

    if (isNonTestTag || isOtherLangTag) {
      // Skip leading non-test or non-preferred language blocks (e.g. a `bash`
      // install snippet or an `html` fixture before a `ts` test) by advancing
      // past their closing fence, keeping the first as a fallback.
      let closeIdx = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (isClosingFenceLine(lines[j]!, fenceLen)) {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx !== -1) {
        const body = lines.slice(i + 1, closeIdx).join('\n').trim();
        if (body.length > 0) {
          if (!isNonTestTag && preferredFallback === undefined) preferredFallback = body;
          if (fallbackBlock === undefined) fallbackBlock = body;
        }
        i = closeIdx;
        continue;
      }
      break;
    }

    // Match the outer closing fence while preserving inner triple-backtick
    // fixtures and excluding trailing fenced blocks.
    const lastClose = findOuterClosingFence(lines, i, fenceLen);
    if (lastClose !== -1) {
      const body = lines.slice(i + 1, lastClose).join('\n').trim();
      if (isUntaggedWithPreferred) {
        // Keep an untagged block as a fallback and continue scanning in case a
        // preferred-language block follows (e.g. install snippet then ```ts).
        if (body.length > 0 && untaggedFallback === undefined) untaggedFallback = body;
        i = lastClose;
        continue;
      }
      if (body.length > 0) return body;
    }

    // Fallback: closing fence glued to the end of the last code line (e.g. `});``` `).
    for (let j = lines.length - 1; j > i; j--) {
      if (INLINE_CLOSE_FENCE_RE.test(lines[j]!)) {
        const lastLine = lines[j]!.replace(INLINE_CLOSE_FENCE_RE, '');
        const body = [...lines.slice(i + 1, j), lastLine].join('\n').trim();
        if (body.length > 0) return body;
      }
    }
    break;
  }

  if (untaggedFallback !== undefined) return untaggedFallback;
  if (preferredFallback !== undefined) return preferredFallback;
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
