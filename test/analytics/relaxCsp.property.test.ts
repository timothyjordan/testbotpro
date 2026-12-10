import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { relaxCsp } from '../../scripts/site/analyticsInject.mjs';

const REQUIRED_DIRECTIVES = {
  'script-src': ["'self'", 'https://www.googletagmanager.com'],
  'connect-src': [
    "'self'",
    'https://*.google-analytics.com',
    'https://*.analytics.google.com',
    'https://analytics.google.com',
    'https://*.googletagmanager.com',
  ],
  'img-src': [
    "'self'",
    'https://*.google-analytics.com',
    'https://*.googletagmanager.com',
  ],
} as const;

type TargetDirective = keyof typeof REQUIRED_DIRECTIVES;

const TARGET_DIRECTIVES: readonly TargetDirective[] = [
  'script-src',
  'connect-src',
  'img-src',
];

const OTHER_DIRECTIVE_NAMES = [
  'default-src',
  'style-src',
  'font-src',
  'object-src',
  'frame-ancestors',
  'base-uri',
  'form-action',
  'frame-src',
  'media-src',
  'manifest-src',
  'script-src-elem',
  'script-src-attr',
  'upgrade-insecure-requests',
] as const;

const SAFE_SOURCES = [
  "'self'",
  'https://example.com',
  'https://cdn.example.org',
  'https://api.example.net',
  'https://*.example.com',
  'data:',
  "'strict-dynamic'",
  "'nonce-r4nd0m'",
  "'sha256-abcdef0123456789='",
  'https://www.googletagmanager.com',
  'https://*.google-analytics.com',
  'https://*.analytics.google.com',
  'https://analytics.google.com',
  'https://*.googletagmanager.com',
] as const;

const SUPERSTRING_SOURCES = [
  'https://www.googletagmanager.com/gtag/js',
  'https://www.googletagmanager.com.example.test',
  'https://analytics.google.com.example.test',
  'https://analytics.google.com/g/collect',
  'https://*.google-analytics.com.example.test',
  'https://*.analytics.google.com.example.test',
  'https://*.googletagmanager.com.example.test',
] as const;

interface ParsedDirective {
  name: string;
  sources: string[];
}

function parseCsp(csp: string): ParsedDirective[] {
  return csp
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map((part) => {
      const tokens = part.split(/\s+/).filter(Boolean);
      const [rawName = '', ...sources] = tokens;
      return {
        name: rawName.toLowerCase(),
        sources,
      };
    });
}

function parseCspMap(csp: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const { name, sources } of parseCsp(csp)) {
    if (!map.has(name)) {
      map.set(name, sources);
    }
  }
  return map;
}

function formatCsp(
  directives: readonly ParsedDirective[],
  tokenSep: string,
  dirSep: string,
  leadingWs: string,
  trailingSemi: boolean,
  trailingWs: string,
): string {
  const body = directives
    .map(({ name, sources }) =>
      sources.length > 0 ? [name, ...sources].join(tokenSep) : name,
    )
    .join(dirSep);
  return `${leadingWs}${body}${trailingSemi && body.length > 0 ? ';' : ''}${trailingWs}`;
}

const tokenSepArb = fc.constantFrom(' ', '  ', '\t');
const dirSepArb = fc.constantFrom('; ', ';', ' ; ', ';  ');
const edgeWsArb = fc.constantFrom('', ' ', '  ');

const directiveEntryArb = (
  name: string,
  sourcePool: readonly string[] = SAFE_SOURCES,
): fc.Arbitrary<ParsedDirective> => {
  if (name === 'upgrade-insecure-requests') {
    return fc.constant({ name, sources: [] });
  }
  return fc
    .uniqueArray(fc.constantFrom(...sourcePool), { minLength: 0, maxLength: 5 })
    .map((sources) => ({ name, sources }));
};

const ALL_SAFE_DIRECTIVE_NAMES: readonly string[] = [
  ...TARGET_DIRECTIVES,
  ...OTHER_DIRECTIVE_NAMES,
];

const anySafeDirectiveArb: fc.Arbitrary<ParsedDirective> = fc
  .constantFrom(...ALL_SAFE_DIRECTIVE_NAMES)
  .chain((name) => directiveEntryArb(name));

const otherDirectiveArb: fc.Arbitrary<ParsedDirective> = fc
  .constantFrom(...OTHER_DIRECTIVE_NAMES)
  .chain((name) => directiveEntryArb(name));

const targetDirectiveArb: fc.Arbitrary<ParsedDirective> = fc
  .constantFrom(...TARGET_DIRECTIVES)
  .chain((name) => directiveEntryArb(name));

const validStructuredCspArb = fc
  .record({
    directives: fc.uniqueArray(anySafeDirectiveArb, {
      minLength: 0,
      maxLength: 8,
      selector: (d) => d.name,
    }),
    tokenSep: tokenSepArb,
    dirSep: dirSepArb,
    leadingWs: edgeWsArb,
    trailingSemi: fc.boolean(),
    trailingWs: edgeWsArb,
  })
  .map(
    ({
      directives,
      tokenSep,
      dirSep,
      leadingWs,
      trailingSemi,
      trailingWs,
    }) => ({
      directives,
      csp: formatCsp(
        directives,
        tokenSep,
        dirSep,
        leadingWs,
        trailingSemi,
        trailingWs,
      ),
    }),
  );

const validCspStringArb = validStructuredCspArb.map(({ csp }) => csp);

const randomCaseArb = (word: string): fc.Arbitrary<string> =>
  fc
    .array(fc.boolean(), { minLength: word.length, maxLength: word.length })
    .map((flags) =>
      word
        .split('')
        .map((ch, idx) => (flags[idx] ? ch.toUpperCase() : ch.toLowerCase()))
        .join(''),
    );

describe('relaxCsp property tests', () => {
  it('always returns a string and never throws for arbitrary inputs', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string(),
          validCspStringArb,
          fc.constant(''),
          fc.constant('   '),
          fc.constant(';;;'),
          fc.constant(' ; ; '),
        ),
        (input) => {
          let result: string | undefined;
          expect(() => {
            result = relaxCsp(input);
          }).not.toThrow();
          expect(typeof result).toBe('string');
        },
      ),
      { seed: 42, numRuns: 100 },
    );
  });

  it("ensures script-src contains 'self' and https://www.googletagmanager.com", () => {
    fc.assert(
      fc.property(validCspStringArb, (csp) => {
        const parsed = parseCspMap(relaxCsp(csp));
        const scriptSrc = parsed.get('script-src');
        expect(scriptSrc).toBeDefined();
        for (const required of REQUIRED_DIRECTIVES['script-src']) {
          expect(scriptSrc).toContain(required);
        }
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it('ensures connect-src contains all required GA4 and GTM sources', () => {
    fc.assert(
      fc.property(validCspStringArb, (csp) => {
        const parsed = parseCspMap(relaxCsp(csp));
        const connectSrc = parsed.get('connect-src');
        expect(connectSrc).toBeDefined();
        for (const required of REQUIRED_DIRECTIVES['connect-src']) {
          expect(connectSrc).toContain(required);
        }
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it('ensures img-src contains all required GA4 and GTM sources', () => {
    fc.assert(
      fc.property(validCspStringArb, (csp) => {
        const parsed = parseCspMap(relaxCsp(csp));
        const imgSrc = parsed.get('img-src');
        expect(imgSrc).toBeDefined();
        for (const required of REQUIRED_DIRECTIVES['img-src']) {
          expect(imgSrc).toContain(required);
        }
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it('adds absent target directives without duplicating directives', () => {
    const missingTargetsArb = fc
      .record({
        presentTargets: fc.uniqueArray(targetDirectiveArb, {
          minLength: 0,
          maxLength: 2,
          selector: (d) => d.name,
        }),
        others: fc.uniqueArray(otherDirectiveArb, {
          minLength: 0,
          maxLength: 5,
          selector: (d) => d.name,
        }),
        tokenSep: tokenSepArb,
        dirSep: dirSepArb,
        trailingSemi: fc.boolean(),
      })
      .map(({ presentTargets, others, tokenSep, dirSep, trailingSemi }) =>
        formatCsp(
          [...presentTargets, ...others],
          tokenSep,
          dirSep,
          '',
          trailingSemi,
          '',
        ),
      );

    fc.assert(
      fc.property(
        fc.oneof(missingTargetsArb, fc.constant(''), fc.constant('   ')),
        (csp) => {
          const parsed = parseCsp(relaxCsp(csp));
          const names = parsed.map((d) => d.name);

          for (const target of TARGET_DIRECTIVES) {
            const matches = parsed.filter((d) => d.name === target);
            expect(matches).toHaveLength(1);
            const firstMatch = matches[0];
            expect(firstMatch).toBeDefined();
            for (const required of REQUIRED_DIRECTIVES[target]) {
              expect(firstMatch!.sources).toContain(required);
            }
          }

          expect(new Set(names).size).toBe(names.length);
        },
      ),
      { seed: 42, numRuns: 100 },
    );
  });

  it('preserves all directives and sources already present in the input', () => {
    fc.assert(
      fc.property(validStructuredCspArb, ({ directives, csp }) => {
        const outputMap = parseCspMap(relaxCsp(csp));

        for (const { name, sources } of directives) {
          const outSources = outputMap.get(name.toLowerCase());
          expect(outSources).toBeDefined();
          for (const source of sources) {
            expect(outSources).toContain(source);
          }
        }
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it('does not duplicate a source that is already present in a directive', () => {
    fc.assert(
      fc.property(validCspStringArb, (csp) => {
        const parsed = parseCsp(relaxCsp(csp));
        const directiveNames = parsed.map((d) => d.name);
        expect(new Set(directiveNames).size).toBe(directiveNames.length);

        for (const { sources } of parsed) {
          expect(new Set(sources).size).toBe(sources.length);
        }
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it('matches required sources by exact token rather than substring', () => {
    const superstringCspArb = fc
      .record({
        scriptSources: fc.uniqueArray(fc.constantFrom(...SUPERSTRING_SOURCES), {
          minLength: 1,
          maxLength: 3,
        }),
        connectSources: fc.uniqueArray(fc.constantFrom(...SUPERSTRING_SOURCES), {
          minLength: 1,
          maxLength: 3,
        }),
        imgSources: fc.uniqueArray(fc.constantFrom(...SUPERSTRING_SOURCES), {
          minLength: 1,
          maxLength: 3,
        }),
      })
      .map(({ scriptSources, connectSources, imgSources }) => {
        const directives: ParsedDirective[] = [
          { name: 'script-src', sources: scriptSources },
          { name: 'connect-src', sources: connectSources },
          { name: 'img-src', sources: imgSources },
        ];
        return {
          directives,
          csp: formatCsp(directives, ' ', '; ', '', false, ''),
        };
      });

    fc.assert(
      fc.property(superstringCspArb, ({ directives, csp }) => {
        const outputMap = parseCspMap(relaxCsp(csp));

        for (const target of TARGET_DIRECTIVES) {
          const outSources = outputMap.get(target);
          expect(outSources).toBeDefined();
          for (const required of REQUIRED_DIRECTIVES[target]) {
            expect(outSources).toContain(required);
          }
        }

        for (const { name, sources } of directives) {
          const outSources = outputMap.get(name);
          expect(outSources).toBeDefined();
          for (const original of sources) {
            expect(outSources).toContain(original);
          }
        }
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it('handles mixed-case directive names without creating duplicate directives', () => {
    const mixedCaseTargetArb: fc.Arbitrary<ParsedDirective> = fc
      .constantFrom(...TARGET_DIRECTIVES)
      .chain((target) =>
        fc
          .tuple(randomCaseArb(target), directiveEntryArb(target))
          .map(([casedName, entry]) => ({
            name: casedName,
            sources: entry.sources,
          })),
      );

    const mixedCaseCspArb = fc
      .record({
        targets: fc.uniqueArray(mixedCaseTargetArb, {
          minLength: 1,
          maxLength: 3,
          selector: (d) => d.name.toLowerCase(),
        }),
        others: fc.uniqueArray(otherDirectiveArb, {
          minLength: 0,
          maxLength: 3,
          selector: (d) => d.name,
        }),
      })
      .map(({ targets, others }) => {
        const directives = [...targets, ...others];
        return {
          directives,
          csp: formatCsp(directives, ' ', '; ', '', false, ''),
        };
      });

    fc.assert(
      fc.property(mixedCaseCspArb, ({ directives, csp }) => {
        const relaxed = relaxCsp(csp);
        const parsed = parseCsp(relaxed);
        const outputMap = parseCspMap(relaxed);

        for (const target of TARGET_DIRECTIVES) {
          const matches = parsed.filter((d) => d.name === target);
          expect(matches).toHaveLength(1);
          const firstMatch = matches[0];
          expect(firstMatch).toBeDefined();
          for (const required of REQUIRED_DIRECTIVES[target]) {
            expect(firstMatch!.sources).toContain(required);
          }
        }

        for (const { name, sources } of directives) {
          const outSources = outputMap.get(name.toLowerCase());
          expect(outSources).toBeDefined();
          for (const source of sources) {
            expect(outSources).toContain(source);
          }
        }
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it("must not add 'unsafe-inline' or 'unsafe-eval' to script-src when absent from input", () => {
    const cspWithUnsafeElsewhereArb = fc
      .record({
        base: validStructuredCspArb,
        addUnsafeStyle: fc.boolean(),
      })
      .map(({ base, addUnsafeStyle }) => {
        const directives = base.directives.map((d) => ({
          name: d.name,
          sources:
            d.name === 'style-src' && addUnsafeStyle
              ? Array.from(new Set([...d.sources, "'unsafe-inline'"]))
              : d.sources,
        }));
        if (
          addUnsafeStyle &&
          !directives.some((d) => d.name === 'style-src')
        ) {
          directives.push({
            name: 'style-src',
            sources: ["'self'", "'unsafe-inline'"],
          });
        }
        return formatCsp(directives, ' ', '; ', '', false, '');
      });

    fc.assert(
      fc.property(cspWithUnsafeElsewhereArb, (csp) => {
        const outputMap = parseCspMap(relaxCsp(csp));
        const scriptSrc = outputMap.get('script-src') ?? [];
        const normalized = scriptSrc.map((s) => s.toLowerCase());

        expect(normalized).not.toContain("'unsafe-inline'");
        expect(normalized).not.toContain("'unsafe-eval'");
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it("preserves 'unsafe-inline' and 'unsafe-eval' in script-src when already present in input", () => {
    const unsafeChoicesArb = fc.subarray(["'unsafe-inline'", "'unsafe-eval'"], {
      minLength: 1,
    });

    const cspWithUnsafeScriptArb = fc
      .record({
        unsafeSources: unsafeChoicesArb,
        extraSources: fc.uniqueArray(fc.constantFrom(...SAFE_SOURCES), {
          maxLength: 3,
        }),
        otherDirectives: fc.uniqueArray(otherDirectiveArb, {
          minLength: 0,
          maxLength: 3,
          selector: (d) => d.name,
        }),
      })
      .map(({ unsafeSources, extraSources, otherDirectives }) => {
        const scriptSources = Array.from(
          new Set([...extraSources, ...unsafeSources]),
        );
        const directives: ParsedDirective[] = [
          ...otherDirectives,
          { name: 'script-src', sources: scriptSources },
        ];
        return {
          unsafeSources,
          csp: formatCsp(directives, ' ', '; ', '', false, ''),
        };
      });

    fc.assert(
      fc.property(cspWithUnsafeScriptArb, ({ unsafeSources, csp }) => {
        const scriptSrc = parseCspMap(relaxCsp(csp)).get('script-src');
        expect(scriptSrc).toBeDefined();
        for (const unsafe of unsafeSources) {
          expect(scriptSrc!.filter((s) => s === unsafe)).toHaveLength(1);
        }
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it('must not add a worker-src directive or blob: source when absent from input', () => {
    fc.assert(
      fc.property(validCspStringArb, (csp) => {
        const parsed = parseCsp(relaxCsp(csp));

        expect(parsed.some((d) => d.name === 'worker-src')).toBe(false);
        for (const { sources } of parsed) {
          expect(sources.map((s) => s.toLowerCase())).not.toContain('blob:');
        }
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it('preserves worker-src directive and blob: source when already present in input', () => {
    const cspWithWorkerOrBlobArb = fc
      .record({
        includeWorkerSrc: fc.boolean(),
        includeBlobInImg: fc.boolean(),
        workerSources: fc.uniqueArray(
          fc.constantFrom("'self'", 'blob:', 'https://example.com'),
          { minLength: 1, maxLength: 3 },
        ),
        base: validStructuredCspArb,
      })
      .filter(
        ({ includeWorkerSrc, includeBlobInImg }) =>
          includeWorkerSrc || includeBlobInImg,
      )
      .map(({ includeWorkerSrc, includeBlobInImg, workerSources, base }) => {
        const directives = base.directives.map((d) => ({
          name: d.name,
          sources: [...d.sources],
        }));

        if (includeWorkerSrc) {
          directives.push({ name: 'worker-src', sources: workerSources });
        }

        if (includeBlobInImg) {
          const existingImg = directives.find((d) => d.name === 'img-src');
          if (existingImg) {
            if (!existingImg.sources.includes('blob:')) {
              existingImg.sources.push('blob:');
            }
          } else {
            directives.push({ name: 'img-src', sources: ["'self'", 'blob:'] });
          }
        }

        return {
          includeWorkerSrc,
          includeBlobInImg,
          workerSources,
          csp: formatCsp(directives, ' ', '; ', '', false, ''),
        };
      });

    fc.assert(
      fc.property(
        cspWithWorkerOrBlobArb,
        ({ includeWorkerSrc, includeBlobInImg, workerSources, csp }) => {
          const outputMap = parseCspMap(relaxCsp(csp));

          if (includeWorkerSrc) {
            const outWorker = outputMap.get('worker-src');
            expect(outWorker).toBeDefined();
            for (const src of workerSources) {
              expect(outWorker).toContain(src);
            }
          }

          if (includeBlobInImg) {
            const outImg = outputMap.get('img-src');
            expect(outImg).toBeDefined();
            expect(outImg).toContain('blob:');
          }
        },
      ),
      { seed: 42, numRuns: 100 },
    );
  });

  it('is idempotent per directive without adding duplicate sources', () => {
    fc.assert(
      fc.property(
        fc.oneof(validCspStringArb, fc.constant(''), fc.constant('   ')),
        (csp) => {
          const first = relaxCsp(csp);
          const second = relaxCsp(first);

          const firstDirectives = parseCsp(first);
          const secondDirectives = parseCsp(second);
          expect(secondDirectives).toHaveLength(firstDirectives.length);

          const firstMap = parseCspMap(first);
          const secondMap = parseCspMap(second);
          expect(secondMap.size).toBe(firstMap.size);

          for (const [name, firstSources] of firstMap) {
            const secondSources = secondMap.get(name);
            expect(secondSources).toBeDefined();
            expect(secondSources).toHaveLength(firstSources.length);
            expect(new Set(secondSources).size).toBe(secondSources!.length);
            expect(new Set(secondSources)).toEqual(new Set(firstSources));
          }
        },
      ),
      { seed: 42, numRuns: 100 },
    );
  });
});
