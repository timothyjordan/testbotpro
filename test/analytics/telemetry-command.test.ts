import { describe, expect, it } from 'vitest';
import { buildCliCommandParams, buildEvent } from '../../src/telemetry.js';
import { VERSION } from '../../src/version.js';

describe('buildCliCommandParams', () => {
  it('populates command metadata with safe integer session_id and default engagement_time_msec', () => {
    const nowMs = 1_765_400_000_987;
    const params = buildCliCommandParams('plan', { outcome: 'success' }, nowMs);

    expect(params).toEqual({
      command: 'plan',
      outcome: 'success',
      version: VERSION,
      node: process.versions.node,
      os: process.platform,
      session_id: 1_765_400_000,
      engagement_time_msec: 1,
    });
    expect(Number.isSafeInteger(params.session_id)).toBe(true);
    expect(Number.isSafeInteger(params.engagement_time_msec)).toBe(true);
  });

  it('rounds positive engagement_time_msec and clamps invalid or unsafe values to 1', () => {
    const nowMs = 1_765_400_000_000;

    expect(
      buildCliCommandParams('run', { engagement_time_msec: 42.6 }, nowMs).engagement_time_msec,
    ).toBe(43);
    expect(
      buildCliCommandParams('run', { engagement_time_msec: 0 }, nowMs).engagement_time_msec,
    ).toBe(1);
    expect(
      buildCliCommandParams('run', { engagement_time_msec: -150 }, nowMs).engagement_time_msec,
    ).toBe(1);
    expect(
      buildCliCommandParams('run', { engagement_time_msec: Number.NaN }, nowMs)
        .engagement_time_msec,
    ).toBe(1);
    expect(
      buildCliCommandParams('run', { engagement_time_msec: Number.POSITIVE_INFINITY }, nowMs)
        .engagement_time_msec,
    ).toBe(1);
    expect(
      buildCliCommandParams('run', { engagement_time_msec: 1e25 }, nowMs).engagement_time_msec,
    ).toBe(1);
    expect(
      buildCliCommandParams('run', { engagement_time_msec: '250' }, nowMs).engagement_time_msec,
    ).toBe(1);
    expect(
      buildCliCommandParams('run', { engagement_time_msec: true }, nowMs).engagement_time_msec,
    ).toBe(1);
  });

  it('preserves valid safe integer session_id and falls back to nowMs for invalid or unsafe values', () => {
    const nowMs = 1_765_400_123_456;

    expect(buildCliCommandParams('score', { session_id: 1_700_000_000.9 }, nowMs).session_id).toBe(
      1_700_000_000,
    );
    expect(buildCliCommandParams('score', { session_id: 0.9 }, nowMs).session_id).toBe(
      1_765_400_123,
    );
    expect(buildCliCommandParams('score', { session_id: 0 }, nowMs).session_id).toBe(1_765_400_123);
    expect(buildCliCommandParams('score', { session_id: -5 }, nowMs).session_id).toBe(
      1_765_400_123,
    );
    expect(buildCliCommandParams('score', { session_id: Number.NaN }, nowMs).session_id).toBe(
      1_765_400_123,
    );
    expect(
      buildCliCommandParams('score', { session_id: Number.POSITIVE_INFINITY }, nowMs).session_id,
    ).toBe(1_765_400_123);
    expect(buildCliCommandParams('score', { session_id: 1e25 }, nowMs).session_id).toBe(
      1_765_400_123,
    );
    expect(buildCliCommandParams('score', { session_id: 'not-a-number' }, nowMs).session_id).toBe(
      1_765_400_123,
    );
    expect(buildCliCommandParams('score', { session_id: false }, nowMs).session_id).toBe(
      1_765_400_123,
    );
  });

  it('handles sub-second and invalid nowMs values without producing non-safe integers', () => {
    expect(buildCliCommandParams('plan', {}, 500).session_id).toBe(1);

    for (const badNowMs of [0, -100, Number.NaN, Number.POSITIVE_INFINITY, 1e25]) {
      const sid = buildCliCommandParams('plan', {}, badNowMs).session_id;
      expect(typeof sid).toBe('number');
      expect(Number.isSafeInteger(sid)).toBe(true);
      expect(sid as number).toBeGreaterThanOrEqual(1);
    }
  });

  it('does not mutate the extra params object and produces a valid GA4 Measurement Protocol event body', () => {
    const extra: Record<string, string | number | boolean> = {
      outcome: 'failure',
      engagement_time_msec: 125.4,
    };
    const snapshot = { ...extra };

    const params = buildCliCommandParams('verify', extra, 1_765_400_500_000);
    const payload = buildEvent('00000000-0000-4000-8000-000000000000', 'cli_command', params);

    expect(extra).toEqual(snapshot);
    expect(payload.client_id).toBe('00000000-0000-4000-8000-000000000000');
    expect(payload.events).toHaveLength(1);
    expect(payload.events[0]!.name).toBe('cli_command');
    expect(payload.events[0]!.params.session_id).toBe(1_765_400_500);
    expect(payload.events[0]!.params.engagement_time_msec).toBe(125);
  });
});
