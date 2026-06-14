import type { ExtractedSignature } from './extract.js';

/** Which spec.md section a proposed claim belongs under. */
export type ProposedSection = 'notes' | 'properties';

/** A single claim proposed by a template, before it is rendered to markdown. */
export interface ProposedClaim {
  text: string;
  kind: 'positive' | 'negative';
  section: ProposedSection;
  /** Which template produced it (provenance for tests). */
  template: string;
}

/**
 * A template inspects one signature (and its sibling exports, for pair
 * detection) and proposes zero or more claims. Everything here is derived from
 * the public contract only (types + JSDoc), never the implementation body.
 */
export interface InvariantTemplate {
  name: string;
  match(sig: ExtractedSignature, siblings: ExtractedSignature[]): ProposedClaim[];
}

const IDEMPOTENT_NAMES = new Set([
  'normalize',
  'normalise',
  'sort',
  'dedupe',
  'dedup',
  'uniq',
  'unique',
  'round',
  'trim',
  'canonical',
  'canonicalize',
  'clamp',
  'abs',
  'sanitize',
]);
const SHRINK_NAMES = new Set(['filter', 'uniq', 'unique', 'compact', 'take', 'drop', 'reject', 'dedupe', 'dedup']);
const PERMUTATION_NAMES = new Set(['sort', 'tosorted', 'reverse', 'toreversed']);
const SORT_NAMES = new Set(['sort', 'tosorted']);
const INVOLUTION_NAMES = new Set(['reverse', 'negate', 'invert', 'flip', 'not', 'reflect']);
const MAX_NAMES = new Set(['max', 'maximum']);
const MIN_NAMES = new Set(['min', 'minimum']);

/** A name that denotes a comparator (compare / cmp / compareVersions / versionCompare ...). */
function isComparatorName(name: string): boolean {
  return /compare|cmp/.test(name);
}

/** A comparator return type: `number` or a sign-union literal like `-1 | 0 | 1`. */
function isComparatorReturn(type: string | undefined): boolean {
  if (!type) return false;
  const s = type.replace(/\s+/g, '');
  if (s === 'number') return true;
  const members = s.split('|');
  return members.length >= 2 && members.every((m) => m === '-1' || m === '0' || m === '1');
}

/** Inverse pairs for round-trip detection: forward -> inverse. */
const ROUND_TRIP_PAIRS: Array<[string, string]> = [
  ['encode', 'decode'],
  ['format', 'parse'],
  ['stringify', 'parse'],
  ['serialize', 'deserialize'],
  ['marshal', 'unmarshal'],
];

const VALUE_TYPE = /^(number|string|boolean|bigint|symbol|null|undefined|void|never|unknown|any)$/;

/** A type whose runtime value can be mutated in place (arrays, objects, maps, custom types). */
function isReferenceType(type: string): boolean {
  const t = type.replace(/\s+/g, ' ').trim();
  if (VALUE_TYPE.test(t)) return false;
  if (/^['"`].*['"`]$/.test(t)) return false; // string-literal type
  if (/^-?\d/.test(t)) return false; // numeric-literal type
  if (/^(true|false)$/.test(t)) return false; // boolean-literal type
  if (t.includes('|')) return t.split('|').some((p) => isReferenceType(p.trim()));
  return true;
}

/** The element type of an array type, or undefined when it is not an array. */
function arrayElement(type: string): string | undefined {
  const t = type.replace(/\s+/g, ' ').trim();
  let m = /^readonly\s+(.+)\[\]$/.exec(t);
  if (m) return m[1]!.trim();
  m = /^(.+)\[\]$/.exec(t);
  if (m && !m[1]!.includes('=>')) return m[1]!.trim();
  m = /^(?:Readonly)?Array<(.+)>$/.exec(t);
  if (m) return m[1]!.trim();
  return undefined;
}

function isVoidish(type: string | undefined): boolean {
  return type === undefined || /^(void|undefined|never)$/.test(type.trim());
}

function lower(name: string): string {
  return name.toLowerCase();
}

export const INVARIANT_TEMPLATES: InvariantTemplate[] = [
  {
    name: 'return-postcondition',
    match: (sig) =>
      sig.returnType && !isVoidish(sig.returnType)
        ? [
            {
              text: `the result is a \`${sig.returnType}\``,
              kind: 'positive',
              section: 'notes',
              template: 'return-postcondition',
            },
          ]
        : [],
  },
  {
    name: 'totality',
    match: (sig) =>
      sig.jsdoc.throws.length === 0 && !sig.hasOverloads
        ? [
            {
              text: 'must not throw for ordinary, valid inputs of the declared types',
              kind: 'negative',
              section: 'notes',
              template: 'totality',
            },
          ]
        : [],
  },
  {
    name: 'arg-immutability',
    match: (sig) =>
      !sig.hasOverloads && sig.params.some((p) => isReferenceType(p.type))
        ? [
            {
              text: 'must not mutate its arguments',
              kind: 'negative',
              section: 'notes',
              template: 'arg-immutability',
            },
          ]
        : [],
  },
  {
    name: 'idempotence',
    match: (sig) => {
      const single = sig.params.length === 1 ? sig.params[0]! : undefined;
      if (single && single.type === sig.returnType && IDEMPOTENT_NAMES.has(lower(sig.name))) {
        return [
          {
            text: 'applying it twice is the same as applying it once (f(f(x)) equals f(x))',
            kind: 'positive',
            section: 'properties',
            template: 'idempotence',
          },
        ];
      }
      return [];
    },
  },
  {
    name: 'round-trip',
    match: (sig, siblings) => {
      const name = lower(sig.name);
      for (const [fwd, inv] of ROUND_TRIP_PAIRS) {
        if (name !== fwd) continue;
        const inverse = siblings.find((s) => lower(s.name) === inv);
        const forwardInput = sig.params[0]?.type;
        if (inverse && forwardInput && inverse.returnType === forwardInput) {
          return [
            {
              text: `${inverse.name}(${sig.name}(x)) equals x (round-trips)`,
              kind: 'positive',
              section: 'properties',
              template: 'round-trip',
            },
          ];
        }
      }
      return [];
    },
  },
  {
    name: 'array-shrink',
    match: (sig) => {
      const single = sig.params.length === 1 ? sig.params[0]! : undefined;
      if (
        single &&
        arrayElement(single.type) !== undefined &&
        arrayElement(sig.returnType ?? '') !== undefined &&
        SHRINK_NAMES.has(lower(sig.name))
      ) {
        return [
          {
            text: 'the result is no longer than the input (length <= input length)',
            kind: 'positive',
            section: 'properties',
            template: 'array-shrink',
          },
          {
            text: 'every element of the result also appears in the input',
            kind: 'positive',
            section: 'properties',
            template: 'array-shrink',
          },
        ];
      }
      return [];
    },
  },
  {
    name: 'array-permutation',
    match: (sig) => {
      const single = sig.params.length === 1 ? sig.params[0]! : undefined;
      if (
        single &&
        arrayElement(single.type) !== undefined &&
        arrayElement(sig.returnType ?? '') !== undefined &&
        PERMUTATION_NAMES.has(lower(sig.name))
      ) {
        return [
          {
            text: 'the result is a permutation of the input (same elements, same count)',
            kind: 'positive',
            section: 'properties',
            template: 'array-permutation',
          },
        ];
      }
      return [];
    },
  },
  {
    name: 'comparator-laws',
    match: (sig) => {
      const [a, b] = sig.params;
      if (
        sig.params.length === 2 &&
        a &&
        b &&
        a.type === b.type &&
        isComparatorReturn(sig.returnType) &&
        isComparatorName(lower(sig.name))
      ) {
        return [
          {
            text: `${sig.name}(a, b) and ${sig.name}(b, a) have opposite signs (antisymmetry)`,
            kind: 'positive',
            section: 'properties',
            template: 'comparator-laws',
          },
          {
            text: `${sig.name}(a, a) is 0`,
            kind: 'positive',
            section: 'properties',
            template: 'comparator-laws',
          },
        ];
      }
      return [];
    },
  },
  {
    name: 'involution',
    match: (sig) => {
      const single = sig.params.length === 1 ? sig.params[0]! : undefined;
      if (single && single.type === sig.returnType && INVOLUTION_NAMES.has(lower(sig.name))) {
        return [
          {
            text: 'applying it twice returns the original (f(f(x)) equals x)',
            kind: 'positive',
            section: 'properties',
            template: 'involution',
          },
        ];
      }
      return [];
    },
  },
  {
    name: 'sort-orderedness',
    match: (sig) => {
      const single = sig.params.length === 1 ? sig.params[0]! : undefined;
      if (
        single &&
        arrayElement(single.type) !== undefined &&
        arrayElement(sig.returnType ?? '') !== undefined &&
        SORT_NAMES.has(lower(sig.name))
      ) {
        return [
          {
            text: 'the result is in non-decreasing order (each element is <= the next)',
            kind: 'positive',
            section: 'properties',
            template: 'sort-orderedness',
          },
        ];
      }
      return [];
    },
  },
  {
    name: 'reducer-extremum',
    match: (sig) => {
      const single = sig.params.length === 1 ? sig.params[0]! : undefined;
      const el = single ? arrayElement(single.type) : undefined;
      if (single && el === 'number' && sig.returnType === 'number') {
        const n = lower(sig.name);
        if (MAX_NAMES.has(n)) {
          return [
            {
              text: 'for a non-empty input, the result equals one of its elements and is >= all of them',
              kind: 'positive',
              section: 'properties',
              template: 'reducer-extremum',
            },
          ];
        }
        if (MIN_NAMES.has(n)) {
          return [
            {
              text: 'for a non-empty input, the result equals one of its elements and is <= all of them',
              kind: 'positive',
              section: 'properties',
              template: 'reducer-extremum',
            },
          ];
        }
      }
      return [];
    },
  },
];

/** Run every template against a signature within its file context; de-dup by text. */
export function proposeClaims(
  sig: ExtractedSignature,
  siblings: ExtractedSignature[],
): ProposedClaim[] {
  const out: ProposedClaim[] = [];
  const seen = new Set<string>();
  for (const template of INVARIANT_TEMPLATES) {
    for (const claim of template.match(sig, siblings)) {
      if (!seen.has(claim.text)) {
        seen.add(claim.text);
        out.push(claim);
      }
    }
  }
  return out;
}
