import { describe, expect, it } from 'vitest';
import { NAME, VERSION } from '../src/version.js';

describe('package metadata', () => {
  it('exposes a name and version', () => {
    expect(NAME).toBe('testbotpro');
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
