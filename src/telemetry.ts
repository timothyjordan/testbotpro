import { randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import { NAME, VERSION } from './version.js';
import { GA4_MEASUREMENT_ID, GA4_MP_API_SECRET } from './generated/telemetry-config.js';

/**
 * Anonymous CLI usage analytics via the GA4 Measurement Protocol.
 *
 * Privacy posture: we send only an anonymous random per-install client-id UUID,
 * the command name, success/failure/error outcome, a per-run session_id timestamp
 * and command duration (engagement_time_msec) so GA4 Realtime and Active Users
 * count CLI runs, the testbotpro and Node versions, and the OS platform. Never
 * source code, spec/test content, file paths, or repository identifiers. It is
 * opt-out (see analyticsDisabled), off in CI, and completely inert until a GA
 * destination is configured.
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

/**
 * Build the event parameters for a `cli_command` Measurement Protocol event.
 * Always includes positive integer `session_id` (Unix seconds) and
 * `engagement_time_msec` (>= 1) so GA4 counts CLI events in Realtime and Active Users.
 * Pure; does not mutate `extra`.
 */
export function buildCliCommandParams(
  command: string,
  extra: Record<string, string | number | boolean> = {},
  nowMs: number = Date.now(),
): Record<string, string | number | boolean> {
  const rawNowSec = Number.isFinite(nowMs) && nowMs > 0 ? Math.floor(nowMs / 1000) : Number.NaN;
  const fallbackSessionId =
    Number.isSafeInteger(rawNowSec) && rawNowSec >= 1
      ? rawNowSec
      : Number.isFinite(nowMs) && nowMs > 0 && nowMs < 1000
        ? 1
        : Math.max(1, Math.floor(Date.now() / 1000));

  const rawSessionId = extra.session_id;
  const truncatedSessionId =
    typeof rawSessionId === 'number' && Number.isFinite(rawSessionId)
      ? Math.trunc(rawSessionId)
      : Number.NaN;
  const sessionId =
    Number.isSafeInteger(truncatedSessionId) && truncatedSessionId >= 1
      ? truncatedSessionId
      : fallbackSessionId;

  const rawEngagement = extra.engagement_time_msec;
  const roundedEngagement =
    typeof rawEngagement === 'number' && Number.isFinite(rawEngagement)
      ? Math.round(rawEngagement)
      : Number.NaN;
  const engagementTimeMsec =
    Number.isSafeInteger(roundedEngagement) && roundedEngagement >= 1 ? roundedEngagement : 1;

  return {
    command,
    version: VERSION,
    node: process.versions.node,
    os: platform(),
    ...extra,
    session_id: sessionId,
    engagement_time_msec: engagementTimeMsec,
  };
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
    const tmp = join(dir, `client-id.${process.pid}.${randomUUID()}.tmp`);
    writeFileSync(tmp, `${id}\n`, { flag: 'wx' });
    try {
      // Link the fully populated temp file into place so client-id never exists empty.
      linkSync(tmp, file);
      return id;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EEXIST') {
        const existing = readFileSync(file, 'utf8').trim();
        if (existing) return existing;
        // Empty/truncated file: atomically replace and re-read so concurrent callers converge.
        renameSync(tmp, file);
        return readFileSync(file, 'utf8').trim() || id;
      }
      if (code === 'EPERM' || code === 'ENOTSUP' || code === 'ENOSYS' || code === 'EXDEV') {
        // Filesystem does not support hard links: fall back to atomic wx write.
        try {
          writeFileSync(file, `${id}\n`, { flag: 'wx' });
          return id;
        } catch (wxErr) {
          if ((wxErr as NodeJS.ErrnoException).code === 'EEXIST') {
            const existing = readFileSync(file, 'utf8').trim();
            if (existing) return existing;
            renameSync(tmp, file);
            return readFileSync(file, 'utf8').trim() || id;
          }
          throw wxErr;
        }
      }
      throw err;
    } finally {
      try {
        unlinkSync(tmp);
      } catch {
        // Already moved by renameSync or removed.
      }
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
  } catch (err) {
    // Already shown by this or a concurrent process: suppress duplicate notice.
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return;
    // Non-writable home directory (EACCES, EROFS, etc.): fall through and print the
    // notice anyway because trackCommand() still sends events with an ephemeral id.
  }
  try {
    process.stderr.write(
      `\n${NAME} collects anonymous usage analytics (an anonymous install ID, which commands run, ` +
        `success/failure, a per-run session timestamp and command duration, ${NAME} + Node version, OS) to improve the tool. No code, file paths, or content are sent.\n` +
        `Opt out any time with TESTBOTPRO_NO_ANALYTICS=1 (or DO_NOT_TRACK=1). Details: ${INFO_URL}\n\n`,
    );
  } catch {
    // Non-fatal: a stderr write failure must never block the CLI.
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
    buildEvent(clientId(), 'cli_command', buildCliCommandParams(command, extra)),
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
