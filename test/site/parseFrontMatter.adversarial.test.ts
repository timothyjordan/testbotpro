import { describe, it, expect } from 'vitest';
import { parseFrontMatter } from '../../scripts/site/agentReadable.mjs';

// Black-box adversarial tests derived from the parseFrontMatter spec.
// The oracle comes from the spec's "## Should" and "## Acceptance criteria",
// never from the implementation.

describe('parseFrontMatter — acceptance criteria', () => {
  it('returns an object with a string body and an object data', () => {
    const result = parseFrontMatter('hello');
    expect(typeof result).toBe('object');
    expect(result).not.toBeNull();
    expect(typeof result.body).toBe('string');
    expect(typeof result.data).toBe('object');
    expect(result.data).not.toBeNull();
    expect(Array.isArray(result.data)).toBe(false);
  });

  it('does not throw for assorted string inputs', () => {
    const inputs = [
      '',
      '---',
      '---\n',
      '---\nkey: value',
      '---\n---',
      '---\n---\n',
      'no front matter here',
      ':::',
      '\n\n\n',
      '---\n: novalue\n---\nbody',
      '#',
    ];
    for (const input of inputs) {
      expect(() => parseFrontMatter(input)).not.toThrow();
    }
  });

  it('does not mutate its argument', () => {
    const input = '---\r\ntitle: Hello\r\n---\r\nBody text';
    const copy = input;
    parseFrontMatter(input);
    // strings are immutable; the same reference must be unchanged
    expect(input).toBe(copy);
  });
});

describe('parseFrontMatter — no front-matter block', () => {
  it('returns empty data and the input as body when there is no leading ---', () => {
    const input = 'Just some body text\nwith two lines';
    const { data, body } = parseFrontMatter(input);
    expect(data).toEqual({});
    expect(body).toBe(input);
  });

  it('returns empty data for a single plain line', () => {
    const { data, body } = parseFrontMatter('hello world');
    expect(data).toEqual({});
    expect(body).toBe('hello world');
  });

  it('normalizes CRLF line endings to \\n in the body when there is no front matter', () => {
    const input = 'line one\r\nline two\r\nline three';
    const { data, body } = parseFrontMatter(input);
    expect(data).toEqual({});
    expect(body).toBe('line one\nline two\nline three');
  });

  it('treats an empty string as no front matter', () => {
    const { data, body } = parseFrontMatter('');
    expect(data).toEqual({});
    expect(body).toBe('');
  });

  it('does not treat --- appearing after other content as front matter', () => {
    const input = 'preamble\n---\ntitle: Nope\n---\nbody';
    const { data, body } = parseFrontMatter(input);
    expect(data).toEqual({});
    expect(body).toBe(input);
  });
});

describe('parseFrontMatter — basic front-matter parsing', () => {
  it('parses a simple key: value block and returns the body after the closing ---', () => {
    const input = '---\ntitle: Hello World\ndescription: A page\n---\nThis is the body.';
    const { data, body } = parseFrontMatter(input);
    expect(data).toEqual({ title: 'Hello World', description: 'A page' });
    expect(body).toBe('This is the body.');
  });

  it('returns everything after the closing --- as the body, including further lines', () => {
    const input = '---\ntitle: T\n---\nline 1\nline 2\nline 3';
    const { body } = parseFrontMatter(input);
    expect(body).toBe('line 1\nline 2\nline 3');
  });

  it('produces an empty body when nothing follows the closing ---', () => {
    const input = '---\ntitle: T\n---\n';
    const { data, body } = parseFrontMatter(input);
    expect(data).toEqual({ title: 'T' });
    expect(body).toBe('');
  });

  it('produces empty data for an empty front-matter block', () => {
    const input = '---\n---\nbody here';
    const { data, body } = parseFrontMatter(input);
    expect(data).toEqual({});
    expect(body).toBe('body here');
  });
});

describe('parseFrontMatter — value with colons', () => {
  it('keeps everything after the first colon when the value itself contains a colon', () => {
    const input = '---\ntitle: a: b\n---\nbody';
    const { data } = parseFrontMatter(input);
    expect(data.title).toBe('a: b');
  });

  it('keeps a URL value intact (colons preserved)', () => {
    const input = '---\nurl: https://example.com/path\n---\nbody';
    const { data } = parseFrontMatter(input);
    expect(data.url).toBe('https://example.com/path');
  });

  it('keeps a time value with multiple colons', () => {
    const input = '---\nwhen: 12:34:56\n---\nx';
    const { data } = parseFrontMatter(input);
    expect(data.when).toBe('12:34:56');
  });
});

describe('parseFrontMatter — trimming', () => {
  it('trims surrounding whitespace from both key and value', () => {
    const input = '---\n   title   :    Spaced Out   \n---\nbody';
    const { data } = parseFrontMatter(input);
    expect(data.title).toBe('Spaced Out');
  });

  it('trims key even when value is present without extra padding', () => {
    const input = '---\n  slug:home\n---\nbody';
    const { data } = parseFrontMatter(input);
    expect(data.slug).toBe('home');
  });
});

describe('parseFrontMatter — skipping blank and comment lines', () => {
  it('skips blank lines inside the block', () => {
    const input = '---\ntitle: T\n\ndescription: D\n---\nbody';
    const { data } = parseFrontMatter(input);
    expect(data).toEqual({ title: 'T', description: 'D' });
  });

  it('skips lines whose first non-space character is #', () => {
    const input = '---\n# this is a comment\ntitle: T\n   # indented comment\ndescription: D\n---\nbody';
    const { data } = parseFrontMatter(input);
    expect(data).toEqual({ title: 'T', description: 'D' });
    expect(data['# this is a comment']).toBeUndefined();
  });

  it('ignores a block that contains only comments and blanks', () => {
    const input = '---\n# only a comment\n\n---\nthe body';
    const { data, body } = parseFrontMatter(input);
    expect(data).toEqual({});
    expect(body).toBe('the body');
  });
});

describe('parseFrontMatter — CRLF normalization with front matter', () => {
  it('parses CRLF front matter and normalizes the body to \\n', () => {
    const input = '---\r\ntitle: Hello\r\ndescription: World\r\n---\r\nbody one\r\nbody two';
    const { data, body } = parseFrontMatter(input);
    expect(data).toEqual({ title: 'Hello', description: 'World' });
    expect(body).toBe('body one\nbody two');
    expect(body).not.toContain('\r');
  });
});
