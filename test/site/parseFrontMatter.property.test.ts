import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { parseFrontMatter } from '../../scripts/site/agentReadable.mjs';

// Property / metamorphic tests derived from the parseFrontMatter spec.
// Generators avoid the delimiter '---', colons in keys, and newlines in
// values / keys, so the round-trip semantics of the spec apply cleanly.

// A key: trimmed, no ':' , no '#' as first char, no newline, no '---' sequence.
const keyArb = fc
  .string({ minLength: 1, maxLength: 12 })
  .map((s) => s.replace(/[:\r\n#-]/g, 'x'))
  .map((s) => s.trim())
  .filter((s) => s.length > 0);

// A value: no newline, no leading/trailing space that would be trimmed away
// mid-value, and no '---' sequence. Colons ARE allowed (spec keeps them).
const valueArb = fc
  .string({ minLength: 1, maxLength: 20 })
  .map((s) => s.replace(/[\r\n]/g, ' '))
  .map((s) => s.replace(/-{3,}/g, '--'))
  .map((s) => s.trim())
  .filter((s) => s.length > 0);

// Body text without a leading '---' fence and without CR so comparison is exact.
const bodyArb = fc
  .string({ maxLength: 40 })
  .map((s) => s.replace(/\r/g, ''))
  .filter((s) => !s.startsWith('---'));

describe('parseFrontMatter — structural properties', () => {
  it('always returns { data: object, body: string } and never throws', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const result = parseFrontMatter(s);
        expect(typeof result.body).toBe('string');
        expect(typeof result.data).toBe('object');
        expect(result.data).not.toBeNull();
        expect(Array.isArray(result.data)).toBe(false);
      }),
    );
  });

  it('does not mutate its string argument (same reference returned unchanged)', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const before = s;
        parseFrontMatter(s);
        expect(s).toBe(before);
      }),
    );
  });
});

describe('parseFrontMatter — no fence yields empty data', () => {
  it('returns empty data for any input not starting with a --- fence', () => {
    fc.assert(
      fc.property(bodyArb, (body) => {
        // Ensure the generated body does not begin with a --- line.
        fc.pre(!body.startsWith('---'));
        const { data } = parseFrontMatter(body);
        expect(data).toEqual({});
      }),
    );
  });

  it('returns the CRLF-normalized input as the body when there is no fence', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ maxLength: 10 }).map((s) => s.replace(/[\r\n]/g, 'x')), {
          maxLength: 6,
        }),
        (lines) => {
          // Build a multi-line body that does not start with a fence.
          const crlf = lines.join('\r\n');
          fc.pre(!crlf.startsWith('---'));
          const { data, body } = parseFrontMatter(crlf);
          expect(data).toEqual({});
          expect(body).toBe(crlf.replace(/\r\n/g, '\n'));
          expect(body).not.toContain('\r');
        },
      ),
    );
  });
});

describe('parseFrontMatter — round-trip of key/value maps', () => {
  // Build a record of unique keys mapped to values.
  const entriesArb = fc
    .array(fc.tuple(keyArb, valueArb), { minLength: 1, maxLength: 8 })
    .map((pairs) => {
      const map: Record<string, string> = {};
      for (const [k, v] of pairs) map[k] = v; // later duplicates win, as in parsing
      return map;
    });

  it('recovers the trimmed values for a rendered front-matter block', () => {
    fc.assert(
      fc.property(entriesArb, bodyArb, (map, body) => {
        const block = Object.entries(map)
          .map(([k, v]) => `${k}: ${v}`)
          .join('\n');
        const input = `---\n${block}\n---\n${body}`;
        const { data } = parseFrontMatter(input);
        for (const [k, v] of Object.entries(map)) {
          expect(data[k]).toBe(v);
        }
      }),
    );
  });

  it('returns exactly the text after the closing fence as the body', () => {
    fc.assert(
      fc.property(entriesArb, bodyArb, (map, body) => {
        const block = Object.entries(map)
          .map(([k, v]) => `${k}: ${v}`)
          .join('\n');
        const input = `---\n${block}\n---\n${body}`;
        const { body: parsedBody } = parseFrontMatter(input);
        expect(parsedBody).toBe(body);
      }),
    );
  });

  it('is insensitive to surrounding whitespace padding on keys and values', () => {
    fc.assert(
      fc.property(entriesArb, (map) => {
        const block = Object.entries(map)
          .map(([k, v]) => `   ${k}   :   ${v}   `)
          .join('\n');
        const input = `---\n${block}\n---\nbody`;
        const { data } = parseFrontMatter(input);
        for (const [k, v] of Object.entries(map)) {
          expect(data[k]).toBe(v);
        }
      }),
    );
  });

  it('skips blank and #-comment lines interleaved in the block without affecting data', () => {
    fc.assert(
      fc.property(entriesArb, fc.string({ maxLength: 10 }).map((s) => s.replace(/[\r\n]/g, ' ')), (map, comment) => {
        const lines: string[] = [];
        for (const [k, v] of Object.entries(map)) {
          lines.push('');
          lines.push(`# ${comment}`);
          lines.push(`${k}: ${v}`);
        }
        const input = `---\n${lines.join('\n')}\n---\nbody`;
        const { data } = parseFrontMatter(input);
        for (const [k, v] of Object.entries(map)) {
          expect(data[k]).toBe(v);
        }
      }),
    );
  });

  it('CRLF-rendered blocks parse identically to their \\n form', () => {
    fc.assert(
      fc.property(entriesArb, bodyArb, (map, body) => {
        const block = Object.entries(map)
          .map(([k, v]) => `${k}: ${v}`)
          .join('\n');
        const lf = `---\n${block}\n---\n${body}`;
        const crlf = lf.replace(/\n/g, '\r\n');
        const a = parseFrontMatter(lf);
        const b = parseFrontMatter(crlf);
        expect(b.data).toEqual(a.data);
        expect(b.body).toBe(a.body);
      }),
    );
  });
});

describe('parseFrontMatter — colon-bearing values', () => {
  it('keeps everything after the first colon as the value', () => {
    fc.assert(
      fc.property(keyArb, valueArb, valueArb, (key, left, right) => {
        // value contains an internal ": " sequence
        const value = `${left}: ${right}`;
        const input = `---\n${key}: ${value}\n---\nbody`;
        const { data } = parseFrontMatter(input);
        expect(data[key]).toBe(value);
      }),
    );
  });
});
