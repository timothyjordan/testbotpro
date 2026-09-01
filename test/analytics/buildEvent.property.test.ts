import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildEvent } from '../../src/telemetry.js';

const paramValue = fc.oneof(fc.string(), fc.double({ noNaN: true }), fc.boolean());
const paramsArb = fc.dictionary(fc.string(), paramValue);

describe('buildEvent (property)', () => {
  it('always produces the GA4 shape mirroring the inputs', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), paramsArb, (clientId, name, params) => {
        const result = buildEvent(clientId, name, params);

        expect(result.client_id).toBe(clientId);
        expect(Array.isArray(result.events)).toBe(true);
        expect(result.events).toHaveLength(1);
        expect(result.events[0]!.name).toBe(name);
        expect(result.events[0]!.params).toEqual(params);
      }),
    );
  });

  it('never mutates the input params object', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), paramsArb, (clientId, name, params) => {
        const before = structuredClone(params);

        buildEvent(clientId, name, params);

        expect(params).toEqual(before);
      }),
    );
  });
});
