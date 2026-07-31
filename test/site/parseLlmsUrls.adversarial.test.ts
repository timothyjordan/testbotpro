import { describe, it, expect } from 'vitest';
import { parseLlmsUrls } from '../../scripts/site/agentReadableCheck.mjs';

describe('parseLlmsUrls (adversarial)', () => {
  it('captures a markdown link target of the form ](URL) in a Pages section', () => {
    const doc = [
      '# Docs',
      '',
      '## Pages',
      '',
      '- [Getting Started](https://x.dev/): the intro',
    ].join('\n');
    expect(parseLlmsUrls(doc)).toEqual(['https://x.dev/']);
  });

  it('captures a bare list URL of the form `- URL` in a Markdown-endpoints section', () => {
    const doc = [
      '# Docs',
      '',
      '## Markdown endpoints',
      '',
      '- https://x.dev/index.md',
    ].join('\n');
    expect(parseLlmsUrls(doc)).toEqual(['https://x.dev/index.md']);
  });

  it('captures both a link target and a bare list URL from the same document', () => {
    const doc = [
      '## Pages',
      '- [Home](https://x.dev/): desc',
      '',
      '## Markdown endpoints',
      '- https://x.dev/index.md',
    ].join('\n');
    expect(parseLlmsUrls(doc)).toEqual([
      'https://x.dev/',
      'https://x.dev/index.md',
    ]);
  });

  it('de-duplicates while preserving first-seen order', () => {
    const doc = [
      '## Pages',
      '- [First](https://x.dev/a): one',
      '- [Second](https://x.dev/b): two',
      '- [Again](https://x.dev/a): dup',
      '',
      '## Endpoints',
      '- https://x.dev/b',
      '- https://x.dev/c',
    ].join('\n');
    expect(parseLlmsUrls(doc)).toEqual([
      'https://x.dev/a',
      'https://x.dev/b',
      'https://x.dev/c',
    ]);
  });

  it('ignores a non-URL bullet like `- not a url`', () => {
    const doc = [
      '## Notes',
      '- not a url',
      '- https://x.dev/real',
    ].join('\n');
    expect(parseLlmsUrls(doc)).toEqual(['https://x.dev/real']);
  });

  it('excludes relative link targets like ](/foo)', () => {
    const doc = [
      '## Pages',
      '- [Relative](/foo): local page',
      '- [Absolute](https://x.dev/bar): remote page',
    ].join('\n');
    expect(parseLlmsUrls(doc)).toEqual(['https://x.dev/bar']);
  });

  it('accepts a bare list URL introduced with `* URL`', () => {
    const doc = [
      '## Endpoints',
      '* https://x.dev/star.md',
    ].join('\n');
    expect(parseLlmsUrls(doc)).toEqual(['https://x.dev/star.md']);
  });

  it('includes only http/https URLs', () => {
    const doc = [
      '## Pages',
      '- [Http](http://x.dev/plain): ok',
      '- [Https](https://x.dev/secure): ok',
    ].join('\n');
    expect(parseLlmsUrls(doc)).toEqual([
      'http://x.dev/plain',
      'https://x.dev/secure',
    ]);
  });

  it('returns an empty array (does not throw) for a document with no URLs', () => {
    const doc = [
      '# Just a heading',
      '',
      'Some prose with no links or list URLs.',
    ].join('\n');
    expect(parseLlmsUrls(doc)).toEqual([]);
  });

  it('does not throw on an empty string', () => {
    expect(() => parseLlmsUrls('')).not.toThrow();
    expect(parseLlmsUrls('')).toEqual([]);
  });
});
