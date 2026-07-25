import { describe, it, expect } from 'vitest';
import { pageFromMarkdown } from '../../scripts/site/agentReadable.mjs';

const STRING_FIELDS = [
  'slug',
  'path',
  'mdEndpoint',
  'title',
  'description',
  'updated',
] as const;

function expectAllStrings(page: Record<string, unknown>): void {
  for (const field of STRING_FIELDS) {
    expect(typeof page[field]).toBe('string');
  }
}

describe('pageFromMarkdown (adversarial)', () => {
  it('maps the "index" slug to root path "/"', () => {
    const page = pageFromMarkdown('index', '# Home\n\nWelcome.');
    expect(page.slug).toBe('index');
    expect(page.path).toBe('/');
    expect(page.mdEndpoint).toBe('/index.md');
    expectAllStrings(page as unknown as Record<string, unknown>);
  });

  it('maps a non-index slug to "/" + slug', () => {
    const page = pageFromMarkdown('about', '# About\n\nStuff.');
    expect(page.slug).toBe('about');
    expect(page.path).toBe('/about');
    expect(page.mdEndpoint).toBe('/about.md');
    expectAllStrings(page as unknown as Record<string, unknown>);
  });

  it('uses the front-matter title when present (over a body heading)', () => {
    const md = [
      '---',
      'title: Front Matter Title',
      '---',
      '# A Different Heading',
      '',
      'Body text.',
    ].join('\n');
    const page = pageFromMarkdown('pricing', md);
    expect(page.title).toBe('Front Matter Title');
    expect(page.slug).toBe('pricing');
    expect(page.path).toBe('/pricing');
    expect(page.mdEndpoint).toBe('/pricing.md');
  });

  it('falls back to the first "# " heading when there is no front matter', () => {
    const md = '# Heading Title\n\nSome paragraph text.';
    const page = pageFromMarkdown('guide', md);
    expect(page.title).toBe('Heading Title');
  });

  it('falls back to the slug when neither front matter nor a "# " heading exist', () => {
    const md = 'Just a paragraph with no heading and no front matter.';
    const page = pageFromMarkdown('notes', md);
    expect(page.title).toBe('notes');
  });

  it('trims surrounding whitespace from a heading-derived title', () => {
    const md = '#    Trimmed Heading   \n\nBody.';
    const page = pageFromMarkdown('trimmed', md);
    expect(page.title).toBe('Trimmed Heading');
    // The chosen title must never carry leading/trailing whitespace.
    expect(page.title).toBe(page.title.trim());
  });

  it('defaults description and updated to "" when the front matter omits them', () => {
    const md = '---\ntitle: Only A Title\n---\n# Body\n\nText.';
    const page = pageFromMarkdown('sparse', md);
    expect(page.description).toBe('');
    expect(page.updated).toBe('');
  });

  it('reads description and updated from the front matter when present', () => {
    const md = [
      '---',
      'title: Full Page',
      'description: A complete descriptor.',
      'updated: 2026-01-15',
      '---',
      '# Ignored Heading',
      '',
      'Body.',
    ].join('\n');
    const page = pageFromMarkdown('full', md);
    expect(page.title).toBe('Full Page');
    expect(page.description).toBe('A complete descriptor.');
    expect(page.updated).toBe('2026-01-15');
  });

  it('returns every field as a string and does not throw on an empty body', () => {
    const page = pageFromMarkdown('empty', '');
    expectAllStrings(page as unknown as Record<string, unknown>);
    expect(page.slug).toBe('empty');
    expect(page.path).toBe('/empty');
    expect(page.mdEndpoint).toBe('/empty.md');
    // No title source at all: falls back to the slug.
    expect(page.title).toBe('empty');
    expect(page.description).toBe('');
    expect(page.updated).toBe('');
  });
});
