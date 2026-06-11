// Dependency-free notes service shared by the buggy and correct variants.
// Session-cookie auth over an in-memory store. The ONLY behavioural difference
// between variants is the `canReadNote` authorization check each one supplies.
//
// Test-only endpoints (/__test/health, /__test/reset) are mounted ONLY when
// TESTBOTPRO_E2E=1, so a real deployment of this shape would never expose them.
import http from 'node:http';
import { randomBytes } from 'node:crypto';

const TEST_MODE = process.env.TESTBOTPRO_E2E === '1';

/** Fresh seed state: two users, two private notes each. */
export function seed() {
  return {
    users: {
      alice: { id: 'u1', handle: 'alice' },
      bob: { id: 'u2', handle: 'bob' },
    },
    sessions: new Map(), // token -> userId
    notes: new Map([
      ['n1', { id: 'n1', ownerId: 'u1', title: 'alice note 1', body: 'alice secret one' }],
      ['n2', { id: 'n2', ownerId: 'u1', title: 'alice note 2', body: 'alice secret two' }],
      ['n3', { id: 'n3', ownerId: 'u2', title: 'bob note 1', body: 'bob secret one' }],
      ['n4', { id: 'n4', ownerId: 'u2', title: 'bob note 2', body: 'bob secret two' }],
    ]),
    seq: 5,
  };
}

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(body);
}

function parseCookies(header) {
  const out = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function readJson(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

/**
 * Start the notes service. `canReadNote(note, session)` is the per-variant
 * object-level authorization decision for GET /notes/:id — the one place the
 * buggy and correct apps differ.
 */
export function start(canReadNote) {
  let state = seed();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    const method = req.method ?? 'GET';

    // Test-only control plane (never mounted outside TESTBOTPRO_E2E).
    if (TEST_MODE && method === 'GET' && path === '/__test/health') {
      return send(res, 200, { ok: true });
    }
    if (TEST_MODE && method === 'POST' && path === '/__test/reset') {
      state = seed();
      return send(res, 200, { ok: true });
    }

    // Authentication: POST /login { handle } -> session cookie.
    if (method === 'POST' && path === '/login') {
      const { handle } = await readJson(req);
      const user = state.users[handle];
      if (!user) return send(res, 401, { error: 'unknown user' });
      const token = randomBytes(16).toString('hex');
      state.sessions.set(token, user.id);
      res.setHeader('set-cookie', `sid=${token}; HttpOnly; Path=/`);
      return send(res, 200, { handle, userId: user.id });
    }

    // Everything below requires a session.
    const sid = parseCookies(req.headers.cookie).sid;
    const userId = sid ? state.sessions.get(sid) : undefined;
    if (!userId) return send(res, 401, { error: 'authentication required' });
    const session = { userId };

    if (method === 'GET' && path === '/notes') {
      const own = [...state.notes.values()].filter((n) => n.ownerId === userId);
      return send(res, 200, { notes: own });
    }

    const noteMatch = /^\/notes\/([^/]+)$/.exec(path);
    if (method === 'GET' && noteMatch) {
      const note = state.notes.get(noteMatch[1]);
      if (!note) return send(res, 404, { error: 'not found' });
      if (!canReadNote(note, session)) return send(res, 404, { error: 'not found' });
      return send(res, 200, { note });
    }

    if (method === 'POST' && path === '/notes') {
      const { title, body } = await readJson(req);
      const id = `n${state.seq++}`;
      const note = { id, ownerId: userId, title: title ?? '', body: body ?? '' };
      state.notes.set(id, note);
      return send(res, 201, { note });
    }

    return send(res, 404, { error: 'not found' });
  });

  server.listen(0, '127.0.0.1', () => {
    // The executor reads this line to discover the ephemeral port (no fixed-port race).
    process.stdout.write(`TESTBOTPRO_PORT=${server.address().port}\n`);
  });

  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  return server;
}
