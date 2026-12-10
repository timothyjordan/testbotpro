/**
 * Resolve a relative route path against an E2E base URL while enforcing that
 * the resolved URL stays on the exact same origin. Rejects absolute URLs,
 * protocol-relative URLs (`//evil.example`), backslash authority tricks
 * (`/\evil.example`), and paths that do not start with `/`.
 */
export function resolveSameOriginUrl(baseUrl: string, path: string): string {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
    throw new Error(`E2E path must start with a single '/': ${JSON.stringify(path)}`);
  }
  const base = new URL(baseUrl);
  const resolved = new URL(path, base);
  if (resolved.origin !== base.origin) {
    throw new Error(
      `E2E path ${JSON.stringify(path)} resolved to cross-origin URL ${resolved.origin} (expected ${base.origin})`,
    );
  }
  return resolved.href;
}

export type ResetStateResult = { ok: true } | { ok: false; error: string };

/**
 * Re-seed app state before a reproduction run with a bounded timeout. Returns a
 * structured failure on non-2xx responses or network/timeout errors so callers
 * can surface it as an environment non-result instead of silently continuing.
 */
export async function resetState(
  resetUrl: string,
  timeoutMs = 5_000,
): Promise<ResetStateResult> {
  try {
    const res = await fetch(resetUrl, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return { ok: false, error: `reset endpoint returned HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `reset endpoint failed: ${String(err)}` };
  }
}
