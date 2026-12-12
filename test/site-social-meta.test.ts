import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SITE_DIR = resolve(import.meta.dirname, '..', 'site');
const SITE_ORIGIN = 'https://testbotpro.dev';

function getMetaContent(html: string, attr: 'property' | 'name', key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<meta\\s+[^>]*${attr}="${escaped}"[^>]*content="([^"]*)"[^>]*>`, 'i');
  return pattern.exec(html)?.[1] ?? null;
}

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = readFileSync(filePath);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A, followed by IHDR chunk length/type and width/height BE uint32s
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(buf.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe('site social sharing metadata (TJ-2257)', () => {
  const htmlFiles = readdirSync(SITE_DIR).filter((file) => file.endsWith('.html'));

  it('ships valid 1200x630 PNG OG and Twitter Card tags on every site HTML page', () => {
    expect(htmlFiles.length).toBeGreaterThanOrEqual(3);

    for (const file of htmlFiles) {
      const html = readFileSync(join(SITE_DIR, file), 'utf8');

      const ogTitle = getMetaContent(html, 'property', 'og:title');
      const ogDesc = getMetaContent(html, 'property', 'og:description');
      const ogImage = getMetaContent(html, 'property', 'og:image');
      const ogImageType = getMetaContent(html, 'property', 'og:image:type');
      const ogImageWidth = getMetaContent(html, 'property', 'og:image:width');
      const ogImageHeight = getMetaContent(html, 'property', 'og:image:height');
      const ogImageAlt = getMetaContent(html, 'property', 'og:image:alt');

      const twitterCard = getMetaContent(html, 'name', 'twitter:card');
      const twitterTitle = getMetaContent(html, 'name', 'twitter:title');
      const twitterDesc = getMetaContent(html, 'name', 'twitter:description');
      const twitterImage = getMetaContent(html, 'name', 'twitter:image');
      const twitterImageAlt = getMetaContent(html, 'name', 'twitter:image:alt');

      expect(ogImage, `${file}: og:image must be a same-origin PNG URL`).toMatch(
        new RegExp(`^${SITE_ORIGIN.replace(/\./g, '\\.')}/assets/.+\\.png$`),
      );
      expect(ogImageType, `${file}: og:image:type`).toBe('image/png');
      expect(ogImageWidth, `${file}: og:image:width`).toBe('1200');
      expect(ogImageHeight, `${file}: og:image:height`).toBe('630');
      expect(ogImageAlt?.trim().length, `${file}: og:image:alt`).toBeGreaterThan(10);

      expect(twitterCard, `${file}: twitter:card`).toBe('summary_large_image');
      expect(twitterTitle, `${file}: twitter:title`).toBe(ogTitle);
      expect(twitterDesc, `${file}: twitter:description`).toBe(ogDesc);
      expect(twitterImage, `${file}: twitter:image`).toBe(ogImage);
      expect(twitterImageAlt, `${file}: twitter:image:alt`).toBe(ogImageAlt);

      const relPath = ogImage!.slice(SITE_ORIGIN.length + 1);
      const assetPath = join(SITE_DIR, relPath);
      expect(existsSync(assetPath), `${file}: referenced image ${relPath} must exist`).toBe(true);
      expect(readPngDimensions(assetPath)).toEqual({ width: 1200, height: 630 });
    }
  });
});
