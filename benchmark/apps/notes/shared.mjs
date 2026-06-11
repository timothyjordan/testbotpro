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

function sendHtml(res, code, html) {
  res.writeHead(code, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><meta charset="utf-8"><title>Notes</title>${html}`);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function loginPage() {
  return (
    `<h1>Sign in</h1>` +
    `<form method="POST" action="/login">` +
    `<label>Handle <input name="handle" aria-label="handle"></label>` +
    `<button type="submit">Sign in</button>` +
    `</form>`
  );
}

function notesPage(handle, notes) {
  const items = notes
    .map((n) => `<li data-testid="note">${escapeHtml(n.title)}</li>`)
    .join('');
  return (
    `<h1>Your notes</h1>` +
    `<p data-testid="who">Signed in as ${escapeHtml(handle)}</p>` +
    `<ul data-testid="notes">${items}</ul>`
  );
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

function readRaw(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => resolve(raw));
  });
}

async function readJson(req) {
  const raw = await readRaw(req);
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

async function readForm(req) {
  const raw = await readRaw(req);
  return Object.fromEntries(new URLSearchParams(raw));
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

    const currentUserId = state.sessions.get(parseCookies(req.headers.cookie).sid ?? '');

    // Authentication: POST /login. JSON body -> JSON response (API); HTML form
    // body -> set cookie and redirect to the app (browser UI).
    if (method === 'POST' && path === '/login') {
      const isForm = (req.headers['content-type'] ?? '').includes('form-urlencoded');
      const data = isForm ? await readForm(req) : await readJson(req);
      const user = state.users[data.handle];
      if (!user) {
        return isForm
          ? sendHtml(res, 401, `<p data-testid="error">Unknown user</p>${loginPage()}`)
          : send(res, 401, { error: 'unknown user' });
      }
      const token = randomBytes(16).toString('hex');
      state.sessions.set(token, user.id);
      res.setHeader('set-cookie', `sid=${token}; HttpOnly; Path=/`);
      if (isForm) {
        res.writeHead(303, { location: '/' });
        return res.end();
      }
      return send(res, 200, { handle: data.handle, userId: user.id });
    }

    // The app UI: login page when signed out, notes list when signed in.
    if (method === 'GET' && path === '/') {
      if (!currentUserId) return sendHtml(res, 200, loginPage());
      const user = Object.values(state.users).find((u) => u.id === currentUserId);
      const own = [...state.notes.values()].filter((n) => n.ownerId === currentUserId);
      return sendHtml(res, 200, notesPage(user?.handle ?? '', own));
    }

    // Everything below requires a session.
    if (!currentUserId) return send(res, 401, { error: 'authentication required' });
    const userId = currentUserId;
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
