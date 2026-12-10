import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import { NAME, VERSION } from './version.js';
import { GA4_MEASUREMENT_ID, GA4_MP_API_SECRET } from './generated/telemetry-config.js';

/**
 * Anonymous CLI usage analytics via the GA4 Measurement Protocol.
 *
 * Privacy posture: we send only an anonymous random per-install client-id UUID,
 * the command name, success/failure/error outcome, the testbotpro and Node versions,
 * and the OS platform. Never source code, spec/test content, file paths, or
 * repository identifiers. It is opt-out (see analyticsDisabled), off in CI, and
 * completely inert until a GA destination is configured.
 */

// GA4 destination, baked in at build time by scripts/inject-telemetry-config.mjs from the
// GA4_MEASUREMENT_ID / GA4_MP_API_SECRET environment (GitHub Actions secrets on publish, or a
// local .env.local). Both are null on an OSS clone-and-build, so everything below is a no-op.
const MEASUREMENT_ID = GA4_MEASUREMENT_ID ?? '';
const API_SECRET = GA4_MP_API_SECRET ?? '';

const INFO_URL = 'https://github.com/timothyjordan/testbotpro#analytics';
const SEND_TIMEOUT_MS = 1500;

/** A value is "on" unless it is absent, empty, "0", "false", or "off". */
export function isTruthyFlag(value: string | undefined): boolean {
  if (value === undefined) return false;
  const v = value.trim().toLowerCase();
  return v !== '' && v !== '0' && v !== 'false' && v !== 'off' && v !== 'no';
}

/**
 * Whether analytics is switched off. Honors TESTBOTPRO_NO_ANALYTICS and the community
 * DO_NOT_TRACK standard, and is always off in CI (we never phone home from automation).
 */
export function analyticsDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    isTruthyFlag(env.TESTBOTPRO_NO_ANALYTICS) ||
    isTruthyFlag(env.DO_NOT_TRACK) ||
    isTruthyFlag(env.CI)
  );
}

/** Whether a GA destination is configured. When false, nothing is sent. */
export function isConfigured(): boolean {
  return MEASUREMENT_ID !== '' && API_SECRET !== '';
}

/** Build the GA4 Measurement Protocol request body for one event. Pure. */
export function buildEvent(
  clientId: string,
  name: string,
  params: Record<string, string | number | boolean>,
): { client_id: string; events: Array<{ name: string; params: Record<string, string | number | boolean> }> } {
  return { client_id: clientId, events: [{ name, params }] };
}

function configDir(): string {
  const xdg = process.env.XDG_CONFIG_HOME;
  const base = xdg && xdg.trim() !== '' ? xdg : join(homedir(), '.config');
  return join(base, 'testbotpro');
}

/** A stable, anonymous per-install id (random UUID), created once and cached on disk. */
export function clientId(): string {
  const dir = configDir();
  const file = join(dir, 'client-id');
  try {
    try {
      const cached = readFileSync(file, 'utf8').trim();
      if (cached) return cached;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    const id = randomUUID();
    mkdirSync(dir, { recursive: true });
    try {
      writeFileSync(file, `${id}\n`, { flag: 'wx' });
      return id;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
        const existing = readFileSync(file, 'utf8').trim();
        if (existing) return existing;
        // Empty/truncated file left behind by an interrupted write: atomically replace it.
        const tmp = join(dir, `client-id.${process.pid}.${randomUUID()}.tmp`);
        writeFileSync(tmp, `${id}\n`, { flag: 'wx' });
        renameSync(tmp, file);
        return id;
      }
      throw err;
    }
  } catch {
    // Home not writable (sandbox, read-only fs): use an ephemeral id for this run only.
    return randomUUID();
  }
}

/** Print the one-time analytics notice (once per install) when analytics is active. */
export function maybeFirstRunNotice(): void {
  if (analyticsDisabled() || !isConfigured()) return;
  const dir = configDir();
  const marker = join(dir, 'analytics-notice-shown');
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(marker, 'shown\n', { flag: 'wx' });
    process.stderr.write(
      `\n${NAME} collects anonymous usage analytics (which commands run, success/failure, ` +
        `${NAME} + Node version, OS) to improve the tool. No code, file paths, or content are sent.\n` +
        `Opt out any time with TESTBOTPRO_NO_ANALYTICS=1 (or DO_NOT_TRACK=1). Details: ${INFO_URL}\n\n`,
    );
  } catch {
    // Non-fatal: EEXIST (already shown by this or a concurrent process) or a
    // non-writable home directory must never print duplicates or block the CLI.
  }
}

/**
 * Report a CLI command to GA4. Fire-and-forget with a short timeout; any failure
 * (offline, blocked, timeout) is swallowed so analytics can never slow or break a run.
 * A no-op when opted out or unconfigured.
 */
export async function trackCommand(
  command: string,
  extra: Record<string, string | number | boolean> = {},
): Promise<void> {
  if (analyticsDisabled() || !isConfigured()) return;
  const body = JSON.stringify(
    buildEvent(clientId(), 'cli_command', {
      command,
      version: VERSION,
      node: process.versions.node,
      os: platform(),
      ...extra,
    }),
  );
  const url =
    `https://www.google-analytics.com/mp/collect` +
    `?measurement_id=${encodeURIComponent(MEASUREMENT_ID)}&api_secret=${encodeURIComponent(API_SECRET)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    await fetch(url, { method: 'POST', body, signal: controller.signal });
  } catch {
    // fire-and-forget
  } finally {
    clearTimeout(timer);
  }
}
