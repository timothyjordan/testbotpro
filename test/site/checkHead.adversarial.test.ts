import { describe, it, expect } from 'vitest';
import { checkHead } from '../../scripts/site/agentReadableCheck.mjs';

// Black-box adversarial tests derived from the checkHead spec + facade ONLY.
//
// Contract:
//   checkHead(html: string): { canonical: boolean; lastUpdated: boolean }
//   - canonical    === true iff HTML has a <link> whose rel is `canonical`
//                    (surrounding quotes optional, case-insensitive).
//   - lastUpdated  === true iff HTML has a <meta> whose name is `last_updated`
//                    (surrounding quotes optional, case-insensitive).
//   - Always returns exactly the two boolean keys; never throws.

const CANONICAL_DOUBLE = '<link rel="canonical" href="https://example.com/page">';
const CANONICAL_SINGLE = "<link rel='canonical' href='https://example.com/page'>";
const CANONICAL_NOQUOTE = '<link rel=canonical href=https://example.com/page>';

const LASTUPDATED_DOUBLE = '<meta name="last_updated" content="2026-07-24">';
const LASTUPDATED_SINGLE = "<meta name='last_updated' content='2026-07-24'>";
const LASTUPDATED_NOQUOTE = '<meta name=last_updated content=2026-07-24>';

function doc(...head: string[]): string {
  return `<!doctype html><html><head>${head.join('')}</head><body><p>hi</p></body></html>`;
}

function expectShape(result: unknown): asserts result is { canonical: boolean; lastUpdated: boolean } {
  expect(result).not.toBeNull();
  expect(typeof result).toBe('object');
  const r = result as Record<string, unknown>;
  expect(Object.keys(r).sort()).toEqual(['canonical', 'lastUpdated']);
  expect(typeof r.canonical).toBe('boolean');
  expect(typeof r.lastUpdated).toBe('boolean');
}

describe('checkHead — result shape', () => {
  it('returns exactly two boolean keys for a normal document', () => {
    expectShape(checkHead(doc(CANONICAL_DOUBLE, LASTUPDATED_DOUBLE)));
  });

  it('returns exactly two boolean keys for an empty string', () => {
    expectShape(checkHead(''));
  });

  it('does not throw and keeps shape on garbage input', () => {
    expect(() => checkHead('><<<not really html>>>')).not.toThrow();
    expectShape(checkHead('><<<not really html>>>'));
  });
});

describe('checkHead — both present', () => {
  it('detects both when both tags present (double quotes)', () => {
    const r = checkHead(doc(CANONICAL_DOUBLE, LASTUPDATED_DOUBLE));
    expect(r.canonical).toBe(true);
    expect(r.lastUpdated).toBe(true);
  });
});

describe('checkHead — only canonical', () => {
  it('canonical true, lastUpdated false (double quotes)', () => {
    const r = checkHead(doc(CANONICAL_DOUBLE));
    expect(r.canonical).toBe(true);
    expect(r.lastUpdated).toBe(false);
  });

  it('canonical true, lastUpdated false (single quotes)', () => {
    const r = checkHead(doc(CANONICAL_SINGLE));
    expect(r.canonical).toBe(true);
    expect(r.lastUpdated).toBe(false);
  });

  it('canonical true, lastUpdated false (no quotes)', () => {
    const r = checkHead(doc(CANONICAL_NOQUOTE));
    expect(r.canonical).toBe(true);
    expect(r.lastUpdated).toBe(false);
  });
});

describe('checkHead — only last_updated', () => {
  it('lastUpdated true, canonical false (double quotes)', () => {
    const r = checkHead(doc(LASTUPDATED_DOUBLE));
    expect(r.canonical).toBe(false);
    expect(r.lastUpdated).toBe(true);
  });

  it('lastUpdated true, canonical false (single quotes)', () => {
    const r = checkHead(doc(LASTUPDATED_SINGLE));
    expect(r.canonical).toBe(false);
    expect(r.lastUpdated).toBe(true);
  });

  it('lastUpdated true, canonical false (no quotes)', () => {
    const r = checkHead(doc(LASTUPDATED_NOQUOTE));
    expect(r.canonical).toBe(false);
    expect(r.lastUpdated).toBe(true);
  });
});

describe('checkHead — neither present', () => {
  it('both false for a document with no signals', () => {
    const r = checkHead(doc('<title>Nothing here</title>', '<meta charset="utf-8">'));
    expect(r.canonical).toBe(false);
    expect(r.lastUpdated).toBe(false);
  });

  it('both false for empty string', () => {
    const r = checkHead('');
    expect(r.canonical).toBe(false);
    expect(r.lastUpdated).toBe(false);
  });

  it('a stylesheet link (rel=stylesheet) does not count as canonical', () => {
    const r = checkHead(doc('<link rel="stylesheet" href="/site.css">'));
    expect(r.canonical).toBe(false);
  });

  it('a viewport meta (name=viewport) does not count as last_updated', () => {
    const r = checkHead(doc('<meta name="viewport" content="width=device-width">'));
    expect(r.lastUpdated).toBe(false);
  });
});

describe('checkHead — case-insensitivity', () => {
  it('uppercase tag and attribute names still match canonical', () => {
    const r = checkHead(doc('<LINK REL="canonical" HREF="https://example.com/">'));
    expect(r.canonical).toBe(true);
  });

  it('uppercase tag and attribute names still match last_updated', () => {
    const r = checkHead(doc('<META NAME="last_updated" CONTENT="2026-07-24">'));
    expect(r.lastUpdated).toBe(true);
  });

  it('mixed-case rel value matches (CANONICAL)', () => {
    const r = checkHead(doc('<link rel="CANONICAL" href="https://example.com/">'));
    expect(r.canonical).toBe(true);
  });

  it('mixed-case name value matches (Last_Updated)', () => {
    const r = checkHead(doc('<meta name="Last_Updated" content="2026-07-24">'));
    expect(r.lastUpdated).toBe(true);
  });

  it('single quotes with uppercase attribute (REL=\'canonical\')', () => {
    const r = checkHead(doc("<link REL='canonical' href='https://example.com/'>"));
    expect(r.canonical).toBe(true);
  });
});

describe('checkHead — both present with mixed quoting styles', () => {
  it('canonical no-quotes + last_updated single-quotes', () => {
    const r = checkHead(doc(CANONICAL_NOQUOTE, LASTUPDATED_SINGLE));
    expect(r.canonical).toBe(true);
    expect(r.lastUpdated).toBe(true);
  });

  it('canonical single-quotes + last_updated no-quotes', () => {
    const r = checkHead(doc(CANONICAL_SINGLE, LASTUPDATED_NOQUOTE));
    expect(r.canonical).toBe(true);
    expect(r.lastUpdated).toBe(true);
  });
});
