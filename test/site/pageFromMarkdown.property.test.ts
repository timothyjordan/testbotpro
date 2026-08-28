import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { pageFromMarkdown } from '../../scripts/site/agentReadable.mjs';

const STRING_FIELDS = [
  'slug',
  'path',
  'mdEndpoint',
  'title',
  'description',
  'updated',
] as const;

describe('pageFromMarkdown (property)', () => {
  it('mdEndpoint is always "/" + slug + ".md"', () => {
    fc.assert(
      fc.property(fc.string(), (slug) => {
        const page = pageFromMarkdown(slug, '');
        expect(page.mdEndpoint).toBe('/' + slug + '.md');
      })
    );
  });

  it('path is "/" iff the slug is exactly "index", otherwise "/" + slug', () => {
    fc.assert(
      fc.property(fc.string(), (slug) => {
        const page = pageFromMarkdown(slug, '# Any Heading\n\nBody.');
        const expected = slug === 'index' ? '/' : '/' + slug;
        expect(page.path).toBe(expected);
      })
    );
  });

  it('the result slug equals the input slug', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (slug, body) => {
        const page = pageFromMarkdown(slug, body);
        expect(page.slug).toBe(slug);
      })
    );
  });

  it('every field is a string and the call does not throw for ordinary strings', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (slug, md) => {
        const page = pageFromMarkdown(slug, md) as unknown as Record<
          string,
          unknown
        >;
        for (const field of STRING_FIELDS) {
          expect(typeof page[field]).toBe('string');
        }
      })
    );
  });

  it('description and updated default to "" when there is no front matter', () => {
    fc.assert(
      fc.property(
        fc.string(),
        // A body with no leading front-matter delimiter.
        fc.string().filter((s) => !s.startsWith('---')),
        (slug, body) => {
          const page = pageFromMarkdown(slug, body);
          expect(page.description).toBe('');
          expect(page.updated).toBe('');
        }
      )
    );
  });

  it('title falls back to the slug when the body is empty (no heading, no front matter)', () => {
    fc.assert(
      fc.property(fc.string(), (slug) => {
        const page = pageFromMarkdown(slug, '');
        expect(page.title).toBe(slug.trim());
      })
    );
  });
});
