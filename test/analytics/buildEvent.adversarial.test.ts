import { describe, it, expect } from 'vitest';
import { buildEvent } from '../../src/telemetry.js';

describe('buildEvent (adversarial)', () => {
  it('returns the expected shape with client_id, one event, name and params', () => {
    const clientId = 'client-123';
    const name = 'run_command';
    const params = { foo: 'bar' };

    const result = buildEvent(clientId, name, params);

    expect(result).toEqual({
      client_id: clientId,
      events: [{ name, params }],
    });
    expect(result.client_id).toBe(clientId);
    expect(Array.isArray(result.events)).toBe(true);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.name).toBe(name);
    expect(result.events[0]!.params).toEqual(params);
  });

  it('handles empty params', () => {
    const clientId = 'abc';
    const name = 'noop';
    const params = {};

    const result = buildEvent(clientId, name, params);

    expect(result.client_id).toBe(clientId);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.name).toBe(name);
    expect(result.events[0]!.params).toEqual({});
  });

  it('preserves string, number, and boolean param values', () => {
    const clientId = 'install-uuid';
    const name = 'test';
    const params = { s: 'text', n: 42, b: true, zero: 0, falsy: false, empty: '' };

    const result = buildEvent(clientId, name, params);

    expect(result.client_id).toBe(clientId);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.name).toBe(name);
    expect(result.events[0]!.params).toEqual({
      s: 'text',
      n: 42,
      b: true,
      zero: 0,
      falsy: false,
      empty: '',
    });
  });

  it('preserves an empty string client_id and event name exactly', () => {
    const result = buildEvent('', '', {});

    expect(result.client_id).toBe('');
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.name).toBe('');
    expect(result.events[0]!.params).toEqual({});
  });

  it('does not mutate the provided params object', () => {
    const clientId = 'c';
    const name = 'evt';
    const params = { a: 1, b: 'two', c: false };
    const snapshot = { a: 1, b: 'two', c: false };

    buildEvent(clientId, name, params);

    expect(params).toEqual(snapshot);
  });

  it('does not throw for any valid inputs', () => {
    expect(() => buildEvent('id', 'name', { x: 1 })).not.toThrow();
  });
});
