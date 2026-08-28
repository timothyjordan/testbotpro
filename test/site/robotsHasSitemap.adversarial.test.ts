import { describe, it, expect } from 'vitest';
import { robotsHasSitemap } from '../../scripts/site/agentReadableCheck.mjs';

describe('robotsHasSitemap (adversarial)', () => {
  it('returns true for a standard Sitemap directive with a value', () => {
    expect(robotsHasSitemap('Sitemap: https://x/sitemap.xml')).toBe(true);
  });

  it('is case-insensitive on the directive name (lowercase sitemap:)', () => {
    expect(robotsHasSitemap('sitemap: https://x/sitemap.xml')).toBe(true);
  });

  it('is case-insensitive on the directive name (uppercase SITEMAP:)', () => {
    expect(robotsHasSitemap('SITEMAP: https://x/sitemap.xml')).toBe(true);
  });

  it('allows leading spaces before Sitemap', () => {
    expect(robotsHasSitemap('   Sitemap: https://x/sitemap.xml')).toBe(true);
  });

  it('allows leading tabs before Sitemap', () => {
    expect(robotsHasSitemap('\t\tSitemap: https://x/sitemap.xml')).toBe(true);
  });

  it('returns false for a Sitemap directive with no value', () => {
    expect(robotsHasSitemap('Sitemap:')).toBe(false);
  });

  it('returns false for a Sitemap directive with only trailing whitespace as value', () => {
    expect(robotsHasSitemap('Sitemap:    ')).toBe(false);
  });

  it('returns false for a robots body with only User-agent and Allow', () => {
    expect(robotsHasSitemap('User-agent: *\nAllow: /')).toBe(false);
  });

  it('returns false for the empty string', () => {
    expect(robotsHasSitemap('')).toBe(false);
  });

  it('returns true when the directive appears on a later line among others', () => {
    const body = [
      'User-agent: *',
      'Disallow: /private',
      'Allow: /',
      'Sitemap: https://x/sitemap.xml',
    ].join('\n');
    expect(robotsHasSitemap(body)).toBe(true);
  });

  it('returns true when a valid Sitemap line is among lines including an empty Sitemap line', () => {
    const body = [
      'User-agent: *',
      'Sitemap:',
      'Sitemap: https://x/sitemap.xml',
    ].join('\n');
    expect(robotsHasSitemap(body)).toBe(true);
  });

  it('does not throw and returns a boolean for arbitrary content', () => {
    const result = robotsHasSitemap('random text\nwith no directive');
    expect(typeof result).toBe('boolean');
    expect(result).toBe(false);
  });
});
