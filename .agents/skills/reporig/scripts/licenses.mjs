import fs from 'node:fs';
import path from 'node:path';

import {
  REPORIG_SELF_LICENSE,
  SELF_SKILL_NAMES,
  lookupKnownPackLicense,
} from './catalog.mjs';

export const THIRD_PARTY_NOTICES_REL_PATH = '.agents/THIRD_PARTY_NOTICES.md';
export const THIRD_PARTY_NOTICES_MARKER =
  '<!-- Managed by /reporig (.agents/reporig.json). Do not hand-edit; run /reporig apply or update-skills to refresh. -->';

const PERMISSIVE_SPDX = new Set([
  'MIT',
  'Apache-2.0',
  'BSD-3-Clause',
  'BSD-2-Clause',
  'BSD-3-Clause-Clear',
  'ISC',
  '0BSD',
  'Unlicense',
  'CC0-1.0',
  'CC-BY-4.0',
  'CC-BY-3.0',
  'BlueOak-1.0.0',
  'Zlib',
  'WTFPL',
  'BSL-1.0',
  'MIT-0',
]);

const WEAK_COPYLEFT_SPDX = new Set([
  'MPL-2.0',
  'LGPL-2.1-only',
  'LGPL-2.1-or-later',
  'LGPL-3.0-only',
  'LGPL-3.0-or-later',
  'EPL-2.0',
  'EPL-1.0',
]);

const STRONG_COPYLEFT_SPDX = new Set([
  'GPL-2.0-only',
  'GPL-2.0-or-later',
  'GPL-3.0-only',
  'GPL-3.0-or-later',
  'AGPL-3.0-only',
  'AGPL-3.0-or-later',
  'EUPL-1.2',
]);

const SHARE_ALIKE_SPDX = new Set([
  'CC-BY-SA-4.0',
  'CC-BY-SA-3.0',
  'CC-BY-SA-2.0',
]);

const NON_COMMERCIAL_SPDX = new Set([
  'CC-BY-NC-4.0',
  'CC-BY-NC-SA-4.0',
  'CC-BY-NC-ND-4.0',
  'CC-BY-NC-3.0',
  'CC-BY-NC-SA-3.0',
  'CC-BY-NC-ND-3.0',
  'BUSL-1.1',
]);

const SPDX_ALIASES = new Map([
  ['mit', 'MIT'],
  ['mit license', 'MIT'],
  ['the mit license', 'MIT'],
  ['expat', 'MIT'],
  ['mit-0', 'MIT-0'],
  ['apache-2.0', 'Apache-2.0'],
  ['apache 2.0', 'Apache-2.0'],
  ['apache-2', 'Apache-2.0'],
  ['apache 2', 'Apache-2.0'],
  ['apache license 2.0', 'Apache-2.0'],
  ['apache license version 2.0', 'Apache-2.0'],
  ['apache license, version 2.0', 'Apache-2.0'],
  ['apache-2.0 license', 'Apache-2.0'],
  ['isc', 'ISC'],
  ['isc license', 'ISC'],
  ['bsd-3-clause', 'BSD-3-Clause'],
  ['bsd 3-clause', 'BSD-3-Clause'],
  ['bsd 3 clause', 'BSD-3-Clause'],
  ['bsd-3', 'BSD-3-Clause'],
  ['new bsd', 'BSD-3-Clause'],
  ['bsd-2-clause', 'BSD-2-Clause'],
  ['bsd 2-clause', 'BSD-2-Clause'],
  ['bsd 2 clause', 'BSD-2-Clause'],
  ['bsd-2', 'BSD-2-Clause'],
  ['simplified bsd', 'BSD-2-Clause'],
  ['0bsd', '0BSD'],
  ['unlicense', 'Unlicense'],
  ['the unlicense', 'Unlicense'],
  ['cc0-1.0', 'CC0-1.0'],
  ['cc0 1.0', 'CC0-1.0'],
  ['cc0', 'CC0-1.0'],
  ['cc-by-4.0', 'CC-BY-4.0'],
  ['cc by 4.0', 'CC-BY-4.0'],
  ['cc-by-3.0', 'CC-BY-3.0'],
  ['cc by 3.0', 'CC-BY-3.0'],
  ['cc-by-sa-4.0', 'CC-BY-SA-4.0'],
  ['cc by-sa 4.0', 'CC-BY-SA-4.0'],
  ['cc by sa 4.0', 'CC-BY-SA-4.0'],
  ['cc-by-sa-3.0', 'CC-BY-SA-3.0'],
  ['cc by-sa 3.0', 'CC-BY-SA-3.0'],
  ['cc by sa 3.0', 'CC-BY-SA-3.0'],
  ['cc-by-sa-2.0', 'CC-BY-SA-2.0'],
  ['cc-by-nc-4.0', 'CC-BY-NC-4.0'],
  ['cc by-nc 4.0', 'CC-BY-NC-4.0'],
  ['cc-by-nc-sa-4.0', 'CC-BY-NC-SA-4.0'],
  ['cc by-nc-sa 4.0', 'CC-BY-NC-SA-4.0'],
  ['cc-by-nc-nd-4.0', 'CC-BY-NC-ND-4.0'],
  ['cc by-nc-nd 4.0', 'CC-BY-NC-ND-4.0'],
  ['cc-by-nd-4.0', 'CC-BY-ND-4.0'],
  ['cc by-nd 4.0', 'CC-BY-ND-4.0'],
  ['cc-by-nc-3.0', 'CC-BY-NC-3.0'],
  ['cc-by-nc-sa-3.0', 'CC-BY-NC-SA-3.0'],
  ['cc-by-nc-nd-3.0', 'CC-BY-NC-ND-3.0'],
  ['cc-by-nd-3.0', 'CC-BY-ND-3.0'],
  ['mpl-2.0', 'MPL-2.0'],
  ['mpl 2.0', 'MPL-2.0'],
  ['mozilla public license 2.0', 'MPL-2.0'],
  ['gpl-3.0', 'GPL-3.0-only'],
  ['gpl-3.0-only', 'GPL-3.0-only'],
  ['gpl 3.0-only', 'GPL-3.0-only'],
  ['gplv3', 'GPL-3.0-only'],
  ['gpl 3.0', 'GPL-3.0-only'],
  ['gpl-3.0+', 'GPL-3.0-or-later'],
  ['gpl-3.0-or-later', 'GPL-3.0-or-later'],
  ['gpl 3.0-or-later', 'GPL-3.0-or-later'],
  ['gpl-2.0', 'GPL-2.0-only'],
  ['gpl-2.0-only', 'GPL-2.0-only'],
  ['gpl 2.0-only', 'GPL-2.0-only'],
  ['gplv2', 'GPL-2.0-only'],
  ['gpl 2.0', 'GPL-2.0-only'],
  ['gpl-2.0+', 'GPL-2.0-or-later'],
  ['gpl-2.0-or-later', 'GPL-2.0-or-later'],
  ['gpl 2.0-or-later', 'GPL-2.0-or-later'],
  ['agpl-3.0', 'AGPL-3.0-only'],
  ['agpl-3.0-only', 'AGPL-3.0-only'],
  ['agpl 3.0', 'AGPL-3.0-only'],
  ['agpl 3.0-only', 'AGPL-3.0-only'],
  ['agplv3', 'AGPL-3.0-only'],
  ['agpl-3.0+', 'AGPL-3.0-or-later'],
  ['agpl-3.0-or-later', 'AGPL-3.0-or-later'],
  ['agpl 3.0-or-later', 'AGPL-3.0-or-later'],
  ['lgpl-3.0', 'LGPL-3.0-only'],
  ['lgpl-3.0-only', 'LGPL-3.0-only'],
  ['lgpl 3.0', 'LGPL-3.0-only'],
  ['lgpl 3.0-only', 'LGPL-3.0-only'],
  ['lgpl-3.0+', 'LGPL-3.0-or-later'],
  ['lgpl-3.0-or-later', 'LGPL-3.0-or-later'],
  ['lgpl 3.0-or-later', 'LGPL-3.0-or-later'],
  ['lgpl-2.1', 'LGPL-2.1-only'],
  ['lgpl-2.1-only', 'LGPL-2.1-only'],
  ['lgpl-2.1+', 'LGPL-2.1-or-later'],
  ['lgpl-2.1-or-later', 'LGPL-2.1-or-later'],
  ['epl-2.0', 'EPL-2.0'],
  ['epl-1.0', 'EPL-1.0'],
  ['eupl-1.2', 'EUPL-1.2'],
  ['zlib', 'Zlib'],
  ['bsl-1.0', 'BSL-1.0'],
  ['blueoak-1.0.0', 'BlueOak-1.0.0'],
  ['wtfpl', 'WTFPL'],
  ['busl-1.1', 'BUSL-1.1'],
  ['unlicensed', 'proprietary'],
  ['proprietary', 'proprietary'],
  ['commercial', 'proprietary'],
  ['all rights reserved', 'proprietary'],
  ['none', 'unlicensed'],
  ['unknown', 'unknown'],
]);

const LICENSE_FILE_RE =
  /^(?:license|licence|copying|unlicense)(?:[-_.](?:mit|apache(?:[-_.]?2(?:\.0)?)?|bsd(?:[-_.]?[23])?|isc|gpl(?:[-_.]?v?[23])?|lgpl(?:[-_.]?v?(?:2\.1|3))?|agpl(?:[-_.]?v?3)?|mpl(?:[-_.]?2(?:\.0)?)?|cc[-_.]?by(?:[-_.]?(?:nc|sa|nd))*|cc0|unlicense|0bsd|zlib|epl|lesser|full|text|code|src|software|docs?|content|media|assets|custom))?(?:\.(?:md|markdown|txt|rst))?$/i;
const NOTICE_FILE_RE = /^notice(?:\.(?:md|markdown|txt|rst))?$/i;
const README_FILE_RE = /^readme(?:\.(?:md|markdown|txt|rst))?$/i;

function lexCompare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function resolveRealPath(targetPath) {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return null;
  }
}

function isWithinRealRoot(candidatePath, realRoot) {
  if (!realRoot) {
    return false;
  }
  const realCandidate = resolveRealPath(candidatePath);
  if (!realCandidate) {
    return false;
  }
  return (
    realCandidate === realRoot ||
    realCandidate.startsWith(`${realRoot}${path.sep}`)
  );
}

function isFile(filePath, realRoot = null) {
  try {
    if (realRoot !== null && !isWithinRealRoot(filePath, realRoot)) {
      return false;
    }
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function isDirectory(dirPath, realRoot = null) {
  try {
    if (realRoot !== null && !isWithinRealRoot(dirPath, realRoot)) {
      return false;
    }
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function readTextIfExists(filePath, realRoot = null) {
  try {
    if (realRoot !== null) {
      if (!isWithinRealRoot(filePath, realRoot)) {
        return null;
      }
      if (!fs.statSync(filePath).isFile()) {
        return null;
      }
    }
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function readJsonIfExists(filePath, realRoot = null) {
  const raw = readTextIfExists(filePath, realRoot);
  if (raw === null) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function toPosixPath(inputPath) {
  return String(inputPath ?? '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+|\/+$/g, '');
}

function stripOuterSpdxParens(expr) {
  let s = expr.trim();
  while (s.startsWith('(') && s.endsWith(')')) {
    let depth = 0;
    let enclosesWhole = true;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      if (ch === '(') {
        depth += 1;
      } else if (ch === ')') {
        depth -= 1;
        if (depth === 0 && i + 1 < s.length) {
          enclosesWhole = false;
          break;
        }
        if (depth < 0) {
          enclosesWhole = false;
          break;
        }
      }
    }
    if (!enclosesWhole || depth !== 0) {
      break;
    }
    s = s.slice(1, -1).trim();
  }
  return s;
}

function splitTopLevelSpdx(expr, operator) {
  const s = stripOuterSpdxParens(expr);
  const opRe =
    operator === 'OR' ? /^\s+OR\s+/i : /^\s+AND\s+/i;
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '(') {
      depth += 1;
      continue;
    }
    if (ch === ')') {
      if (depth > 0) {
        depth -= 1;
      }
      continue;
    }
    if (depth === 0 && /\s/.test(ch)) {
      const match = s.slice(i).match(opRe);
      if (match) {
        parts.push(s.slice(start, i).trim());
        i += match[0].length;
        start = i;
        i -= 1;
      }
    }
  }
  parts.push(s.slice(start).trim());
  return parts.filter((part) => part.length > 0);
}

export function normalizeSpdxId(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = stripOuterSpdxParens(raw.trim().replace(/\s+/g, ' '));
  if (trimmed.length === 0) {
    return null;
  }
  if (/^see\s+license\s+in\b/i.test(trimmed)) {
    return null;
  }

  // Handle compound SPDX expressions respecting parentheses and precedence (AND binds tighter than OR)
  const orParts = splitTopLevelSpdx(trimmed, 'OR');
  if (orParts.length > 1) {
    const normalizedParts = [];
    for (const part of orParts) {
      const norm = normalizeSpdxId(part);
      if (!norm) {
        return null;
      }
      normalizedParts.push(norm);
    }
    return normalizedParts.join(' OR ');
  }

  const andParts = splitTopLevelSpdx(trimmed, 'AND');
  if (andParts.length > 1) {
    const normalizedParts = [];
    for (const part of andParts) {
      const norm = normalizeSpdxId(part);
      if (!norm) {
        return null;
      }
      normalizedParts.push(
        splitTopLevelSpdx(norm, 'OR').length > 1 ? `(${norm})` : norm,
      );
    }
    return normalizedParts.join(' AND ');
  }

  if (trimmed.includes('/') && !trimmed.includes(' ')) {
    const parts = trimmed.split('/').map((part) => normalizeSpdxId(part));
    if (parts.length >= 2 && parts.every(Boolean)) {
      return parts.join(' OR ');
    }
  }

  const lower = trimmed.toLowerCase();
  if (SPDX_ALIASES.has(lower)) {
    return SPDX_ALIASES.get(lower);
  }

  return null;
}

function classifySingleSpdx(spdx) {
  if (!spdx || typeof spdx !== 'string') {
    return 'non-oss';
  }
  if (PERMISSIVE_SPDX.has(spdx)) {
    return 'permissive';
  }
  if (WEAK_COPYLEFT_SPDX.has(spdx)) {
    return 'weak-copyleft';
  }
  if (STRONG_COPYLEFT_SPDX.has(spdx)) {
    return 'strong-copyleft';
  }
  if (SHARE_ALIKE_SPDX.has(spdx)) {
    return 'share-alike';
  }
  if (NON_COMMERCIAL_SPDX.has(spdx)) {
    return 'non-commercial';
  }
  return 'non-oss';
}

const FAMILY_STRICTNESS = {
  permissive: 1,
  'weak-copyleft': 2,
  'strong-copyleft': 3,
  'share-alike': 4,
  'non-commercial': 5,
  'non-oss': 6,
};

export function classifyLicenseFamily(spdx) {
  if (typeof spdx !== 'string' || spdx.trim().length === 0) {
    return 'non-oss';
  }
  const normalized = stripOuterSpdxParens(normalizeSpdxId(spdx) ?? spdx.trim());

  const orParts = splitTopLevelSpdx(normalized, 'OR');
  if (orParts.length > 1) {
    const families = orParts.map((part) => classifyLicenseFamily(part));
    families.sort((a, b) =>
      FAMILY_STRICTNESS[a] < FAMILY_STRICTNESS[b]
        ? -1
        : FAMILY_STRICTNESS[a] > FAMILY_STRICTNESS[b]
          ? 1
          : 0,
    );
    return families[0] ?? 'non-oss';
  }

  const andParts = splitTopLevelSpdx(normalized, 'AND');
  if (andParts.length > 1) {
    const families = andParts.map((part) => classifyLicenseFamily(part));
    families.sort((a, b) =>
      FAMILY_STRICTNESS[b] < FAMILY_STRICTNESS[a]
        ? -1
        : FAMILY_STRICTNESS[b] > FAMILY_STRICTNESS[a]
          ? 1
          : 0,
    );
    return families[0] ?? 'non-oss';
  }

  return classifySingleSpdx(normalized);
}

export function isOpenSourceSpdx(spdx) {
  if (typeof spdx !== 'string' || spdx.trim().length === 0) {
    return false;
  }
  const normalized = stripOuterSpdxParens(normalizeSpdxId(spdx) ?? spdx.trim());
  const orParts = splitTopLevelSpdx(normalized, 'OR');
  if (orParts.length > 1) {
    return orParts.some((part) => isOpenSourceSpdx(part));
  }
  const andParts = splitTopLevelSpdx(normalized, 'AND');
  if (andParts.length > 1) {
    return andParts.every((part) => isOpenSourceSpdx(part));
  }
  const family = classifySingleSpdx(normalized);
  return (
    family === 'permissive' ||
    family === 'weak-copyleft' ||
    family === 'strong-copyleft' ||
    family === 'share-alike'
  );
}

export function identifyLicenseFromText(text) {
  if (typeof text !== 'string' || text.trim().length === 0) {
    return 'unknown';
  }

  const normalized = text.replace(/\r\n/g, '\n');
  const nonEmptyLines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const preamble = nonEmptyLines.slice(0, 20).join('\n').slice(0, 1200);

  // Explicit SPDX-License-Identifier header in preamble
  const spdxHeaderMatch = preamble.match(
    /SPDX-License-Identifier:\s*([^\r\n]+)/i,
  );
  if (spdxHeaderMatch) {
    const parsedSpdx = normalizeSpdxId(
      spdxHeaderMatch[1].replace(/\s*\*\/.*$/, '').trim(),
    );
    if (parsedSpdx) {
      return parsedSpdx;
    }
  }

  // Apache-2.0 (title/header preamble)
  if (
    /apache\s+license[\s\S]{0,80}version\s+2\.0/i.test(preamble) ||
    /http:\/\/www\.apache\.org\/licenses\/LICENSE-2\.0/i.test(preamble)
  ) {
    return 'Apache-2.0';
  }

  // MPL-2.0 (check before GNU because MPL-2.0 defines Secondary Licenses by naming GPL, LGPL, and AGPL)
  if (/mozilla\s+public\s+license[\s\S]{0,60}version\s+2\.0/i.test(preamble)) {
    return 'MPL-2.0';
  }

  // Creative Commons variants (most specific first, checked against preamble)
  if (
    /creative\s+commons/i.test(preamble) ||
    /creativecommons\.org\/licenses\//i.test(preamble) ||
    /creativecommons\.org\/publicdomain\/zero\/1\.0/i.test(preamble)
  ) {
    if (
      /attribution-noncommercial-noderiv(?:ative)?s\s+4\.0/i.test(preamble) ||
      /creativecommons\.org\/licenses\/by-nc-nd\/4\.0/i.test(preamble)
    ) {
      return 'CC-BY-NC-ND-4.0';
    }
    if (
      /attribution-noncommercial-noderiv(?:ative)?s\s+3\.0/i.test(preamble) ||
      /creativecommons\.org\/licenses\/by-nc-nd\/3\.0/i.test(preamble)
    ) {
      return 'CC-BY-NC-ND-3.0';
    }
    if (
      /attribution-noncommercial-sharealike\s+4\.0/i.test(preamble) ||
      /creativecommons\.org\/licenses\/by-nc-sa\/4\.0/i.test(preamble)
    ) {
      return 'CC-BY-NC-SA-4.0';
    }
    if (
      /attribution-noncommercial-sharealike\s+3\.0/i.test(preamble) ||
      /creativecommons\.org\/licenses\/by-nc-sa\/3\.0/i.test(preamble)
    ) {
      return 'CC-BY-NC-SA-3.0';
    }
    if (
      /attribution-noncommercial\s+4\.0/i.test(preamble) ||
      /creativecommons\.org\/licenses\/by-nc\/4\.0/i.test(preamble)
    ) {
      return 'CC-BY-NC-4.0';
    }
    if (
      /attribution-noncommercial\s+3\.0/i.test(preamble) ||
      /creativecommons\.org\/licenses\/by-nc\/3\.0/i.test(preamble)
    ) {
      return 'CC-BY-NC-3.0';
    }
    if (
      /attribution-noderiv(?:ative)?s\s+4\.0/i.test(preamble) ||
      /creativecommons\.org\/licenses\/by-nd\/4\.0/i.test(preamble)
    ) {
      return 'CC-BY-ND-4.0';
    }
    if (
      /attribution-noderiv(?:ative)?s\s+3\.0/i.test(preamble) ||
      /creativecommons\.org\/licenses\/by-nd\/3\.0/i.test(preamble)
    ) {
      return 'CC-BY-ND-3.0';
    }
    if (
      /attribution-sharealike\s+4\.0/i.test(preamble) ||
      /creativecommons\.org\/licenses\/by-sa\/4\.0/i.test(preamble)
    ) {
      return 'CC-BY-SA-4.0';
    }
    if (
      /attribution-sharealike\s+3\.0/i.test(preamble) ||
      /creativecommons\.org\/licenses\/by-sa\/3\.0/i.test(preamble)
    ) {
      return 'CC-BY-SA-3.0';
    }
    if (
      /attribution\s+4\.0/i.test(preamble) ||
      /creativecommons\.org\/licenses\/by\/4\.0/i.test(preamble)
    ) {
      return 'CC-BY-4.0';
    }
    if (
      /attribution\s+3\.0/i.test(preamble) ||
      /creativecommons\.org\/licenses\/by\/3\.0/i.test(preamble)
    ) {
      return 'CC-BY-3.0';
    }
    if (
      /cc0\s+1\.0\s+universal/i.test(preamble) ||
      /creativecommons\.org\/publicdomain\/zero\/1\.0/i.test(preamble)
    ) {
      return 'CC0-1.0';
    }
  }

  // GNU AGPL, LGPL, GPL matched strictly in title lines (first 5 non-empty lines) so cross-references (such as GPLv3 section 13 citing AGPL) and the "How to Apply" appendix boilerplate never misclassify verbatim license texts
  const titlePreamble = nonEmptyLines.slice(0, 5).join('\n');
  if (
    /^gnu\s+affero\s+general\s+public\s+license\b[\s\S]{0,80}\bversion\s+3\b/im.test(
      titlePreamble,
    )
  ) {
    return 'AGPL-3.0-only';
  }
  if (
    /^gnu\s+lesser\s+general\s+public\s+license\b[\s\S]{0,80}\bversion\s+3\b/im.test(
      titlePreamble,
    )
  ) {
    return 'LGPL-3.0-only';
  }
  if (
    /^gnu\s+lesser\s+general\s+public\s+license\b[\s\S]{0,80}\bversion\s+2\.1\b/im.test(
      titlePreamble,
    )
  ) {
    return 'LGPL-2.1-only';
  }
  if (
    /^gnu\s+general\s+public\s+license\b[\s\S]{0,80}\bversion\s+3\b/im.test(
      titlePreamble,
    )
  ) {
    return 'GPL-3.0-only';
  }
  if (
    /^gnu\s+general\s+public\s+license\b[\s\S]{0,80}\bversion\s+2\b/im.test(
      titlePreamble,
    )
  ) {
    return 'GPL-2.0-only';
  }

  // MIT
  if (
    /permission\s+is\s+hereby\s+granted,\s+free\s+of\s+charge,\s+to\s+any\s+person\s+obtaining\s+a\s+copy/i.test(
      normalized,
    ) ||
    /^\s*(?:the\s+)?mit\s+license\b/im.test(normalized)
  ) {
    if (
      /without\s+restriction,\s+including\s+without\s+limitation\s+the\s+rights/i.test(
        normalized,
      ) ||
      /^\s*(?:the\s+)?mit\s+license\b/im.test(normalized)
    ) {
      return 'MIT';
    }
  }

  // 0BSD
  if (
    /permission\s+to\s+use,\s+copy,\s+modify,\s+and\/or\s+distribute\s+this\s+software\s+for\s+any\s+purpose\s+with\s+or\s+without\s+fee\s+is\s+hereby\s+granted\./i.test(
      normalized,
    ) &&
    !/provided\s+that\s+the\s+above\s+copyright\s+notice/i.test(normalized)
  ) {
    return '0BSD';
  }

  // ISC
  if (
    /permission\s+to\s+use,\s+copy,\s+modify,\s+and\/or\s+distribute\s+this\s+software\s+for\s+any\s+purpose\s+with\s+or\s+without\s+fee\s+is\s+hereby\s+granted/i.test(
      normalized,
    ) ||
    /^\s*isc\s+license\b/im.test(normalized)
  ) {
    return 'ISC';
  }

  // BSD 3-Clause vs 2-Clause
  if (
    /redistribution\s+and\s+use\s+in\s+source\s+and\s+binary\s+forms,\s+with\s+or\s+without\s+modification,\s+are\s+permitted/i.test(
      normalized,
    )
  ) {
    if (
      /neither\s+the\s+name\s+of/i.test(normalized) ||
      /endorse\s+or\s+promote\s+products\s+derived\s+from\s+this\s+software/i.test(
        normalized,
      )
    ) {
      return 'BSD-3-Clause';
    }
    return 'BSD-2-Clause';
  }

  // The Unlicense
  if (
    /this\s+is\s+free\s+and\s+unencumbered\s+software\s+released\s+into\s+the\s+public\s+domain/i.test(
      normalized,
    )
  ) {
    return 'Unlicense';
  }

  // Boost Software License 1.0
  if (/boost\s+software\s+license[\s\S]{0,40}version\s+1\.0/i.test(normalized)) {
    return 'BSL-1.0';
  }

  // Blue Oak Model License
  if (/blue\s+oak\s+model\s+license\s+1\.0\.0/i.test(normalized)) {
    return 'BlueOak-1.0.0';
  }

  // Proprietary / All Rights Reserved without permissive grant
  if (
    /\b(?:all\s+rights\s+reserved|proprietary\s+(?:and\s+confidential|software|license))\b/i.test(
      normalized,
    ) &&
    !/permission\s+is\s+hereby\s+granted/i.test(normalized) &&
    !/redistribution\s+and\s+use/i.test(normalized)
  ) {
    return 'proprietary';
  }

  // Short single-line SPDX declaration inside a LICENSE file
  const firstNonEmpty = normalized
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (firstNonEmpty && firstNonEmpty.length <= 60) {
    const spdxFromLine = normalizeSpdxId(firstNonEmpty);
    if (spdxFromLine) {
      return spdxFromLine;
    }
  }

  return 'unknown';
}

export function extractCopyrightLines(text) {
  if (typeof text !== 'string' || text.trim().length === 0) {
    return null;
  }
  const found = [];
  const seen = new Set();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.length > 200) {
      continue;
    }
    if (
      !/^(?:copyright(?:\s*(?:\(c\)|©))?\s+(?:\d{4}\b|by\b)|copyright\s*:\s*\S+|©\s*(?:\d{4}\b|\S+)|copyright\s*(?:\(c\)|©)\s+\S+)/i.test(
        line,
      )
    ) {
      continue;
    }
    // Skip Apache-2.0 appendix and generic template placeholders
    if (
      /\[yyyy\]/i.test(line) ||
      /\[name of copyright owner\]/i.test(line) ||
      /<year>/i.test(line) ||
      /<copyright holders?>/i.test(line) ||
      /\[year\]/i.test(line)
    ) {
      continue;
    }
    const cleaned = line.replace(/\s+/g, ' ');
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      found.push(cleaned);
      if (found.length >= 3) {
        break;
      }
    }
  }
  return found.length > 0 ? found.join('; ') : null;
}

function licenseFileRank(filename) {
  const lower = filename.toLowerCase();
  if (lower === 'license') return 0;
  if (lower === 'license.md') return 1;
  if (lower === 'license.txt') return 2;
  if (lower.startsWith('license')) return 3;
  if (lower === 'licence' || lower === 'licence.md' || lower === 'licence.txt') return 4;
  if (lower.startsWith('licence')) return 5;
  if (lower === 'copying') return 6;
  if (lower === 'copying.md' || lower === 'copying.txt') return 7;
  if (lower.startsWith('copying')) return 8;
  if (lower.startsWith('unlicense')) return 9;
  return 10;
}

function noticeFileRank(filename) {
  const lower = filename.toLowerCase();
  if (lower === 'notice') return 0;
  if (lower === 'notice.md') return 1;
  if (lower === 'notice.txt') return 2;
  return 3;
}

function findMatchingFilesInDir(dirPath, regex, rankFn, realRoot = null) {
  const effectiveRealRoot = realRoot ?? resolveRealPath(dirPath);
  if (!effectiveRealRoot || !isWithinRealRoot(dirPath, effectiveRealRoot)) {
    return [];
  }
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
  const matches = [];
  for (const entry of entries) {
    if (!regex.test(entry.name)) {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    if (
      (entry.isFile() && isWithinRealRoot(fullPath, effectiveRealRoot)) ||
      isFile(fullPath, effectiveRealRoot)
    ) {
      matches.push(entry.name);
    }
  }
  matches.sort((a, b) => {
    const rankA = rankFn(a);
    const rankB = rankFn(b);
    if (rankA !== rankB) {
      return rankA < rankB ? -1 : 1;
    }
    return lexCompare(a, b);
  });
  return matches;
}

function findBestMatchingFileInDir(dirPath, regex, rankFn, realRoot = null) {
  const matches = findMatchingFilesInDir(dirPath, regex, rankFn, realRoot);
  return matches.length > 0 ? matches[0] : null;
}

function extractPackageJsonLicense(pkgJson) {
  if (!pkgJson || typeof pkgJson !== 'object') {
    return null;
  }
  if (typeof pkgJson.license === 'string') {
    return normalizeSpdxId(pkgJson.license);
  }
  if (
    typeof pkgJson.license === 'object' &&
    pkgJson.license !== null &&
    typeof pkgJson.license.type === 'string'
  ) {
    return normalizeSpdxId(pkgJson.license.type);
  }
  return null;
}

function extractTomlLicense(tomlText, sections) {
  if (typeof tomlText !== 'string' || tomlText.length === 0) {
    return null;
  }
  const allowed = new Set(sections);
  let currentSection = '';
  for (const rawLine of tomlText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const sectionMatch = line.match(/^\[([^\]]+)\]/);
    if (sectionMatch) {
      currentSection = sectionMatch[1].trim();
      continue;
    }
    if (!allowed.has(currentSection)) {
      continue;
    }
    const directMatch = line.match(/^license\s*=\s*["']([^"']+)["']/);
    if (directMatch) {
      const spdx = normalizeSpdxId(directMatch[1]);
      if (spdx) {
        return spdx;
      }
    }
    const inlineTableMatch = line.match(
      /^license\s*=\s*\{[^}]*\btext\s*=\s*["']([^"']+)["']/,
    );
    if (inlineTableMatch) {
      const spdx = normalizeSpdxId(inlineTableMatch[1]);
      if (spdx) {
        return spdx;
      }
    }
  }
  return null;
}

function resolveManifestLicense(resolvedRoot, manifests = {}, realRoot = null) {
  const effectiveRealRoot = realRoot ?? resolveRealPath(resolvedRoot);
  const pkgJson =
    manifests.pkgJson !== undefined
      ? manifests.pkgJson
      : readJsonIfExists(
          path.join(resolvedRoot, 'package.json'),
          effectiveRealRoot,
        );
  const pkgSpdx = extractPackageJsonLicense(pkgJson);
  if (pkgSpdx) {
    return { spdx: pkgSpdx, source: 'package.json' };
  }

  const pyprojectText =
    manifests.pyprojectText !== undefined
      ? manifests.pyprojectText
      : readTextIfExists(
          path.join(resolvedRoot, 'pyproject.toml'),
          effectiveRealRoot,
        );
  const pySpdx = extractTomlLicense(pyprojectText, ['project', 'tool.poetry']);
  if (pySpdx) {
    return { spdx: pySpdx, source: 'pyproject.toml' };
  }

  const cargoText =
    manifests.cargoText !== undefined
      ? manifests.cargoText
      : readTextIfExists(
          path.join(resolvedRoot, 'Cargo.toml'),
          effectiveRealRoot,
        );
  const cargoSpdx = extractTomlLicense(cargoText, ['package', 'workspace.package']);
  if (cargoSpdx) {
    return { spdx: cargoSpdx, source: 'Cargo.toml' };
  }

  return null;
}

const CODE_SCOPED_LICENSE_RE =
  /[-_.](?:code|src|software)(?:\.(?:md|markdown|txt|rst))?$/i;
const NON_CODE_SCOPED_LICENSE_RE =
  /[-_.](?:docs?|content|media|assets|text)(?:\.(?:md|markdown|txt|rst))?$/i;
const ANY_SCOPED_LICENSE_RE =
  /[-_.](?:code|src|software|docs?|content|media|assets|text|full)(?:\.(?:md|markdown|txt|rst))?$/i;

function isCreativeCommonsContentSpdx(spdx) {
  return typeof spdx === 'string' && /^CC-BY(?:-|$)/i.test(spdx);
}

export function detectRepoLicense(rootDir, manifests = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const realRoot = resolveRealPath(resolvedRoot);
  const licenseFiles = realRoot
    ? findMatchingFilesInDir(
        resolvedRoot,
        LICENSE_FILE_RE,
        licenseFileRank,
        realRoot,
      )
    : [];
  const licenseFilename = licenseFiles[0] ?? null;
  let fallbackSource = licenseFilename;

  if (
    licenseFiles.length > 0 &&
    licenseFiles.every((name) => NON_CODE_SCOPED_LICENSE_RE.test(name))
  ) {
    const manifestResult = resolveManifestLicense(
      resolvedRoot,
      manifests,
      realRoot,
    );
    if (manifestResult) {
      return {
        spdx: manifestResult.spdx,
        source: manifestResult.source,
        isOpenSource: isOpenSourceSpdx(manifestResult.spdx),
      };
    }
  }

  if (licenseFilename) {
    if (licenseFiles.length > 1 && licenseFileRank(licenseFilename) > 2) {
      const firstCodeFile =
        licenseFiles.find((name) => CODE_SCOPED_LICENSE_RE.test(name)) ?? null;
      if (firstCodeFile) {
        fallbackSource = firstCodeFile;
      }
      const detectedEntries = [];
      for (const candidateName of licenseFiles) {
        const text = readTextIfExists(
          path.join(resolvedRoot, candidateName),
          realRoot,
        );
        const spdx = text !== null ? identifyLicenseFromText(text) : 'unknown';
        if (spdx && spdx !== 'unknown') {
          detectedEntries.push({ file: candidateName, spdx });
        }
      }
      if (detectedEntries.length > 0) {
        const codeEntries = detectedEntries.filter((entry) =>
          CODE_SCOPED_LICENSE_RE.test(entry.file),
        );
        const nonDocsEntries = detectedEntries.filter(
          (entry) => !NON_CODE_SCOPED_LICENSE_RE.test(entry.file),
        );
        const softwareEntries = nonDocsEntries.filter(
          (entry) => !isCreativeCommonsContentSpdx(entry.spdx),
        );
        const hasAnyCodeFile = firstCodeFile !== null;
        const selectedEntries =
          codeEntries.length > 0
            ? codeEntries
            : !hasAnyCodeFile && softwareEntries.length > 0
              ? softwareEntries
              : !hasAnyCodeFile && nonDocsEntries.length > 0
                ? nonDocsEntries
                : !hasAnyCodeFile
                  ? detectedEntries
                  : [];

        if (selectedEntries.length > 0) {
          const detectedIds = [
            ...new Set(selectedEntries.map((entry) => entry.spdx)),
          ].sort(lexCompare);
          const hasScopedSuffix = selectedEntries.some(
            (entry) =>
              ANY_SCOPED_LICENSE_RE.test(entry.file) ||
              isCreativeCommonsContentSpdx(entry.spdx),
          );
          const combinator = hasScopedSuffix ? ' AND ' : ' OR ';
          let combinedSpdx = detectedIds
            .map((id) =>
              hasScopedSuffix && splitTopLevelSpdx(id, 'OR').length > 1
                ? `(${id})`
                : id,
            )
            .join(combinator);
          if (
            detectedIds.length === 1 &&
            /^(?:GPL|LGPL|AGPL)-(?:2\.0|2\.1|3\.0)-only$/.test(combinedSpdx)
          ) {
            const expectedOrLater = combinedSpdx.replace(/-only$/, '-or-later');
            const manifestResult = resolveManifestLicense(
              resolvedRoot,
              manifests,
              realRoot,
            );
            if (manifestResult && manifestResult.spdx === expectedOrLater) {
              combinedSpdx = expectedOrLater;
            }
          }
          return {
            spdx: combinedSpdx,
            source: selectedEntries[0].file,
            isOpenSource: isOpenSourceSpdx(combinedSpdx),
          };
        }
      }
    } else {
      const text = readTextIfExists(
        path.join(resolvedRoot, licenseFilename),
        realRoot,
      );
      const fileSpdx = text !== null ? identifyLicenseFromText(text) : 'unknown';
      if (fileSpdx && fileSpdx !== 'unknown') {
        let resolvedSpdx = fileSpdx;
        if (/^(?:GPL|LGPL|AGPL)-(?:2\.0|2\.1|3\.0)-only$/.test(fileSpdx)) {
          const expectedOrLater = fileSpdx.replace(/-only$/, '-or-later');
          const manifestResult = resolveManifestLicense(
            resolvedRoot,
            manifests,
            realRoot,
          );
          if (manifestResult && manifestResult.spdx === expectedOrLater) {
            resolvedSpdx = expectedOrLater;
          }
        }
        return {
          spdx: resolvedSpdx,
          source: licenseFilename,
          isOpenSource: isOpenSourceSpdx(resolvedSpdx),
        };
      }
    }
  }

  const manifestResult = resolveManifestLicense(resolvedRoot, manifests, realRoot);
  if (manifestResult) {
    return {
      spdx: manifestResult.spdx,
      source: manifestResult.source,
      isOpenSource: isOpenSourceSpdx(manifestResult.spdx),
    };
  }

  if (fallbackSource) {
    return {
      spdx: 'unknown',
      source: fallbackSource,
      isOpenSource: false,
    };
  }

  return {
    spdx: 'unlicensed',
    source: 'none',
    isOpenSource: false,
  };
}

export function detectReadmeLicense(readmeText) {
  if (typeof readmeText !== 'string' || readmeText.trim().length === 0) {
    return null;
  }

  const normalized = readmeText.replace(/\r\n/g, '\n');

  // 1. Dedicated ## License or ### License section
  const readmeLines = normalized.split('\n');
  let licenseHeadingIdx = -1;
  for (let i = 0; i < readmeLines.length; i += 1) {
    if (/^#{1,4}\s+licen[cs]e\b/i.test(readmeLines[i])) {
      licenseHeadingIdx = i;
      break;
    }
  }
  if (licenseHeadingIdx !== -1) {
    let sectionEnd = readmeLines.length;
    for (let i = licenseHeadingIdx + 1; i < readmeLines.length; i += 1) {
      if (/^#{1,4}\s+/.test(readmeLines[i])) {
        sectionEnd = i;
        break;
      }
    }
    const body = readmeLines.slice(licenseHeadingIdx + 1, sectionEnd).join('\n');
    const bodyLines = body
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    for (const line of bodyLines.slice(0, 5)) {
      // Strip markdown formatting and punctuation
      const stripped = line
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[*_`]/g, '')
        .replace(/\.+$/, '')
        .trim();
      const direct = normalizeSpdxId(stripped);
      if (direct) {
        return direct;
      }
      const licensedUnder = stripped.match(
        /(?:licensed\s+under|released\s+under|distributed\s+under|available\s+under)\s+(?:the\s+)?([A-Za-z0-9.+-]+(?:\s+[A-Za-z0-9.+-]+){0,4})/i,
      );
      if (licensedUnder) {
        const candidate = licensedUnder[1].replace(/\s+license$/i, '').trim();
        const parsed = normalizeSpdxId(candidate);
        if (parsed) {
          return parsed;
        }
      }
    }
    const fromBodyText = identifyLicenseFromText(body);
    if (fromBodyText !== 'unknown') {
      return fromBodyText;
    }
  }

  // 2. Inline declaration anywhere in README
  const inlineMatch = normalized.match(
    /(?:licensed\s+under|released\s+under)\s+(?:the\s+)?(Apache\s+License(?:,?\s+Version)?\s+2\.0|Apache[- ]2\.0|MIT|ISC|BSD[- ]3[- ]Clause|BSD[- ]2[- ]Clause|GPL[- ]3\.0(?:-or-later|-only)?|GPLv3|GPL[- ]2\.0(?:-or-later|-only)?|GPLv2|AGPL[- ]3\.0(?:-or-later|-only)?|MPL[- ]2\.0|CC[- ]BY[- ]SA[- ]4\.0|CC[- ]BY[- ]4\.0|CC0[- ]1\.0|Unlicense)\b/i,
  );
  if (inlineMatch) {
    const parsed = normalizeSpdxId(inlineMatch[1]);
    if (parsed) {
      return parsed;
    }
  }

  // 3. Shields.io license badge (e.g. img.shields.io/badge/license-MIT-blue)
  const badgeMatch = normalized.match(
    /shields\.io\/badge\/licen[cs]e-([A-Za-z0-9_.+-]+?)(?:-[a-z0-9]+)?(?:\.svg|\)|\s|$)/i,
  );
  if (badgeMatch) {
    const rawBadge = badgeMatch[1].replace(/--/g, '-').replace(/_/g, ' ');
    const parsed = normalizeSpdxId(rawBadge);
    if (parsed) {
      return parsed;
    }
  }

  return null;
}

function collectVendoredFileInventory(cloneDir, skillSourceDirs) {
  const exactPaths = new Set();
  const suffixPaths = new Set();
  const normalizedDirs = [];
  const realRoot = resolveRealPath(path.resolve(cloneDir));
  if (!realRoot) {
    return { exactPaths, suffixPaths, normalizedDirs };
  }

  for (const rawDir of skillSourceDirs) {
    const relDir = toPosixPath(rawDir);
    normalizedDirs.push(relDir);
    const fullDir = relDir ? path.join(cloneDir, relDir) : cloneDir;
    if (!isDirectory(fullDir, realRoot)) {
      continue;
    }
    function walk(currDir, relInsideSkill) {
      let entries;
      try {
        entries = fs.readdirSync(currDir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.name === '.git' || entry.name === 'node_modules') {
          continue;
        }
        const nextInside = relInsideSkill
          ? `${relInsideSkill}/${entry.name}`
          : entry.name;
        const nextRepoRel = relDir ? `${relDir}/${nextInside}` : nextInside;
        const full = path.join(currDir, entry.name);
        if (entry.isDirectory()) {
          exactPaths.add(nextRepoRel);
          suffixPaths.add(nextInside);
          walk(full, nextInside);
        } else if (entry.isFile()) {
          exactPaths.add(nextRepoRel);
          suffixPaths.add(nextInside);
        }
      }
    }
    walk(fullDir, '');
  }

  return { exactPaths, suffixPaths, normalizedDirs };
}

function extractBacktickedRepoPaths(sectionText) {
  const paths = [];
  const re = /`([^`\n]+)`/g;
  let match;
  while ((match = re.exec(sectionText)) !== null) {
    const raw = match[1].trim();
    if (!raw || /\s/.test(raw) || raw.includes('://')) {
      continue;
    }
    const clean = toPosixPath(raw);
    if (clean.includes('/') && !clean.startsWith('..')) {
      paths.push(clean);
    }
  }
  return paths;
}

function pathMatchesVendored(candidatePath, inventory) {
  if (inventory.exactPaths.has(candidatePath) || inventory.suffixPaths.has(candidatePath)) {
    return true;
  }
  for (const dir of inventory.normalizedDirs) {
    if (dir && (candidatePath === dir || candidatePath.startsWith(`${dir}/`))) {
      return true;
    }
  }
  // Check if stripping one leading repo directory (e.g. "skill/reference/ios.md" -> "reference/ios.md") matches a vendored file
  const slashIdx = candidatePath.indexOf('/');
  if (slashIdx > 0) {
    const withoutTop = candidatePath.slice(slashIdx + 1);
    if (inventory.suffixPaths.has(withoutTop)) {
      return true;
    }
  }
  return false;
}

function pathExistsOutsideVendored(candidatePath, cloneDir, inventory) {
  if (pathMatchesVendored(candidatePath, inventory)) {
    return false;
  }
  const full = path.resolve(cloneDir, candidatePath);
  const resolvedRoot = path.resolve(cloneDir);
  const realRoot = resolveRealPath(resolvedRoot);
  if (!realRoot || (full !== resolvedRoot && !full.startsWith(`${resolvedRoot}${path.sep}`))) {
    return false;
  }
  if (isFile(full, realRoot) || isDirectory(full, realRoot)) {
    return true;
  }
  // Also check top-level directory segment (e.g. "extension/fonts/" -> "extension")
  const topSeg = candidatePath.split('/')[0];
  if (topSeg) {
    const topFull = path.join(resolvedRoot, topSeg);
    if (
      isDirectory(topFull, realRoot) &&
      !inventory.normalizedDirs.some((d) => d === topSeg || d.startsWith(`${topSeg}/`))
    ) {
      return true;
    }
  }
  return false;
}

export function filterRelevantNoticeContent(
  noticeText,
  cloneDir,
  skillSourceDirs = [],
) {
  if (typeof noticeText !== 'string' || noticeText.trim().length === 0) {
    return '';
  }
  const normalized = noticeText.replace(/\r\n/g, '\n').trim();
  if (!Array.isArray(skillSourceDirs) || skillSourceDirs.length === 0) {
    return normalized;
  }
  // If vendoring from repo root (""), everything in the repo may be relevant
  if (skillSourceDirs.some((d) => toPosixPath(d) === '')) {
    return normalized;
  }

  const lines = normalized.split('\n');
  const headingIndices = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (/^##\s+/.test(lines[i])) {
      headingIndices.push(i);
    }
  }
  if (headingIndices.length < 2) {
    return normalized;
  }

  const inventory = collectVendoredFileInventory(cloneDir, skillSourceDirs);
  const intro = lines.slice(0, headingIndices[0]).join('\n').trim();
  const keptSections = [];

  for (let s = 0; s < headingIndices.length; s += 1) {
    const start = headingIndices[s];
    const end = s + 1 < headingIndices.length ? headingIndices[s + 1] : lines.length;
    const sectionText = lines.slice(start, end).join('\n').trim();
    const mentionedPaths = extractBacktickedRepoPaths(sectionText);

    if (mentionedPaths.length === 0) {
      keptSections.push(sectionText);
      continue;
    }

    const matchesAnyVendored = mentionedPaths.some((p) =>
      pathMatchesVendored(p, inventory),
    );
    const hasOnlyNonVendoredRepoPaths =
      !matchesAnyVendored &&
      mentionedPaths.some((p) => pathExistsOutsideVendored(p, cloneDir, inventory));

    if (!hasOnlyNonVendoredRepoPaths) {
      keptSections.push(sectionText);
    }
  }

  if (keptSections.length === 0) {
    return normalized;
  }

  return intro.length > 0
    ? `${intro}\n\n${keptSections.join('\n\n')}`
    : keptSections.join('\n\n');
}

function findPackLocalFile(cloneDir, skillSourceDirs, regex, rankFn, realRoot = null) {
  const resolvedRoot = path.resolve(cloneDir);
  const effectiveRealRoot = realRoot ?? resolveRealPath(resolvedRoot);
  if (!effectiveRealRoot) {
    return null;
  }
  const candidateRelPaths = new Set();

  for (const rawDir of skillSourceDirs) {
    const relDir = toPosixPath(rawDir);
    if (!relDir) {
      continue;
    }
    let currentRel = relDir;
    while (currentRel && currentRel !== '.') {
      const fullDir = path.join(resolvedRoot, currentRel);
      const found = findBestMatchingFileInDir(
        fullDir,
        regex,
        rankFn,
        effectiveRealRoot,
      );
      if (found) {
        candidateRelPaths.add(`${currentRel}/${found}`);
        break;
      }
      const parent = path.posix.dirname(currentRel);
      if (parent === currentRel || parent === '.') {
        break;
      }
      currentRel = parent;
    }
  }

  if (candidateRelPaths.size === 1) {
    return [...candidateRelPaths][0];
  }
  return null;
}

function collectPackFileMap(cloneDir, skillSourceDirs, regex, rankFn, realRoot = null) {
  const resolvedRoot = path.resolve(cloneDir);
  const effectiveRealRoot = realRoot ?? resolveRealPath(resolvedRoot);
  if (!effectiveRealRoot) {
    return {
      candidateRelPaths: [],
      skillToFile: new Map(),
    };
  }
  const rootFile = findBestMatchingFileInDir(
    resolvedRoot,
    regex,
    rankFn,
    effectiveRealRoot,
  );
  const skillToFile = new Map();
  if (skillSourceDirs.length === 0) {
    return {
      candidateRelPaths: rootFile ? [rootFile] : [],
      skillToFile,
    };
  }

  const candidateRelPaths = new Set();
  for (const rawDir of skillSourceDirs) {
    const relDir = toPosixPath(rawDir);
    if (!relDir) {
      if (rootFile) {
        candidateRelPaths.add(rootFile);
        skillToFile.set('', rootFile);
      }
      continue;
    }
    let foundLocal = null;
    let currentRel = relDir;
    while (currentRel && currentRel !== '.') {
      const fullDir = path.join(resolvedRoot, currentRel);
      const found = findBestMatchingFileInDir(
        fullDir,
        regex,
        rankFn,
        effectiveRealRoot,
      );
      if (found) {
        foundLocal = `${currentRel}/${found}`;
        break;
      }
      const parent = path.posix.dirname(currentRel);
      if (parent === currentRel || parent === '.') {
        break;
      }
      currentRel = parent;
    }
    if (foundLocal) {
      candidateRelPaths.add(foundLocal);
      skillToFile.set(relDir, foundLocal);
    } else if (rootFile) {
      candidateRelPaths.add(rootFile);
      skillToFile.set(relDir, rootFile);
    }
  }

  return {
    candidateRelPaths: [...candidateRelPaths].sort(lexCompare),
    skillToFile,
  };
}

function licenseRestrictivenessRank(spdx) {
  if (spdx === 'proprietary') return 6;
  const family = classifyLicenseFamily(spdx);
  if (family === 'non-commercial') return 5;
  if (family === 'non-oss') {
    return spdx === 'unknown' || spdx === 'unlicensed' ? 2 : 6;
  }
  if (family === 'strong-copyleft') return 4;
  if (family === 'share-alike') return 3;
  if (family === 'weak-copyleft') return 1;
  return 0;
}

export function inspectUpstreamPackLicense(cloneDir, options = {}) {
  const resolvedRoot = path.resolve(cloneDir);
  const realRoot = resolveRealPath(resolvedRoot);
  const skillSourceDirs = Array.isArray(options.skillSourceDirs)
    ? options.skillSourceDirs.map(toPosixPath)
    : [];

  // 1. Collect every LICENSE* / COPYING* and NOTICE* file covering kept skills (staying inside realRoot)
  const { candidateRelPaths: licenseCandidates, skillToFile: skillToLicense } =
    collectPackFileMap(
      resolvedRoot,
      skillSourceDirs,
      LICENSE_FILE_RE,
      licenseFileRank,
      realRoot,
    );
  const { candidateRelPaths: noticeCandidates, skillToFile: skillToNotice } =
    collectPackFileMap(
      resolvedRoot,
      skillSourceDirs,
      NOTICE_FILE_RE,
      noticeFileRank,
      realRoot,
    );

  // 2. Evaluate NOTICE* candidates, ignoring empty/whitespace-only files and preserving distinct multi-skill notices
  const noticeByRelPath = new Map();
  const evaluatedNotices = [];
  for (const relPath of noticeCandidates) {
    const rawNoticeText = readTextIfExists(
      path.join(resolvedRoot, relPath),
      realRoot,
    );
    if (rawNoticeText === null) {
      continue;
    }
    const coveredSkills = [];
    for (const [skillRelDir, coveredNoticePath] of skillToNotice.entries()) {
      if (coveredNoticePath === relPath && skillRelDir) {
        coveredSkills.push(skillRelDir);
      }
    }
    const filtered = filterRelevantNoticeContent(
      rawNoticeText,
      resolvedRoot,
      coveredSkills.length > 0 ? coveredSkills : skillSourceDirs,
    );
    const trimmedNotice = typeof filtered === 'string' ? filtered.trim() : '';
    if (trimmedNotice.length === 0) {
      continue;
    }
    const noticeObj = { relPath, noticeText: trimmedNotice };
    noticeByRelPath.set(relPath, noticeObj);
    evaluatedNotices.push(noticeObj);
  }

  let noticeRelPath = null;
  let noticeText = null;
  if (evaluatedNotices.length > 0) {
    const distinctNotices = [];
    const seenNoticeTexts = new Set();
    for (const n of evaluatedNotices) {
      if (!seenNoticeTexts.has(n.noticeText)) {
        seenNoticeTexts.add(n.noticeText);
        distinctNotices.push(n);
      }
    }
    noticeRelPath = distinctNotices[0].relPath;
    noticeText =
      distinctNotices.length === 1
        ? distinctNotices[0].noticeText
        : distinctNotices
            .map((n) => `=== ${n.relPath} ===\n\n${n.noticeText}`)
            .join('\n\n');
  }

  let licenseRelPath = null;
  let spdx = 'unknown';
  let copyright = null;
  let licenseText = null;
  let hasNonEmptyLicenseFile = false;
  const perSkillLicenses = new Map();

  if (licenseCandidates.length > 0) {
    const evaluatedCandidates = [];
    const byRelPath = new Map();
    for (const relPath of licenseCandidates) {
      const dirRel = path.posix.dirname(relPath);
      const fullDir =
        dirRel === '.' ? resolvedRoot : path.join(resolvedRoot, dirRel);
      const dirMatches = findMatchingFilesInDir(
        fullDir,
        LICENSE_FILE_RE,
        licenseFileRank,
        realRoot,
      );
      const groupRelPaths =
        dirMatches.length > 0
          ? dirMatches.map((name) =>
              dirRel === '.' ? name : `${dirRel}/${name}`,
            )
          : [relPath];

      const groupEntries = [];
      for (const memberRelPath of groupRelPaths) {
        const rawLicenseText = readTextIfExists(
          path.join(resolvedRoot, memberRelPath),
          realRoot,
        );
        if (rawLicenseText === null) {
          continue;
        }
        const trimmedText = rawLicenseText.replace(/\r\n/g, '\n').trim();
        if (trimmedText.length === 0) {
          continue;
        }
        hasNonEmptyLicenseFile = true;
        let memberSpdx = identifyLicenseFromText(trimmedText);
        if (
          /^(?:GPL|LGPL|AGPL)-(?:2\.0|2\.1|3\.0)-only$/.test(memberSpdx) &&
          (!memberRelPath.includes('/') || licenseCandidates.length === 1)
        ) {
          const expectedOrLater = memberSpdx.replace(/-only$/, '-or-later');
          const manifestResult = resolveManifestLicense(resolvedRoot, {}, realRoot);
          if (manifestResult && manifestResult.spdx === expectedOrLater) {
            memberSpdx = expectedOrLater;
          }
        }
        groupEntries.push({
          relPath: memberRelPath,
          spdx: memberSpdx,
          copyright: extractCopyrightLines(trimmedText),
          licenseText: trimmedText,
        });
      }

      if (groupEntries.length === 0) {
        continue;
      }

      let candidateObj;
      if (groupEntries.length === 1) {
        const single = groupEntries[0];
        candidateObj = {
          relPath: single.relPath,
          spdx: single.spdx,
          rank: licenseRestrictivenessRank(single.spdx),
          copyright: single.copyright,
          licenseText: single.licenseText,
          licenseFiles: [{ relPath: single.relPath, text: single.licenseText }],
        };
      } else {
        const distinctSpdx = [
          ...new Set(groupEntries.map((entry) => entry.spdx)),
        ].sort(lexCompare);
        const hasUnresolvedOrProprietary = distinctSpdx.some(
          (id) =>
            !id ||
            id === 'unknown' ||
            id === 'unlicensed' ||
            id === 'proprietary',
        );
        let combinedSpdx;
        if (hasUnresolvedOrProprietary) {
          const rankedEntries = [...groupEntries].sort((a, b) => {
            const rankA = licenseRestrictivenessRank(a.spdx);
            const rankB = licenseRestrictivenessRank(b.spdx);
            if (rankA !== rankB) {
              return rankA > rankB ? -1 : 1;
            }
            return lexCompare(a.relPath, b.relPath);
          });
          combinedSpdx = rankedEntries[0].spdx;
        } else {
          const hasScopedOrContent =
            distinctSpdx.some((id) => isCreativeCommonsContentSpdx(id)) ||
            groupEntries.some((entry) =>
              ANY_SCOPED_LICENSE_RE.test(path.posix.basename(entry.relPath)),
            );
          const combinator = hasScopedOrContent ? ' AND ' : ' OR ';
          combinedSpdx = distinctSpdx
            .map((id) =>
              hasScopedOrContent && splitTopLevelSpdx(id, 'OR').length > 1
                ? `(${id})`
                : id,
            )
            .join(combinator);
        }
        const distinctTexts = [];
        const seenGroupTexts = new Set();
        const groupCopyrights = [];
        const seenGroupCopyrights = new Set();
        for (const entry of [...groupEntries].sort((a, b) =>
          lexCompare(a.relPath, b.relPath),
        )) {
          if (!seenGroupTexts.has(entry.licenseText)) {
            seenGroupTexts.add(entry.licenseText);
            distinctTexts.push(entry);
          }
          if (entry.copyright) {
            for (const part of entry.copyright.split(/;\s*/)) {
              const key = part.toLowerCase();
              if (part && !seenGroupCopyrights.has(key)) {
                seenGroupCopyrights.add(key);
                groupCopyrights.push(part);
              }
            }
          }
        }
        candidateObj = {
          relPath,
          spdx: combinedSpdx,
          rank: licenseRestrictivenessRank(combinedSpdx),
          copyright:
            groupCopyrights.length > 0 ? groupCopyrights.join('; ') : null,
          licenseText:
            distinctTexts.length === 1
              ? distinctTexts[0].licenseText
              : distinctTexts
                  .map((entry) => `=== ${entry.relPath} (${entry.spdx}) ===\n\n${entry.licenseText}`)
                  .join('\n\n'),
          licenseFiles: distinctTexts.map((entry) => ({
            relPath: entry.relPath,
            text: entry.licenseText,
          })),
        };
      }
      evaluatedCandidates.push(candidateObj);
      byRelPath.set(relPath, candidateObj);
    }

    for (const [skillRelDir, coveredRelPath] of skillToLicense.entries()) {
      const cov = byRelPath.get(coveredRelPath);
      const skillNoticePath = skillToNotice.get(skillRelDir) ?? null;
      const skillNoticeObj = skillNoticePath
        ? noticeByRelPath.get(skillNoticePath) ?? null
        : null;
      if (cov) {
        perSkillLicenses.set(skillRelDir, {
          license: {
            spdx: cov.spdx,
            licenseFile: cov.relPath,
            noticeFile: skillNoticeObj ? skillNoticeObj.relPath : null,
            copyright: cov.copyright,
          },
          licenseText: cov.licenseText,
          licenseFiles: cov.licenseFiles,
          noticeText: skillNoticeObj ? skillNoticeObj.noticeText : null,
        });
      }
    }

    if (evaluatedCandidates.length > 0) {
      evaluatedCandidates.sort((a, b) => {
        if (a.rank !== b.rank) {
          return a.rank > b.rank ? -1 : 1;
        }
        return lexCompare(a.relPath, b.relPath);
      });
      let chosen = evaluatedCandidates[0];
      const uniqueTexts = new Set(evaluatedCandidates.map((c) => c.licenseText));

      if (uniqueTexts.size === 1) {
        if (evaluatedCandidates.length > 1) {
          const rootLicense = findBestMatchingFileInDir(
            resolvedRoot,
            LICENSE_FILE_RE,
            licenseFileRank,
            realRoot,
          );
          if (rootLicense) {
            const rawRoot = readTextIfExists(
              path.join(resolvedRoot, rootLicense),
              realRoot,
            );
            if (rawRoot !== null) {
              const trimmedRoot = rawRoot.replace(/\r\n/g, '\n').trim();
              if (trimmedRoot === chosen.licenseText) {
                chosen = {
                  ...chosen,
                  relPath: rootLicense,
                };
              }
            }
          }
        }
        licenseRelPath = chosen.relPath;
        spdx = chosen.spdx;
        copyright = chosen.copyright;
        licenseText = chosen.licenseText;
      } else {
        // Preserve every distinct license text and copyright across mixed skills, combining distinct known OSS licenses with AND
        licenseRelPath = chosen.relPath;
        const distinctSpdx = [...new Set(evaluatedCandidates.map((c) => c.spdx))].sort(
          lexCompare,
        );
        if (
          distinctSpdx.length > 1 &&
          !distinctSpdx.includes('proprietary') &&
          !distinctSpdx.includes('unknown') &&
          !distinctSpdx.includes('unlicensed')
        ) {
          spdx = distinctSpdx
            .map((id) =>
              splitTopLevelSpdx(id, 'OR').length > 1 ? `(${id})` : id,
            )
            .join(' AND ');
        } else {
          spdx = chosen.spdx;
        }
        const distinctByText = [];
        const seenTexts = new Set();
        const copyrightList = [];
        const seenCopyrights = new Set();
        for (const candidate of [...evaluatedCandidates].sort((a, b) =>
          lexCompare(a.relPath, b.relPath),
        )) {
          if (!seenTexts.has(candidate.licenseText)) {
            seenTexts.add(candidate.licenseText);
            distinctByText.push(candidate);
          }
          if (candidate.copyright) {
            for (const part of candidate.copyright.split(/;\s*/)) {
              const key = part.toLowerCase();
              if (part && !seenCopyrights.has(key)) {
                seenCopyrights.add(key);
                copyrightList.push(part);
              }
            }
          }
        }
        copyright = copyrightList.length > 0 ? copyrightList.join('; ') : null;
        licenseText = distinctByText
          .map((c) => `=== ${c.relPath} (${c.spdx}) ===\n\n${c.licenseText}`)
          .join('\n\n');
      }
    }
  }

  const finalUncoveredSkillDirs = skillSourceDirs
    .filter((dir) => !perSkillLicenses.has(dir))
    .sort(lexCompare);

  for (const [skillRelDir, skillNoticePath] of skillToNotice.entries()) {
    if (perSkillLicenses.has(skillRelDir)) {
      continue;
    }
    const skillNoticeObj = noticeByRelPath.get(skillNoticePath) ?? null;
    if (skillNoticeObj) {
      perSkillLicenses.set(skillRelDir, {
        license: {
          spdx: 'unknown',
          licenseFile: null,
          noticeFile: skillNoticeObj.relPath,
          copyright: null,
        },
        licenseText: null,
        licenseFiles: [],
        noticeText: skillNoticeObj.noticeText,
      });
    }
  }

  // 3. Fallback to README* then manifests ONLY when no non-empty license file was found
  if (!hasNonEmptyLicenseFile && spdx === 'unknown') {
    const readmeCandidates = [];
    const localReadme = findPackLocalFile(
      resolvedRoot,
      skillSourceDirs,
      README_FILE_RE,
      () => 0,
      realRoot,
    );
    if (localReadme) {
      readmeCandidates.push(localReadme);
    }
    const rootReadme = findBestMatchingFileInDir(
      resolvedRoot,
      README_FILE_RE,
      () => 0,
      realRoot,
    );
    if (rootReadme && !readmeCandidates.includes(rootReadme)) {
      readmeCandidates.push(rootReadme);
    }

    for (const relReadme of readmeCandidates) {
      const readmeText = readTextIfExists(
        path.join(resolvedRoot, relReadme),
        realRoot,
      );
      const detected = detectReadmeLicense(readmeText);
      if (detected) {
        spdx = detected;
        break;
      }
    }
  }

  if (!hasNonEmptyLicenseFile && spdx === 'unknown') {
    const manifestFallback = detectRepoLicense(resolvedRoot);
    if (
      manifestFallback.spdx &&
      manifestFallback.spdx !== 'unlicensed' &&
      manifestFallback.spdx !== 'unknown'
    ) {
      spdx = manifestFallback.spdx;
    }
  }

  return {
    metadata: {
      spdx,
      licenseFile: licenseRelPath ?? null,
      noticeFile: noticeRelPath ?? null,
      copyright,
      ...(hasNonEmptyLicenseFile && finalUncoveredSkillDirs.length > 0
        ? { uncoveredSkills: finalUncoveredSkillDirs }
        : {}),
    },
    licenseText,
    noticeText,
    perSkillLicenses,
    uncoveredSkillDirs: finalUncoveredSkillDirs,
  };
}

export function evaluateLicenseCompatibility(hostLicense, packLicense, packSource = 'pack') {
  const safeHost = hostLicense ?? { spdx: 'unlicensed', source: 'none', isOpenSource: false };
  const hostSpdx = safeHost.spdx ?? 'unlicensed';
  const hostIsOss = Boolean(safeHost.isOpenSource);
  const hostFamily = classifyLicenseFamily(hostSpdx);

  const packSpdx = packLicense?.spdx ?? 'unknown';
  const packFamily = classifyLicenseFamily(packSpdx);
  const hasLicenseFile =
    typeof packLicense?.licenseFile === 'string'
      ? packLicense.licenseFile.trim().length > 0
      : packLicense?.hasLicenseFile === true;
  const hasNoticeFile =
    typeof packLicense?.noticeFile === 'string'
      ? packLicense.noticeFile.trim().length > 0
      : packLicense?.hasNoticeFile === true;

  // 1. Incompatible copyleft, ShareAlike, or non-commercial licenses
  if (
    packFamily === 'share-alike' ||
    packFamily === 'strong-copyleft' ||
    packFamily === 'non-commercial'
  ) {
    if (hostFamily === 'permissive') {
      return {
        status: 'incompatible',
        severity: 'high',
        code:
          packFamily === 'non-commercial'
            ? 'non-commercial-in-permissive'
            : 'copyleft-in-permissive',
        message: `${packSource} is licensed under ${packSpdx}, which conflicts with this repository's permissive ${hostSpdx} license. reporig modifies vendored SKILL.md frontmatter (metadata.internal: true), creating an adaptation under ${packSpdx} terms.`,
      };
    }

    if (hostIsOss && packFamily === 'non-commercial') {
      return {
        status: 'incompatible',
        severity: 'high',
        code: 'non-commercial-in-oss',
        message: `${packSource} uses a non-commercial license (${packSpdx}), which conflicts with open-source distribution under ${hostSpdx}.`,
      };
    }

    if (
      hostIsOss &&
      packFamily === 'share-alike' &&
      hostSpdx !== packSpdx &&
      !hostSpdx.startsWith('GPL-3.0')
    ) {
      return {
        status: 'incompatible',
        severity: 'high',
        code: 'sharealike-mismatch',
        message: `${packSource} uses ${packSpdx}, which conflicts with ${hostSpdx} when reporig modifies vendored SKILL.md frontmatter (metadata.internal: true).`,
      };
    }

    if (hostFamily === 'weak-copyleft' && packFamily === 'strong-copyleft') {
      return {
        status: 'incompatible',
        severity: 'high',
        code: 'strong-copyleft-in-weak-copyleft',
        message: `${packSource} is licensed under strong copyleft ${packSpdx}, which conflicts with this repository's weak-copyleft ${hostSpdx} license when reporig modifies vendored SKILL.md frontmatter (metadata.internal: true).`,
      };
    }

    if (hostFamily === 'share-alike' && packFamily === 'strong-copyleft') {
      return {
        status: 'incompatible',
        severity: 'high',
        code: 'strong-copyleft-in-sharealike',
        message: `${packSource} is licensed under strong copyleft ${packSpdx}, which conflicts with this repository's ShareAlike ${hostSpdx} license when reporig modifies vendored SKILL.md frontmatter (metadata.internal: true).`,
      };
    }

    if (!hostIsOss) {
      return {
        status: 'warning',
        severity: 'medium',
        code:
          packFamily === 'non-commercial'
            ? 'non-commercial-in-proprietary'
            : 'copyleft-in-proprietary',
        message: `${packSource} is licensed under ${packSpdx}. reporig modifies vendored SKILL.md frontmatter (metadata.internal: true), which triggers ShareAlike, copyleft, or non-commercial obligations if this repository is distributed externally.`,
      };
    }
  }

  // 1b. Cross-version GNU/Apache-2.0 conflicts (e.g. Apache-2.0, LGPL-3.0, GPL-3.0, AGPL-3.0 in GPL-2.0-only or LGPL-2.1-only; GPL-2.0-only in GPL-3.0/AGPL-3.0)
  if (hostIsOss && hostSpdx !== packSpdx) {
    const hostAndParts = splitTopLevelSpdx(hostSpdx, 'AND').map(
      stripOuterSpdxParens,
    );
    const packAndParts = splitTopLevelSpdx(packSpdx, 'AND').map(
      stripOuterSpdxParens,
    );
    const hostHasGpl2Only = hostAndParts.some(
      (part) => part === 'GPL-2.0-only' || part === 'LGPL-2.1-only',
    );
    const hostHasGpl3OrAgpl = hostAndParts.some(
      (part) => part.startsWith('GPL-3.0') || part.startsWith('AGPL-3.0'),
    );
    const packRequiresGpl2Incompatible = packAndParts.some((part) => {
      const orAlts = splitTopLevelSpdx(part, 'OR').map(stripOuterSpdxParens);
      return (
        orAlts.length > 0 &&
        orAlts.every(
          (alt) =>
            alt === 'Apache-2.0' ||
            alt.startsWith('LGPL-3.0') ||
            alt.startsWith('GPL-3.0') ||
            alt.startsWith('AGPL-3.0'),
        )
      );
    });
    const packRequiresGpl2Only = packAndParts.some((part) => {
      const orAlts = splitTopLevelSpdx(part, 'OR').map(stripOuterSpdxParens);
      return orAlts.length > 0 && orAlts.every((alt) => alt === 'GPL-2.0-only');
    });
    if (
      (hostHasGpl2Only && packRequiresGpl2Incompatible) ||
      (hostHasGpl3OrAgpl && packRequiresGpl2Only)
    ) {
      return {
        status: 'incompatible',
        severity: 'high',
        code: 'copyleft-version-conflict',
        message: `${packSource} uses ${packSpdx}, which is incompatible with ${hostSpdx}.`,
      };
    }
  }

  // 2. Proprietary, partial, missing, or ambiguous license checks
  if (
    packFamily === 'non-oss' &&
    packSpdx !== 'unknown' &&
    packSpdx !== 'unlicensed'
  ) {
    if (hostIsOss) {
      return {
        status: 'incompatible',
        severity: 'high',
        code: 'proprietary-in-oss',
        message: `${packSource} uses a proprietary or non-open-source license (${packSpdx}), which conflicts with open-source redistribution under ${hostSpdx}.`,
      };
    }
    return {
      status: 'warning',
      severity: 'medium',
      code: 'proprietary-pack-license',
      message: `${packSource} is marked ${packSpdx} with no open-source redistribution grant; verify permission before vendoring or redistributing.`,
    };
  }

  const uncoveredSkills = Array.isArray(packLicense?.uncoveredSkills)
    ? packLicense.uncoveredSkills.filter(
        (s) => typeof s === 'string' && s.trim().length > 0,
      )
    : [];
  if (uncoveredSkills.length > 0) {
    return {
      status: 'warning',
      severity: hostIsOss ? 'medium' : 'low',
      code: 'partial-license-coverage',
      message: `${packSource} has vendored skills with no covering upstream LICENSE (${uncoveredSkills.join(', ')}); all rights are reserved by default on uncovered files.`,
    };
  }

  if (packSpdx === 'unknown' || packSpdx === 'unlicensed') {
    const licenseFileName =
      typeof packLicense?.licenseFile === 'string' &&
      packLicense.licenseFile.trim().length > 0
        ? packLicense.licenseFile.trim()
        : null;
    return {
      status: 'warning',
      severity: hostIsOss ? 'medium' : 'low',
      code: 'missing-license',
      message: hasLicenseFile
        ? `${packSource} has an upstream ${licenseFileName ?? 'LICENSE'} file whose license could not be identified; review it manually.`
        : `${packSource} has no upstream LICENSE file and no detectable license declaration (all rights reserved by default under copyright law).`,
    };
  }

  if (!hasLicenseFile) {
    return {
      status: 'warning',
      severity: hostIsOss ? 'low' : 'info',
      code: 'readme-only-license',
      message: `${packSource} declares ${packSpdx} in README.md or package metadata only without a root LICENSE file; verify upstream redistribution terms.`,
    };
  }

  // 3. Permissive attribution notices in OSS hosts
  if (hostIsOss && packFamily === 'permissive') {
    const permissiveParts = splitTopLevelSpdx(packSpdx, 'AND').map(
      stripOuterSpdxParens,
    );
    if (permissiveParts.includes('Apache-2.0')) {
      const noticeClause = hasNoticeFile
        ? 'preserve upstream NOTICE attributions, '
        : '';
      return {
        status: 'notice',
        severity: 'info',
        code: 'apache-attribution',
        message: `${packSource} is ${packSpdx}: retain its LICENSE text, ${noticeClause}and disclose reporig's SKILL.md frontmatter modification (metadata.internal: true).`,
      };
    }
    if (
      permissiveParts.some((part) => {
        const orAlts = splitTopLevelSpdx(part, 'OR').map(stripOuterSpdxParens);
        return (
          orAlts.length > 0 &&
          orAlts.every(
            (alt) =>
              alt === 'MIT' ||
              alt === 'ISC' ||
              alt.startsWith('BSD-') ||
              alt === 'Apache-2.0',
          )
        );
      })
    ) {
      return {
        status: 'notice',
        severity: 'info',
        code: 'permissive-attribution',
        message: `${packSource} is ${packSpdx}: preserve its copyright and permission notice when redistributing vendored skills.`,
      };
    }
  }

  return {
    status: 'compatible',
    severity: 'info',
    code: 'compatible',
    message: `${packSource} (${packSpdx}) is compatible with ${hostSpdx}.`,
  };
}

export function isPackCompatibleForDefault(hostLicense, packOrCatalogEntry) {
  const packLicense = packOrCatalogEntry?.license ?? null;
  if (!packLicense) {
    return true;
  }
  const result = evaluateLicenseCompatibility(
    hostLicense,
    packLicense,
    packOrCatalogEntry.source ?? 'pack',
  );
  return result.status !== 'incompatible';
}

export function evaluateCatalogCompatibility(hostLicense, curatedSpines, curatedSkills) {
  const advisories = [];
  const allEntries = [
    ...Object.values(curatedSpines ?? {}),
    ...Object.values(curatedSkills ?? {}),
    {
      source: 'timothyjordan/reporig',
      license: REPORIG_SELF_LICENSE,
    },
  ];

  for (const entry of allEntries) {
    if (!entry?.source || !entry?.license) {
      continue;
    }
    const evalResult = evaluateLicenseCompatibility(
      hostLicense,
      entry.license,
      entry.source,
    );
    if (evalResult.status === 'incompatible' || evalResult.status === 'warning') {
      advisories.push({
        source: entry.source,
        spdx: entry.license.spdx,
        status: evalResult.status,
        severity: evalResult.severity,
        code: evalResult.code,
        message: evalResult.message,
        excludeFromDefaults: evalResult.status === 'incompatible',
      });
    }
  }

  advisories.sort((a, b) => lexCompare(a.source, b.source));
  return advisories;
}

function chooseSafeFence(text) {
  let maxTicks = 2;
  const matches = String(text ?? '').match(/`+/g) ?? [];
  for (const m of matches) {
    if (m.length > maxTicks) {
      maxTicks = m.length;
    }
  }
  return '`'.repeat(maxTicks + 1);
}

export function formatShortSha(commitSha) {
  if (typeof commitSha !== 'string' || commitSha.trim().length === 0) {
    return 'unknown';
  }
  return commitSha.trim().toLowerCase().slice(0, 7);
}

export function formatLicenseTableLabel(license) {
  const spdx = license?.spdx ?? 'unknown';
  const uncovered = Array.isArray(license?.uncoveredSkills)
    ? license.uncoveredSkills.filter(
        (s) => typeof s === 'string' && s.trim().length > 0,
      )
    : [];
  if (uncovered.length > 0) {
    return `${spdx} (partial; uncovered: ${uncovered.join(', ')})`;
  }
  const hasFile =
    typeof license?.licenseFile === 'string' &&
    license.licenseFile.trim().length > 0;
  if (!hasFile && spdx !== 'unknown' && spdx !== 'unlicensed') {
    return `${spdx} (README only)`;
  }
  return spdx;
}

export function renderThirdPartyNotices({ entries = [] } = {}) {
  const sorted = [...entries]
    .filter((entry) => entry && typeof entry.source === 'string' && entry.source.trim().length > 0)
    .sort((a, b) => lexCompare(a.source, b.source));

  const lines = [
    THIRD_PARTY_NOTICES_MARKER,
    '',
    '# Third-Party Notices',
    '',
    'This repository vendors third-party agent skills under `.agents/skills/` using `reporig`.',
    '',
    '## Modification Disclosure',
    '',
    'When vendoring skills into `.agents/skills/`, `reporig` modifies each vendored `SKILL.md` YAML frontmatter to add `metadata.internal: true` so `npx skills add` does not re-export vendored skills as published skills of this repository. All other upstream skill files are copied verbatim (with optional directory prefixing only on name collisions).',
    '',
    '## Vendored Skill Packs',
    '',
    '| Pack | Pinned SHA | Vendored Skills | License |',
    '|---|---|---|---|',
  ];

  for (const entry of sorted) {
    const shortSha = formatShortSha(entry.commitSha);
    const dirs = Array.isArray(entry.installedDirs) && entry.installedDirs.length > 0
      ? [...entry.installedDirs].sort(lexCompare).map((d) => `\`${d}\``).join(', ')
      : '_none_';
    const licenseLabel = formatLicenseTableLabel(entry.license);
    lines.push(`| \`${entry.source}\` | \`${shortSha}\` | ${dirs} | ${licenseLabel} |`);
  }

  for (const entry of sorted) {
    const license = entry.license ?? {
      spdx: 'unknown',
      licenseFile: null,
      noticeFile: null,
      copyright: null,
    };
    const licenseLabel = formatLicenseTableLabel(license);
    const shortSha = formatShortSha(entry.commitSha);

    lines.push('', `## ${entry.source}`, '');
    if (entry.url) {
      lines.push(`* **Source:** \`${entry.url}\``);
    }
    lines.push(`* **Pinned commit:** \`${entry.commitSha ? entry.commitSha.trim().toLowerCase() : shortSha}\``);
    lines.push(`* **License:** ${licenseLabel}`);
    if (license.copyright) {
      lines.push(`* **Copyright:** ${license.copyright}`);
    }
    if (license.licenseFile) {
      lines.push(`* **Upstream license file:** \`${license.licenseFile}\``);
    } else if (license.spdx && license.spdx !== 'unknown' && license.spdx !== 'unlicensed') {
      lines.push('* **Upstream license file:** None found (declared in README.md or package metadata only)');
    } else {
      lines.push('* **Upstream license file:** None found (upstream license unknown)');
    }

    if (typeof entry.licenseText === 'string' && entry.licenseText.trim().length > 0) {
      const cleanLicenseText = entry.licenseText.replace(/\r\n/g, '\n').trim();
      const fence = chooseSafeFence(cleanLicenseText);
      lines.push('', `${fence}text`, cleanLicenseText, fence);
    }

    if (typeof entry.noticeText === 'string' && entry.noticeText.trim().length > 0) {
      const cleanNoticeText = entry.noticeText.replace(/\r\n/g, '\n').trim();
      const noticeHeading = license.noticeFile
        ? `### Upstream NOTICE (${license.noticeFile})`
        : '### Upstream NOTICE';
      const fence = chooseSafeFence(cleanNoticeText);
      lines.push('', noticeHeading, '', `${fence}text`, cleanNoticeText, fence);
    }
  }

  lines.push('');
  return lines.join('\n');
}

function extractFirstCodeBlock(sectionText) {
  const match = sectionText.match(/^(`{3,})[^\n]*\n([\s\S]*?)\n\1(?:\n|$)/m);
  if (!match) {
    return null;
  }
  return match[2].trim();
}

export function parseThirdPartyNoticesFile(content) {
  if (typeof content !== 'string') {
    return {
      isManaged: false,
      hasModificationDisclosure: false,
      summaryRows: new Map(),
      packSections: new Map(),
    };
  }

  const normalized = content.replace(/\r\n/g, '\n');
  const isManaged = normalized.includes(THIRD_PARTY_NOTICES_MARKER);
  const hasModificationDisclosure =
    normalized.includes('metadata.internal: true') &&
    /##\s+Modification Disclosure/i.test(normalized);

  const summaryRows = new Map();
  const tableSectionMatch = normalized.match(
    /##\s+Vendored Skill Packs\n+([\s\S]*?)(?=\n##\s+|$)/,
  );
  if (tableSectionMatch) {
    for (const rawLine of tableSectionMatch[1].split('\n')) {
      const line = rawLine.trim();
      if (!line.startsWith('|') || line.startsWith('|---') || line.startsWith('| Pack |')) {
        continue;
      }
      const cols = line
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      if (cols.length < 4) {
        continue;
      }
      const source = cols[0].replace(/^`|`$/g, '');
      const shortSha = cols[1].replace(/^`|`$/g, '');
      const dirsCol = cols[2];
      const installedDirs =
        dirsCol === '_none_'
          ? []
          : dirsCol
              .split(',')
              .map((d) => d.trim().replace(/^`|`$/g, ''))
              .filter(Boolean)
              .sort(lexCompare);
      const licenseLabel = cols[3];
      if (source) {
        summaryRows.set(source, { shortSha, installedDirs, licenseLabel });
      }
    }
  }

  const packSections = new Map();
  const lines = normalized.split('\n');
  const headingIndices = [];
  let openFenceLen = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (openFenceLen > 0) {
      const closeMatch = line.match(/^(`{3,})\s*$/);
      if (closeMatch && closeMatch[1].length >= openFenceLen) {
        openFenceLen = 0;
      }
      continue;
    }
    const openMatch = line.match(/^(`{3,})(.*)$/);
    if (openMatch && !openMatch[2].includes('`')) {
      openFenceLen = openMatch[1].length;
      continue;
    }
    if (/^##\s+/.test(line)) {
      headingIndices.push(i);
    }
  }

  for (let idx = 0; idx < headingIndices.length; idx += 1) {
    const start = headingIndices[idx];
    const end = idx + 1 < headingIndices.length ? headingIndices[idx + 1] : lines.length;
    const headingTitle = lines[start].replace(/^##\s+/, '').trim();
    if (
      headingTitle === 'Modification Disclosure' ||
      headingTitle === 'Vendored Skill Packs'
    ) {
      continue;
    }

    const sectionBody = lines.slice(start + 1, end).join('\n');
    const noticeSplit = sectionBody.split(/\n###\s+Upstream NOTICE(?:\s+\(([^)]+)\))?\s*\n/);
    const mainPart = noticeSplit[0] ?? '';
    const licenseText = extractFirstCodeBlock(mainPart);
    let noticeFile = null;
    let noticeText = null;
    if (noticeSplit.length >= 3) {
      noticeFile = noticeSplit[1] ? noticeSplit[1].trim() : null;
      noticeText = extractFirstCodeBlock(noticeSplit[2]);
    }

    packSections.set(headingTitle, {
      licenseText,
      noticeFile,
      noticeText,
    });
  }

  return {
    isManaged,
    hasModificationDisclosure,
    summaryRows,
    packSections,
  };
}

function readSelfReporigSha(cwd, realCwd = null) {
  const effectiveRealCwd = realCwd ?? resolveRealPath(path.resolve(cwd));
  const shaPath = path.join(cwd, '.agents', 'skills', 'reporig', '.reporig-sha');
  const raw = readTextIfExists(shaPath, effectiveRealCwd);
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim().toLowerCase();
  return /^[0-9a-f]{7,40}$/.test(trimmed) ? trimmed : null;
}

function getInstalledSelfSkillDirs(cwd, realCwd = null) {
  const effectiveRealCwd = realCwd ?? resolveRealPath(path.resolve(cwd));
  const found = [];
  for (const name of SELF_SKILL_NAMES) {
    if (
      isFile(
        path.join(cwd, '.agents', 'skills', name, 'SKILL.md'),
        effectiveRealCwd,
      )
    ) {
      found.push(name);
    }
  }
  return found.sort(lexCompare);
}

function arraysEqual(a, b) {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

export function checkThirdPartyNoticesDrift(cwd, config) {
  const realCwd = resolveRealPath(path.resolve(cwd));
  const mode = config?.skills?.thirdPartyNotices ?? 'none';
  const packs = Array.isArray(config?.skills?.packs) ? config.skills.packs : [];
  const noticesPath = path.join(cwd, THIRD_PARTY_NOTICES_REL_PATH);
  const existingContent = readTextIfExists(noticesPath, realCwd);
  const selfDirs = getInstalledSelfSkillDirs(cwd, realCwd);
  const hasAnyVendored = packs.length > 0 || selfDirs.length > 0;

  if (mode === 'none') {
    if (existingContent !== null && existingContent.includes(THIRD_PARTY_NOTICES_MARKER)) {
      return {
        drifted: true,
        missing: false,
        reasons: ['Managed .agents/THIRD_PARTY_NOTICES.md still exists while skills.thirdPartyNotices is "none".'],
        requiresSkillSync: false,
      };
    }
    return {
      drifted: false,
      missing: false,
      reasons: [],
      requiresSkillSync: false,
    };
  }

  if (mode === 'per-skill') {
    const reasons = [];
    let requiresSkillSync = false;
    let missing = false;

    if (existingContent !== null && existingContent.includes(THIRD_PARTY_NOTICES_MARKER)) {
      reasons.push(
        'Managed .agents/THIRD_PARTY_NOTICES.md still exists while skills.thirdPartyNotices is "per-skill".',
      );
    }

    for (const pack of packs) {
      const dirs = Array.isArray(pack.installedDirs) ? pack.installedDirs : [];
      const licenseRel =
        typeof pack.license?.licenseFile === 'string' &&
        pack.license.licenseFile.length > 0
          ? pack.license.licenseFile
          : null;
      const expectsRootLicenseFile =
        pack.license === undefined ||
        pack.license === null ||
        (licenseRel !== null && !licenseRel.includes('/'));
      const expectsNestedLicenseFile =
        licenseRel !== null && licenseRel.includes('/');
      const noticeRel =
        typeof pack.license?.noticeFile === 'string' &&
        pack.license.noticeFile.length > 0
          ? pack.license.noticeFile
          : null;
      const isRootNotice = noticeRel !== null && !noticeRel.includes('/');
      const existingSkillDirs = [];
      let anyDirHasLicense = false;
      let anyDirHasNotice = false;

      for (const dirName of dirs) {
        const skillDir = path.join(cwd, '.agents', 'skills', dirName);
        if (!isDirectory(skillDir, realCwd)) {
          continue;
        }
        existingSkillDirs.push(dirName);
        const hasLicenseHere = Boolean(
          findBestMatchingFileInDir(
            skillDir,
            LICENSE_FILE_RE,
            licenseFileRank,
            realCwd,
          ),
        );
        if (hasLicenseHere) {
          anyDirHasLicense = true;
        }
        if (expectsRootLicenseFile && !hasLicenseHere) {
          missing = true;
          requiresSkillSync = true;
          reasons.push(`Missing upstream LICENSE file in .agents/skills/${dirName}/ (pack ${pack.source}).`);
        }
        const hasNoticeHere = Boolean(
          findBestMatchingFileInDir(
            skillDir,
            NOTICE_FILE_RE,
            noticeFileRank,
            realCwd,
          ),
        );
        if (hasNoticeHere) {
          anyDirHasNotice = true;
        }
        if (isRootNotice && !hasNoticeHere) {
          missing = true;
          requiresSkillSync = true;
          reasons.push(`Missing upstream NOTICE file in .agents/skills/${dirName}/ (pack ${pack.source}).`);
        }
      }

      if (
        expectsNestedLicenseFile &&
        existingSkillDirs.length > 0 &&
        !anyDirHasLicense
      ) {
        missing = true;
        requiresSkillSync = true;
        reasons.push(
          `Missing upstream LICENSE file for pack ${pack.source} (${licenseRel}).`,
        );
      }

      if (
        noticeRel !== null &&
        !isRootNotice &&
        existingSkillDirs.length > 0 &&
        !anyDirHasNotice
      ) {
        missing = true;
        requiresSkillSync = true;
        reasons.push(
          `Missing upstream NOTICE file for pack ${pack.source} (${noticeRel}).`,
        );
      }
    }

    for (const selfName of selfDirs) {
      const skillDir = path.join(cwd, '.agents', 'skills', selfName);
      if (
        !findBestMatchingFileInDir(
          skillDir,
          LICENSE_FILE_RE,
          licenseFileRank,
          realCwd,
        )
      ) {
        missing = true;
        requiresSkillSync = true;
        reasons.push(`Missing LICENSE file in .agents/skills/${selfName}/ (timothyjordan/reporig).`);
      }
    }

    return {
      drifted: reasons.length > 0,
      missing,
      reasons,
      requiresSkillSync,
    };
  }

  // mode === 'file'
  if (!hasAnyVendored) {
    if (
      existingContent !== null &&
      existingContent.includes(THIRD_PARTY_NOTICES_MARKER)
    ) {
      return {
        drifted: true,
        missing: false,
        reasons: [
          'Managed .agents/THIRD_PARTY_NOTICES.md exists with no vendored packs or skills.',
        ],
        requiresSkillSync: false,
      };
    }
    return {
      drifted: false,
      missing: false,
      reasons: [],
      requiresSkillSync: false,
    };
  }

  if (existingContent === null) {
    return {
      drifted: true,
      missing: true,
      reasons: ['.agents/THIRD_PARTY_NOTICES.md is missing.'],
      requiresSkillSync: true,
    };
  }

  if (!existingContent.includes(THIRD_PARTY_NOTICES_MARKER)) {
    return {
      drifted: false,
      missing: false,
      unmanaged: true,
      reasons: [],
      requiresSkillSync: false,
    };
  }

  const parsed = parseThirdPartyNoticesFile(existingContent);
  const reasons = [];
  let requiresSkillSync = false;

  if (!parsed.hasModificationDisclosure) {
    reasons.push('.agents/THIRD_PARTY_NOTICES.md is missing the metadata.internal: true modification disclosure.');
  }

  const expectedSources = new Set(packs.map((p) => p.source));
  if (selfDirs.length > 0) {
    expectedSources.add('timothyjordan/reporig');
  }

  for (const pack of packs) {
    const row = parsed.summaryRows.get(pack.source);
    const section = parsed.packSections.get(pack.source);
    if (!row || !section) {
      reasons.push(`Missing notice entry for installed pack ${pack.source}.`);
      requiresSkillSync = true;
      continue;
    }
    const expectedSha = formatShortSha(pack.commitSha);
    if (row.shortSha !== expectedSha) {
      reasons.push(`Pinned SHA mismatch for ${pack.source} in .agents/THIRD_PARTY_NOTICES.md (${row.shortSha} vs ${expectedSha}).`);
    }
    const expectedDirs = [...(pack.installedDirs ?? [])].sort(lexCompare);
    if (!arraysEqual(row.installedDirs, expectedDirs)) {
      reasons.push(`Vendored skill directories drifted for ${pack.source} in .agents/THIRD_PARTY_NOTICES.md.`);
    }
    const knownLicense = lookupKnownPackLicense(pack.source);
    const expectedLicense =
      pack.license ??
      (knownLicense
        ? {
            spdx: knownLicense.spdx,
            licenseFile: knownLicense.hasLicenseFile ? 'LICENSE' : null,
            noticeFile: knownLicense.hasNoticeFile ? 'NOTICE' : null,
            copyright: null,
          }
        : null);
    if (expectedLicense) {
      const expectedLicenseLabel = formatLicenseTableLabel(expectedLicense);
      if (row.licenseLabel !== expectedLicenseLabel) {
        reasons.push(`License metadata mismatch for ${pack.source} in .agents/THIRD_PARTY_NOTICES.md.`);
      }
      if (expectedLicense.licenseFile && !section.licenseText) {
        reasons.push(`Missing verbatim license text for ${pack.source} in .agents/THIRD_PARTY_NOTICES.md.`);
        requiresSkillSync = true;
      }
      if (expectedLicense.noticeFile && !section.noticeText) {
        reasons.push(`Missing upstream NOTICE text for ${pack.source} in .agents/THIRD_PARTY_NOTICES.md.`);
        requiresSkillSync = true;
      }
    }
  }

  if (selfDirs.length > 0) {
    const selfRow = parsed.summaryRows.get('timothyjordan/reporig');
    const selfSection = parsed.packSections.get('timothyjordan/reporig');
    if (!selfRow || !selfSection) {
      reasons.push('Missing notice entry for self-vendored timothyjordan/reporig.');
    } else {
      const expectedSelfSha = formatShortSha(readSelfReporigSha(cwd));
      if (selfRow.shortSha !== expectedSelfSha) {
        reasons.push(
          `Pinned SHA mismatch for timothyjordan/reporig in .agents/THIRD_PARTY_NOTICES.md (${selfRow.shortSha} vs ${expectedSelfSha}).`,
        );
      }
      if (!arraysEqual(selfRow.installedDirs, selfDirs)) {
        reasons.push('Vendored skill directories drifted for timothyjordan/reporig in .agents/THIRD_PARTY_NOTICES.md.');
      }
    }
  }

  for (const listedSource of parsed.summaryRows.keys()) {
    if (!expectedSources.has(listedSource)) {
      reasons.push(`Stale notice entry for removed pack ${listedSource} remains in .agents/THIRD_PARTY_NOTICES.md.`);
    }
  }

  return {
    drifted: reasons.length > 0,
    missing: false,
    reasons,
    requiresSkillSync,
  };
}

export function writePerSkillLicenseFiles(
  skillDir,
  { license, licenseText, licenseFiles, noticeText } = {},
) {
  if (!isDirectory(skillDir)) {
    return;
  }
  const hasMultipleLicenseFiles =
    Array.isArray(licenseFiles) && licenseFiles.length > 1;
  if (hasMultipleLicenseFiles) {
    const existingLicense = findBestMatchingFileInDir(
      skillDir,
      LICENSE_FILE_RE,
      licenseFileRank,
    );
    if (!existingLicense) {
      for (const entry of licenseFiles) {
        if (
          !entry?.relPath ||
          typeof entry.text !== 'string' ||
          entry.text.trim().length === 0
        ) {
          continue;
        }
        const targetName = path.posix.basename(toPosixPath(entry.relPath));
        const targetPath = path.join(skillDir, targetName);
        if (!fs.existsSync(targetPath)) {
          fs.writeFileSync(
            targetPath,
            `${entry.text.replace(/\r\n/g, '\n').trim()}\n`,
            'utf8',
          );
        }
      }
    }
  } else if (
    license?.licenseFile &&
    typeof licenseText === 'string' &&
    licenseText.trim().length > 0
  ) {
    const existingLicense = findBestMatchingFileInDir(
      skillDir,
      LICENSE_FILE_RE,
      licenseFileRank,
    );
    if (!existingLicense) {
      const targetName = path.posix.basename(toPosixPath(license.licenseFile));
      fs.writeFileSync(
        path.join(skillDir, targetName),
        `${licenseText.replace(/\r\n/g, '\n').trim()}\n`,
        'utf8',
      );
    }
  }
  if (
    license?.noticeFile &&
    typeof noticeText === 'string' &&
    noticeText.trim().length > 0
  ) {
    const existingNotice = findBestMatchingFileInDir(
      skillDir,
      NOTICE_FILE_RE,
      noticeFileRank,
    );
    if (!existingNotice) {
      const targetName = path.posix.basename(toPosixPath(license.noticeFile));
      fs.writeFileSync(
        path.join(skillDir, targetName),
        `${noticeText.replace(/\r\n/g, '\n').trim()}\n`,
        'utf8',
      );
    }
  }
}
