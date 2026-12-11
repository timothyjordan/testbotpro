import { describe, expect, it } from "vitest";
import { analyticsBlock } from '../../scripts/site/analyticsInject.mjs';

const START_MARKER = "<!-- analytics:start -->";
const END_MARKER = "<!-- analytics:end -->";
const SCRIPT_TAG_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
const SRC_ANALYTICS_RE =
  /(?:^|\s)src\s*=\s*(?:"\/analytics\.js"|'\/analytics\.js')/i;
const ANY_SRC_RE = /(?:^|\s)src\s*=\s*(?:"[^"]+"|'[^']+'|[^\s"'>]+)/i;
const DEFER_ATTR_RE =
  /(?:^|\s)defer(?:\s*=\s*(?:""|''|"defer"|'defer'|defer))?(?=\s|$)/i;

function extractScriptTags(html: string): Array<{ attrs: string; body: string }> {
  const tags: Array<{ attrs: string; body: string }> = [];
  for (const match of html.matchAll(SCRIPT_TAG_RE)) {
    tags.push({ attrs: match[1] ?? "", body: match[2] ?? "" });
  }
  return tags;
}

describe("analyticsBlock", () => {
  describe("valid GA ids", () => {
    const validIds: Array<[string, string]> = [
      ["standard GA4 measurement id", "G-XXXXXXXXXX"],
      ["alphanumeric GA4 id", "G-A1B2C3D4E5"],
      ["lowercase letters", "g-abcdefghij"],
      ["single lowercase letter (min length 1)", "a"],
      ["single uppercase letter (min length 1)", "Z"],
      ["single digit (min length 1)", "0"],
      ["single underscore (min length 1)", "_"],
      ["single hyphen (min length 1)", "-"],
      ["double hyphen", "--"],
      ["underscores and hyphens only", "_-_-"],
      ["exact max length 40 (all uppercase)", "A".repeat(40)],
      ["exact max length 40 (GA4 prefix)", `G-${"0".repeat(38)}`],
      [
        "exact max length 40 (all allowed char classes)",
        "ABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789-ab",
      ],
    ];

    it.each(validIds)(
      "returns a properly marked deferred same-origin script block for %s",
      (_label, gaId) => {
        expect(gaId.length).toBeGreaterThanOrEqual(1);
        expect(gaId.length).toBeLessThanOrEqual(40);

        let result = "";
        expect(() => {
          result = analyticsBlock(gaId);
        }).not.toThrow();

        expect(typeof result).toBe("string");
        expect(result.length).toBeGreaterThan(0);
        expect(result.startsWith(START_MARKER)).toBe(true);
        expect(result.endsWith(END_MARKER)).toBe(true);

        // Start and end markers should appear exactly once and wrap the content.
        expect(result.split(START_MARKER)).toHaveLength(2);
        expect(result.split(END_MARKER)).toHaveLength(2);

        // Strip HTML comments to ensure the script tag is active markup, not commented out.
        const activeHtml = result.replace(/<!--[\s\S]*?-->/g, "");
        const scriptTags = extractScriptTags(activeHtml);
        expect(scriptTags.length).toBeGreaterThanOrEqual(1);

        const hasAnalyticsScript = scriptTags.some(
          ({ attrs, body }) =>
            SRC_ANALYTICS_RE.test(attrs) &&
            DEFER_ATTR_RE.test(attrs) &&
            body.trim() === "",
        );
        expect(hasAnalyticsScript).toBe(true);
      },
    );

    it("is deterministic for repeated calls with the same valid id", () => {
      const first = analyticsBlock("G-1234567890");
      const second = analyticsBlock("G-1234567890");
      expect(second).toBe(first);
    });
  });

  describe("invalid GA ids", () => {
    const invalidStringIds: Array<[string, string]> = [
      ["empty string", ""],
      ["single space", " "],
      ["whitespace only", "   \t\n  "],
      ["leading space", " G-12345678"],
      ["trailing space", "G-12345678 "],
      ["leading newline", "\nG-12345678"],
      ["trailing newline", "G-12345678\n"],
      ["trailing carriage return", "G-12345678\r"],
      ["embedded space", "G-1234 5678"],
      ["embedded newline", "G-1234\n5678"],
      ["embedded tab", "G-1234\t5678"],
      ["embedded null byte", "G-12345678\0"],
      ["length 41 (one over max)", "A".repeat(41)],
      ["length 41 with GA4 prefix", `G-${"0".repeat(39)}`],
      ["very long string (1000 chars)", `G-${"A".repeat(998)}`],
      ["dot character", "G.12345678"],
      ["forward slash", "G/12345678"],
      ["backslash", "G\\12345678"],
      ["plus sign", "G+12345678"],
      ["equals sign", "G=12345678"],
      ["question mark", "G?12345678"],
      ["hash sign", "G#12345678"],
      ["ampersand", "G&12345678"],
      ["percent encoding", "G%2012345"],
      ["colon", "G:12345678"],
      ["semicolon", "G;12345678"],
      ["at sign", "G@12345678"],
      ["dollar sign", "G$12345678"],
      ["exclamation mark", "G!12345678"],
      ["asterisk", "G*12345678"],
      ["parentheses", "G(12345)"],
      ["brackets", "G[12345]"],
      ["single quote", "G'12345"],
      ["double quote", 'G"12345'],
      ["backtick", "G`12345"],
      ["angle brackets", "G<12345>"],
      ["HTML comment breakout payload", "--><script>alert(1)</script><!--"],
      ["attribute breakout XSS payload", 'G-12345"><script>alert(1)</script>'],
      ["event handler injection", "G-12345' onload='alert(1)"],
      ["javascript URL scheme", "javascript:alert(1)"],
      ["external https URL", "https://www.googletagmanager.com/gtag/js"],
      ["accented Latin letter", "G-é12345"],
      ["Greek letter", "G-Δ12345"],
      ["CJK characters", "G-日本語"],
      ["fullwidth Latin G", "Ｇ-12345"],
      ["fullwidth digits", "G-１２３４５"],
      ["zero-width space", "G-12345\u200B"],
      ["emoji", "G-12345🚀"],
      ["en-dash instead of ASCII hyphen", "G–12345"],
      ["em-dash instead of ASCII hyphen", "G—12345"],
    ];

    it.each(invalidStringIds)(
      'returns "" without throwing for %s',
      (_label, gaId) => {
        let result: unknown;
        expect(() => {
          result = analyticsBlock(gaId);
        }).not.toThrow();
        expect(result).toBe("");
      },
    );

    const nonStringInputs: Array<[string, unknown]> = [
      ["undefined", undefined],
      ["null", null],
      ["number", 12345],
      ["boolean true", true],
      ["boolean false", false],
      ["plain object", {}],
      ["array with valid id string", ["G-12345678"]],
      ["object with valid toString()", { toString: () => "G-12345678" }],
    ];

    it.each(nonStringInputs)(
      'returns "" without throwing for non-string input (%s)',
      (_label, input) => {
        let result: unknown;
        expect(() => {
          result = analyticsBlock(input as string);
        }).not.toThrow();
        expect(result).toBe("");
      },
    );
  });

  describe("must not constraints", () => {
    const sampleValidIds = ["G-XXXXXXXXXX", "G-1234567890", "a", "Z".repeat(40)];

    it.each(sampleValidIds)(
      "does not include any inline <script> body for %s",
      (gaId) => {
        const result = analyticsBlock(gaId);
        expect(result).not.toBe("");

        const openTagCount = (result.match(/<script\b/gi) ?? []).length;
        const scriptTags = extractScriptTags(result);

        // Every <script> opening tag must be properly closed.
        expect(scriptTags.length).toBe(openTagCount);
        expect(scriptTags.length).toBeGreaterThanOrEqual(1);

        for (const { attrs, body } of scriptTags) {
          // Every <script> must load an external/same-origin src and have no inline body.
          expect(ANY_SRC_RE.test(attrs)).toBe(true);
          expect(body.trim()).toBe("");
        }

        // No inline event handlers or javascript: URIs that would require 'unsafe-inline'.
        const activeHtml = result.replace(/<!--[\s\S]*?-->/g, "");
        expect(activeHtml).not.toMatch(/\son[a-z]+\s*=/i);
        expect(activeHtml).not.toMatch(/javascript:/i);
      },
    );

    it.each(sampleValidIds)(
      "does not reference Partytown for %s",
      (gaId) => {
        const result = analyticsBlock(gaId);
        expect(result).not.toBe("");
        expect(result).not.toMatch(/partytown/i);
      },
    );

    it.each(sampleValidIds)(
      "does not reference external https:// (or http:// / protocol-relative) URLs for %s",
      (gaId) => {
        const result = analyticsBlock(gaId);
        expect(result).not.toBe("");
        expect(result).not.toMatch(/https:\/\//i);
        expect(result).not.toMatch(/http:\/\//i);
        expect(result).not.toMatch(/(?:^|\s)src\s*=\s*["']\/\//i);
        expect(result).not.toMatch(/googletagmanager/i);
      },
    );
  });
});
