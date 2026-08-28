# parseFrontMatter

> Parse a leading `---`-delimited front-matter block of simple `key: value` lines.

Signature: `parseFrontMatter(md: string): { data: Record<string,string>, body: string }`

## Should
- When `md` begins with a `---` line, a block of lines, and a closing `---` line, return
  `data` containing one entry per `key: value` line (the value is the text after the FIRST
  `": "` / colon), and `body` equal to everything after the closing `---` delimiter.
- When there is no leading `---` block, return `data` as an empty object and `body` equal to
  the input with line endings normalized to `\n`.
- Normalize CRLF: treat `\r\n` as `\n` before parsing.
- A value that itself contains a colon keeps everything after the first colon
  (e.g. a line `title: a: b` yields value `a: b`).
- Skip blank lines and lines whose first non-space character is `#` inside the block.
- Trim surrounding whitespace from both key and value.

## Acceptance criteria
- Returns an object with a string `body` and an object `data`.
- Does not throw for any string input.
- Does not mutate its argument (strings are immutable; no external state changes).
