/**
 * E2E target description and HTTP contract. This is the E2E analog of the unit
 * façade: the OBSERVABLE surface of a running app (routes, auth scheme, seeded
 * user handles) authored as data. The adversary sees this contract at
 * generation time; it never sees handler source or DB internals. The black-box
 * barrier holds exactly as it does for unit façades.
 */

/** A seeded user the adversary may log in AS, and what it owns by contract. */
export interface TestUser {
  /** Stable handle the test references, e.g. 'alice'. */
  handle: string;
  /**
   * Resource ids this user owns, so the adversary can attempt cross-user
   * access. Ids only — never the resource data itself.
   */
  owns?: string[];
}

/** One observable route. Handler SOURCE is never included, only the contract. */
export interface HttpRoute {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  /** Path template, e.g. '/notes/:id'. */
  path: string;
  auth: 'session' | 'public';
  /** Spec-derived intent of the route. */
  summary: string;
}

/** The observable HTTP surface of the app. */
export interface HttpContract {
  baseScheme: 'session-cookie';
  /** Path that exchanges credentials for a session cookie. */
  loginPath: string;
  routes: HttpRoute[];
}

/** How a running app is described to `plan` and booted by `judge`. */
export interface E2ETargetSpec {
  /**
   * Start command in argv form (no shell). Boots an http server that prints
   * `TESTBOTPRO_PORT=<n>` on listen. Run with cwd = appDir.
   */
  start: string[];
  /** Absolute path; the boot cwd. */
  appDir: string;
  /** Route polled until 200 before tests run. */
  healthPath: string;
  /** POST route that re-seeds state between reproduction runs. */
  resetPath: string;
  /** Optional explicit environment variables passed to the target app process. */
  env?: Record<string, string>;
  users: TestUser[];
  contract: HttpContract;
}

/**
 * Render the contract as the text block the adversary sees at generation time
 * (the E2E façade). Routes, auth scheme, and which user owns what — never the
 * data, never the source.
 */
export function renderContract(target: E2ETargetSpec): string {
  const c = target.contract;
  const lines: string[] = [];
  lines.push(`Auth: ${c.baseScheme}. Log in at POST ${c.loginPath} with { handle }.`);
  lines.push('');
  lines.push('Seeded users (log in as these via the @target helper):');
  for (const u of target.users) {
    lines.push(`- ${u.handle}${u.owns?.length ? ` (owns: ${u.owns.join(', ')})` : ''}`);
  }
  lines.push('');
  lines.push('Routes:');
  for (const r of c.routes) {
    lines.push(`- ${r.method} ${r.path} [${r.auth}] — ${r.summary}`);
  }
  return lines.join('\n');
}
