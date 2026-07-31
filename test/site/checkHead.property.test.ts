import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { checkHead } from '../../scripts/site/agentReadableCheck.mjs';

// Black-box property tests derived from the checkHead spec + facade ONLY.
//
// Contract:
//   checkHead(html: string): { canonical: boolean; lastUpdated: boolean }
//   - canonical    true iff a <link> with rel canonical exists (quotes optional, case-insensitive)
//   - lastUpdated  true iff a <meta> with name last_updated exists (quotes optional, case-insensitive)
//   - Always returns exactly the two boolean keys; never throws.

// Quote styles the spec says are all valid: double, single, or none.
type Quote = '"' | "'" | '';
const quoteArb: fc.Arbitrary<Quote> = fc.constantFrom<Quote>('"', "'", '');

// Build a <link rel=canonical> tag with the given quoting and casing.
function canonicalTag(q: Quote, upperTag: boolean, upperAttr: boolean): string {
  const tag = upperTag ? 'LINK' : 'link';
  const attr = upperAttr ? 'REL' : 'rel';
  return `<${tag} ${attr}=${q}canonical${q} href=${q}https://example.com/${q}>`;
}

// Build a <meta name=last_updated> tag with the given quoting and casing.
function lastUpdatedTag(q: Quote, upperTag: boolean, upperAttr: boolean): string {
  const tag = upperTag ? 'META' : 'meta';
  const attr = upperAttr ? 'NAME' : 'name';
  return `<${tag} ${attr}=${q}last_updated${q} content=${q}2026-07-24${q}>`;
}

// Filler head content that must NOT trip either signal.
const innocuousArb = fc.array(
  fc.constantFrom(
    '<title>Doc</title>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width">',
    '<meta name="description" content="hello">',
    '<link rel="stylesheet" href="/site.css">',
    '<link rel="icon" href="/favicon.ico">',
    '<script src="/app.js"></script>',
    '<p>text with the word canonical in it but not a tag</p>',
    ''
  ),
  { maxLength: 6 }
);

function assemble(parts: string[]): string {
  // Shuffling handled by fast-check via ordering of parts already.
  return `<!doctype html><html><head>${parts.join('')}</head><body></body></html>`;
}

describe('checkHead — invariants', () => {
  it('always returns exactly {canonical, lastUpdated} as booleans, never throws', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const r = checkHead(s);
        expect(Object.keys(r as object).sort()).toEqual(['canonical', 'lastUpdated']);
        expect(typeof r.canonical).toBe('boolean');
        expect(typeof r.lastUpdated).toBe('boolean');
      })
    );
  });
});

describe('checkHead — presence toggles the corresponding boolean', () => {
  it('including a canonical link makes canonical true (any quote/case)', () => {
    fc.assert(
      fc.property(
        quoteArb,
        fc.boolean(),
        fc.boolean(),
        innocuousArb,
        (q, ut, ua, filler) => {
          const html = assemble([...filler, canonicalTag(q, ut, ua)]);
          expect(checkHead(html).canonical).toBe(true);
        }
      )
    );
  });

  it('including a last_updated meta makes lastUpdated true (any quote/case)', () => {
    fc.assert(
      fc.property(
        quoteArb,
        fc.boolean(),
        fc.boolean(),
        innocuousArb,
        (q, ut, ua, filler) => {
          const html = assemble([...filler, lastUpdatedTag(q, ut, ua)]);
          expect(checkHead(html).lastUpdated).toBe(true);
        }
      )
    );
  });

  it('including both tags makes both booleans true', () => {
    fc.assert(
      fc.property(
        quoteArb,
        quoteArb,
        fc.boolean(),
        fc.boolean(),
        innocuousArb,
        (qc, ql, upperTag, upperAttr, filler) => {
          const html = assemble([
            ...filler,
            canonicalTag(qc, upperTag, upperAttr),
            lastUpdatedTag(ql, upperTag, upperAttr),
          ]);
          const r = checkHead(html);
          expect(r.canonical).toBe(true);
          expect(r.lastUpdated).toBe(true);
        }
      )
    );
  });
});

describe('checkHead — absence yields false', () => {
  it('a document with neither signal yields both false', () => {
    fc.assert(
      fc.property(innocuousArb, (filler) => {
        const r = checkHead(assemble(filler));
        expect(r.canonical).toBe(false);
        expect(r.lastUpdated).toBe(false);
      })
    );
  });

  it('each signal is independent: canonical present, last_updated absent', () => {
    fc.assert(
      fc.property(quoteArb, fc.boolean(), fc.boolean(), innocuousArb, (q, ut, ua, filler) => {
        const html = assemble([...filler, canonicalTag(q, ut, ua)]);
        expect(checkHead(html).lastUpdated).toBe(false);
      })
    );
  });

  it('each signal is independent: last_updated present, canonical absent', () => {
    fc.assert(
      fc.property(quoteArb, fc.boolean(), fc.boolean(), innocuousArb, (q, ut, ua, filler) => {
        const html = assemble([...filler, lastUpdatedTag(q, ut, ua)]);
        expect(checkHead(html).canonical).toBe(false);
      })
    );
  });
});
