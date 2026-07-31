import { describe, it, expect } from 'vitest';
import { isExternalRef } from '../../scripts/site/agentReadableCheck.mjs';

// Black-box adversarial tests for isExternalRef, derived from the spec only.
// Contract: isExternalRef(url, allowedHosts) => boolean
// - false for '', whitespace-only, and data:/blob:/# prefixes (case-insensitive)
// - for //host/.. and http(s)://host/.. : true iff host NOT in allowedHosts (case-insensitive)
//   where host is the text after the scheme/// up to the first '/', '?', or '#'
// - for any other (relative) reference: false

describe('isExternalRef — internal / non-external inputs', () => {
  it('returns false for an empty string', () => {
    expect(isExternalRef('', [])).toBe(false);
    expect(isExternalRef('', ['example.com'])).toBe(false);
  });

  it('returns false for whitespace-only strings', () => {
    expect(isExternalRef('   ', [])).toBe(false);
    expect(isExternalRef('\t', [])).toBe(false);
    expect(isExternalRef('\n', [])).toBe(false);
    expect(isExternalRef('  \t \n ', [])).toBe(false);
  });

  it('returns false for data: URLs (case-insensitive)', () => {
    expect(isExternalRef('data:image/png;base64,AAAA', [])).toBe(false);
    expect(isExternalRef('DATA:text/plain,hello', [])).toBe(false);
    expect(isExternalRef('Data:image/svg+xml,<svg/>', [])).toBe(false);
  });

  it('returns false for blob: URLs (case-insensitive)', () => {
    expect(isExternalRef('blob:https://evil.com/uuid', [])).toBe(false);
    expect(isExternalRef('BLOB:abc-123', [])).toBe(false);
    expect(isExternalRef('Blob:xyz', [])).toBe(false);
  });

  it('returns false for fragment (#) references', () => {
    expect(isExternalRef('#', [])).toBe(false);
    expect(isExternalRef('#section', [])).toBe(false);
    expect(isExternalRef('#top', ['example.com'])).toBe(false);
  });

  it('returns false for relative references', () => {
    expect(isExternalRef('/assets/app.js', [])).toBe(false);
    expect(isExternalRef('./styles.css', [])).toBe(false);
    expect(isExternalRef('../img/logo.png', [])).toBe(false);
    expect(isExternalRef('page.html', [])).toBe(false);
    expect(isExternalRef('foo/bar/baz', [])).toBe(false);
  });

  it('returns false for non-http(s) schemes (treated as relative/other)', () => {
    expect(isExternalRef('mailto:a@b.com', [])).toBe(false);
    expect(isExternalRef('tel:+15551234', [])).toBe(false);
    expect(isExternalRef('ftp://cdn.example.com/x', [])).toBe(false);
    expect(isExternalRef('javascript:void(0)', [])).toBe(false);
  });
});

describe('isExternalRef — protocol-relative URLs', () => {
  it('is external when the host is not in allowedHosts', () => {
    expect(isExternalRef('//cdn.other.com/lib.js', ['example.com'])).toBe(true);
    expect(isExternalRef('//other.com/a', [])).toBe(true);
  });

  it('is internal when the host is in allowedHosts', () => {
    expect(isExternalRef('//example.com/lib.js', ['example.com'])).toBe(false);
  });

  it('takes host up to the first / , ? , or #', () => {
    // path delimiter
    expect(isExternalRef('//example.com/deep/path', ['example.com'])).toBe(false);
    // query delimiter
    expect(isExternalRef('//example.com?x=1', ['example.com'])).toBe(false);
    // hash delimiter
    expect(isExternalRef('//example.com#frag', ['example.com'])).toBe(false);
    // and the same host is external when not allowed
    expect(isExternalRef('//example.com?x=1', ['allowed.com'])).toBe(true);
  });

  it('matches host case-insensitively on both sides', () => {
    expect(isExternalRef('//EXAMPLE.COM/lib.js', ['example.com'])).toBe(false);
    expect(isExternalRef('//example.com/lib.js', ['EXAMPLE.COM'])).toBe(false);
    expect(isExternalRef('//Example.Com/lib.js', ['eXaMpLe.cOm'])).toBe(false);
    // still external when a differently-cased host is not present at all
    expect(isExternalRef('//OTHER.COM/lib.js', ['example.com'])).toBe(true);
  });

  it('treats a port as part of the host string', () => {
    // host including port not listed => external
    expect(isExternalRef('//example.com:8080/lib.js', ['example.com'])).toBe(true);
    // host including port listed exactly => internal
    expect(isExternalRef('//example.com:8080/lib.js', ['example.com:8080'])).toBe(false);
  });
});

describe('isExternalRef — absolute http(s) URLs', () => {
  it('is external when the host is not in allowedHosts', () => {
    expect(isExternalRef('https://cdn.other.com/lib.js', ['example.com'])).toBe(true);
    expect(isExternalRef('http://other.com/a.png', ['example.com'])).toBe(true);
  });

  it('is internal when the host is in allowedHosts', () => {
    expect(isExternalRef('https://example.com/lib.js', ['example.com'])).toBe(false);
    expect(isExternalRef('http://example.com/lib.js', ['example.com'])).toBe(false);
  });

  it('takes host up to the first / , ? , or #', () => {
    expect(isExternalRef('https://example.com/deep/path.js', ['example.com'])).toBe(false);
    expect(isExternalRef('https://example.com?v=2', ['example.com'])).toBe(false);
    expect(isExternalRef('https://example.com#frag', ['example.com'])).toBe(false);
    // host-only, no delimiter
    expect(isExternalRef('https://example.com', ['example.com'])).toBe(false);
    // external variants of the same shapes
    expect(isExternalRef('https://other.com/deep/path.js', ['example.com'])).toBe(true);
    expect(isExternalRef('https://other.com?v=2', ['example.com'])).toBe(true);
    expect(isExternalRef('https://other.com#frag', ['example.com'])).toBe(true);
  });

  it('matches host case-insensitively on both sides', () => {
    expect(isExternalRef('HTTPS://EXAMPLE.COM/lib.js', ['example.com'])).toBe(false);
    expect(isExternalRef('https://Example.com/lib.js', ['EXAMPLE.COM'])).toBe(false);
    expect(isExternalRef('https://OTHER.com/lib.js', ['example.com'])).toBe(true);
  });

  it('treats a port as part of the host string', () => {
    expect(isExternalRef('https://example.com:443/lib.js', ['example.com'])).toBe(true);
    expect(isExternalRef('https://example.com:443/lib.js', ['example.com:443'])).toBe(false);
  });

  it('checks membership only against the allowedHosts list, choosing the right host', () => {
    const allowed = ['a.example.com', 'b.example.com'];
    expect(isExternalRef('https://a.example.com/x', allowed)).toBe(false);
    expect(isExternalRef('https://b.example.com/x', allowed)).toBe(false);
    expect(isExternalRef('https://c.example.com/x', allowed)).toBe(true);
  });

  it('returns a boolean and does not throw for string inputs', () => {
    expect(typeof isExternalRef('https://x.com/', [])).toBe('boolean');
    expect(typeof isExternalRef('', [])).toBe('boolean');
    expect(typeof isExternalRef('/rel', ['a.com'])).toBe('boolean');
  });
});
