import { describe, it, expect } from 'vitest';
import { findExternalRefs } from '../../scripts/site/agentReadableCheck.mjs';

const HOSTS = ['testbotpro.dev'];

describe('findExternalRefs — resource contexts (src attributes)', () => {
  it('collects an off-host <script src>', () => {
    const html = '<script src="https://cdn.example.com/a.js"></script>';
    expect(findExternalRefs(html, HOSTS)).toEqual(['https://cdn.example.com/a.js']);
  });

  it('collects an off-host <img src>', () => {
    const html = '<img src="https://img.example.com/p.png">';
    expect(findExternalRefs(html, HOSTS)).toEqual(['https://img.example.com/p.png']);
  });

  it('collects an off-host <source src>', () => {
    const html = '<video><source src="https://media.example.com/v.mp4"></video>';
    expect(findExternalRefs(html, HOSTS)).toEqual(['https://media.example.com/v.mp4']);
  });

  it('collects an off-host <iframe src>', () => {
    const html = '<iframe src="https://embed.example.com/frame"></iframe>';
    expect(findExternalRefs(html, HOSTS)).toEqual(['https://embed.example.com/frame']);
  });

  it('collects off-host src from audio, video, track, embed', () => {
    const html = [
      '<audio src="https://a.example.com/s.mp3"></audio>',
      '<video src="https://b.example.com/s.webm"></video>',
      '<track src="https://c.example.com/s.vtt">',
      '<embed src="https://d.example.com/s.swf">',
    ].join('\n');
    expect(findExternalRefs(html, HOSTS)).toEqual([
      'https://a.example.com/s.mp3',
      'https://b.example.com/s.webm',
      'https://c.example.com/s.vtt',
      'https://d.example.com/s.swf',
    ]);
  });
});

describe('findExternalRefs — srcset', () => {
  it('collects every off-host URL in a srcset', () => {
    const html =
      '<img srcset="https://cdn.example.com/1x.png 1x, https://cdn.example.com/2x.png 2x">';
    expect(findExternalRefs(html, HOSTS)).toEqual([
      'https://cdn.example.com/1x.png',
      'https://cdn.example.com/2x.png',
    ]);
  });

  it('collects srcset URLs with width descriptors', () => {
    const html =
      '<source srcset="https://a.example.com/s.jpg 480w, https://b.example.com/m.jpg 800w">';
    expect(findExternalRefs(html, HOSTS)).toEqual([
      'https://a.example.com/s.jpg',
      'https://b.example.com/m.jpg',
    ]);
  });
});

describe('findExternalRefs — <link> loading rels', () => {
  it('collects a stylesheet href', () => {
    const html = '<link rel="stylesheet" href="https://cdn.example.com/app.css">';
    expect(findExternalRefs(html, HOSTS)).toEqual(['https://cdn.example.com/app.css']);
  });

  it('collects preload, icon, apple-touch-icon, and manifest hrefs', () => {
    const html = [
      '<link rel="preload" href="https://cdn.example.com/font.woff2">',
      '<link rel="icon" href="https://cdn.example.com/fav.ico">',
      '<link rel="apple-touch-icon" href="https://cdn.example.com/touch.png">',
      '<link rel="manifest" href="https://cdn.example.com/site.webmanifest">',
    ].join('\n');
    expect(findExternalRefs(html, HOSTS)).toEqual([
      'https://cdn.example.com/font.woff2',
      'https://cdn.example.com/fav.ico',
      'https://cdn.example.com/touch.png',
      'https://cdn.example.com/site.webmanifest',
    ]);
  });

  it('collects the href when it appears before rel in the tag', () => {
    const html = '<link href="https://cdn.example.com/app.css" rel="stylesheet">';
    expect(findExternalRefs(html, HOSTS)).toEqual(['https://cdn.example.com/app.css']);
  });

  it('collects the href when rel appears before href in the tag', () => {
    const html = '<link rel="stylesheet" href="https://cdn.example.com/app.css">';
    expect(findExternalRefs(html, HOSTS)).toEqual(['https://cdn.example.com/app.css']);
  });
});

describe('findExternalRefs — CSS contexts', () => {
  it('collects an off-host url(...)', () => {
    const css = '.hero { background: url("https://cdn.example.com/bg.jpg"); }';
    expect(findExternalRefs(css, HOSTS)).toEqual(['https://cdn.example.com/bg.jpg']);
  });

  it('collects an off-host unquoted url(...)', () => {
    const css = '.hero { background: url(https://cdn.example.com/bg.jpg); }';
    expect(findExternalRefs(css, HOSTS)).toEqual(['https://cdn.example.com/bg.jpg']);
  });

  it('collects an off-host @import target', () => {
    const css = '@import "https://cdn.example.com/theme.css";';
    expect(findExternalRefs(css, HOSTS)).toEqual(['https://cdn.example.com/theme.css']);
  });
});

describe('findExternalRefs — quoting variants and attribute order', () => {
  it('accepts a double-quoted src', () => {
    const html = '<script src="https://cdn.example.com/a.js"></script>';
    expect(findExternalRefs(html, HOSTS)).toEqual(['https://cdn.example.com/a.js']);
  });

  it('accepts a single-quoted src', () => {
    const html = "<script src='https://cdn.example.com/a.js'></script>";
    expect(findExternalRefs(html, HOSTS)).toEqual(['https://cdn.example.com/a.js']);
  });

  it('accepts an unquoted src', () => {
    const html = '<script src=https://cdn.example.com/a.js></script>';
    expect(findExternalRefs(html, HOSTS)).toEqual(['https://cdn.example.com/a.js']);
  });

  it('finds src regardless of other attributes preceding it', () => {
    const html = '<script async defer src="https://cdn.example.com/a.js"></script>';
    expect(findExternalRefs(html, HOSTS)).toEqual(['https://cdn.example.com/a.js']);
  });
});

describe('findExternalRefs — must ignore non-loading references', () => {
  it('ignores an off-host <a href> hyperlink', () => {
    const html = '<a href="https://off.com/page">link</a>';
    expect(findExternalRefs(html, HOSTS)).toEqual([]);
  });

  it('ignores a canonical <link>', () => {
    const html = '<link rel="canonical" href="https://off.com/page">';
    expect(findExternalRefs(html, HOSTS)).toEqual([]);
  });

  it('ignores preconnect, dns-prefetch, and alternate links', () => {
    const html = [
      '<link rel="preconnect" href="https://off.com">',
      '<link rel="dns-prefetch" href="https://off.com">',
      '<link rel="alternate" href="https://off.com/feed">',
    ].join('\n');
    expect(findExternalRefs(html, HOSTS)).toEqual([]);
  });

  it('ignores relative and same-origin URLs', () => {
    const html = [
      '<script src="/local/a.js"></script>',
      '<img src="assets/p.png">',
      '<link rel="stylesheet" href="https://testbotpro.dev/app.css">',
    ].join('\n');
    expect(findExternalRefs(html, HOSTS)).toEqual([]);
  });

  it('returns [] on empty input without throwing', () => {
    expect(findExternalRefs('', HOSTS)).toEqual([]);
  });
});

describe('findExternalRefs — de-duplication and ordering', () => {
  it('reports a repeated off-host URL only once', () => {
    const html = [
      '<script src="https://cdn.example.com/a.js"></script>',
      '<script src="https://cdn.example.com/a.js"></script>',
    ].join('\n');
    expect(findExternalRefs(html, HOSTS)).toEqual(['https://cdn.example.com/a.js']);
  });

  it('preserves first-seen order across distinct URLs', () => {
    const html = [
      '<img src="https://a.example.com/1.png">',
      '<script src="https://b.example.com/2.js"></script>',
      '<link rel="stylesheet" href="https://c.example.com/3.css">',
    ].join('\n');
    expect(findExternalRefs(html, HOSTS)).toEqual([
      'https://a.example.com/1.png',
      'https://b.example.com/2.js',
      'https://c.example.com/3.css',
    ]);
  });

  it('returns an array with no duplicate entries even from mixed contexts', () => {
    const html = [
      '<img src="https://dup.example.com/x.png">',
      '<div style="background: url(https://dup.example.com/x.png)"></div>',
    ].join('\n');
    const out = findExternalRefs(html, HOSTS);
    expect(new Set(out).size).toBe(out.length);
    expect(out).toContain('https://dup.example.com/x.png');
  });

  it('keeps loading refs while dropping interleaved hyperlinks', () => {
    const html = [
      '<a href="https://off.com/ignore">nope</a>',
      '<script src="https://cdn.example.com/keep.js"></script>',
      '<link rel="canonical" href="https://off.com/ignore-too">',
    ].join('\n');
    expect(findExternalRefs(html, HOSTS)).toEqual(['https://cdn.example.com/keep.js']);
  });
});
