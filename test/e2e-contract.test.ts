import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderContract, type E2ETargetSpec } from '../src/e2e/contract.js';
import {
  TARGET_HANDLE_SIGNATURE,
  TARGET_SPECIFIER,
  renderTargetHelper,
} from '../src/e2e/targetHelper.js';
import { parseSpecMarkdown } from '../src/spec/load.js';

const TARGET: E2ETargetSpec = {
  start: ['node', 'server.mjs'],
  appDir: '/abs/apps/notes/buggy',
  healthPath: '/__test/health',
  resetPath: '/__test/reset',
  users: [
    { handle: 'alice', owns: ['n1', 'n2'] },
    { handle: 'bob', owns: ['n3', 'n4'] },
  ],
  contract: {
    baseScheme: 'session-cookie',
    loginPath: '/login',
    routes: [
      { method: 'GET', path: '/notes/:id', auth: 'session', summary: 'read a note by id' },
      { method: 'POST', path: '/login', auth: 'public', summary: 'exchange a handle for a cookie' },
    ],
  },
};

describe('renderContract (the E2E façade)', () => {
  const text = renderContract(TARGET);

  it('describes the auth scheme, login path, and seeded users with what they own', () => {
    expect(text).toMatch(/session-cookie/);
    expect(text).toMatch(/POST \/login/);
    expect(text).toMatch(/alice \(owns: n1, n2\)/);
    expect(text).toMatch(/bob \(owns: n3, n4\)/);
  });

  it('lists the observable routes with method, auth, and intent', () => {
    expect(text).toMatch(/GET \/notes\/:id \[session\] — read a note by id/);
  });
});

describe('renderTargetHelper (judge-time @target binding)', () => {
  const helper = renderTargetHelper('http://127.0.0.1:54321', TARGET);

  it('binds the live base URL, login, and reset paths', () => {
    expect(helper).toMatch(/http:\/\/127\.0\.0\.1:54321/);
    expect(helper).toMatch(/LOGIN_PATH = "\/login"/);
    expect(helper).toMatch(/RESET_PATH = "\/__test\/reset"/);
  });

  it('exposes one authenticated client per seeded user with their owns ids', () => {
    expect(helper).toMatch(/"alice": makeUser\("alice", \["n1","n2"\]\)/);
    expect(helper).toMatch(/"bob": makeUser\("bob", \["n3","n4"\]\)/);
  });

  it('is a pure HTTP client — no app handler internals leak in', () => {
    // The helper drives the app black-box over fetch; it must not contain any
    // server-side authorization vocabulary.
    expect(helper).not.toMatch(/canReadNote/);
    expect(helper).not.toMatch(/ownerId/);
    expect(helper).not.toMatch(/sessions/);
  });

  it('the @target signature shown at generation time documents the seam', () => {
    expect(TARGET_SPECIFIER).toBe('@target');
    expect(TARGET_HANDLE_SIGNATURE).toMatch(/baseUrl/);
    expect(TARGET_HANDLE_SIGNATURE).toMatch(/client\(\)/);
    expect(TARGET_HANDLE_SIGNATURE).toMatch(/reset\(\)/);
  });
});

describe('notes-api spec encodes the BOLA rule as a high-authority negative claim', () => {
  const specPath = fileURLToPath(
    new URL('../benchmark/corpus/e2e-mini/notes-bola/spec.md', import.meta.url),
  );
  const bundle = parseSpecMarkdown(readFileSync(specPath, 'utf8'));

  it('the cross-user read prohibition is acceptance-authority and negative', () => {
    const claim = bundle.claims.find((c) => /cannot read another user/i.test(c.text));
    expect(claim).toBeDefined();
    expect(claim!.source).toBe('acceptance');
    expect(claim!.authority).toBe(1);
    expect(claim!.kind).toBe('negative');
  });
});
