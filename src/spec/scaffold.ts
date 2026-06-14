import { generateFacade } from '../sandbox/facade.js';
import { extractUnitSignature, extractSignatures, type ExtractedSignature } from './extract.js';
import { proposeClaims, type ProposedClaim } from './invariants.js';
import { parseSpecMarkdown } from './load.js';
import type { SpecBundle } from './schema.js';

export interface ScaffoldOptions {
  /** Implementation file to derive the public contract from. */
  implPath: string;
  /** Exported function to scaffold a spec for. */
  unit: string;
}

export interface ScaffoldResult {
  unit: string;
  /** The rendered draft spec.md. */
  markdown: string;
  /** The bundle the markdown round-trips to (also a render self-check). */
  bundle: SpecBundle;
}

const DRAFT_NOTE =
  '<!-- DRAFT: claims proposed deterministically from the public contract (types + JSDoc), ' +
  'never the implementation. Review and promote claims to "## Should" / "## Acceptance criteria" ' +
  'to raise their authority before relying on them to gate. ' +
  'Input domain: generate ordinary, valid inputs of the declared types; do not assume behavior on ' +
  'special values (NaN, Infinity, -0) or malformed inputs unless a claim states it, since a function ' +
  'may legitimately throw on those. -->';

/**
 * Derive a DRAFT spec.md from a unit's public contract. Deterministic and
 * keyless: it reads only the façade (the body-stripped `.d.ts`), proposes
 * type/JSDoc-derived claims and algebraic invariants, and renders markdown that
 * round-trips through {@link parseSpecMarkdown}. The implementation body is never
 * read, so the oracle stays independent of the code under test.
 */
export function scaffoldSpec(opts: ScaffoldOptions): ScaffoldResult {
  const facade = generateFacade(opts.implPath);
  const siblings = extractSignatures(facade);
  const sig = extractUnitSignature(facade, opts.unit);
  const claims = proposeClaims(sig, siblings);
  const markdown = renderSpecMarkdown(sig, claims);
  // Self-check: anything we emit must parse back into a valid bundle.
  const bundle = parseSpecMarkdown(markdown);
  return { unit: opts.unit, markdown, bundle };
}

/** Render a signature + proposed claims into draft spec.md. Pure; omits empty sections. */
export function renderSpecMarkdown(sig: ExtractedSignature, claims: ProposedClaim[]): string {
  const notes = claims.filter((c) => c.section === 'notes');
  const properties = claims.filter((c) => c.section === 'properties');

  // Guarantee at least one claim so the bundle is valid even for a void,
  // throwing, overloaded unit where no template fires.
  if (notes.length === 0 && properties.length === 0) {
    const params = sig.params.map((p) => `${p.name}: ${p.type}`).join(', ');
    notes.push({
      text: `accepts (${params}) and returns \`${sig.returnType ?? 'void'}\``,
      kind: 'positive',
      section: 'notes',
      template: 'signature',
    });
  }

  const lines: string[] = [`# ${sig.name}`, ''];
  if (sig.jsdoc.summary) lines.push(`> ${sig.jsdoc.summary}`, '');
  lines.push(DRAFT_NOTE, '');

  if (notes.length > 0) {
    lines.push('## Notes', ...notes.map((c) => `- ${c.text}`), '');
  }
  if (properties.length > 0) {
    lines.push('## Properties (proposed)', ...properties.map((c) => `- ${c.text}`), '');
  }

  return lines.join('\n').trimEnd() + '\n';
}
