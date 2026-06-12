import { createRequire } from 'node:module';

// Single source of truth: read name/version straight from package.json so the
// CLI's --version never drifts from the published package. createRequire resolves
// relative to THIS module (src/version.ts in dev, dist/version.js once published);
// '../package.json' points at the package root in both, and package.json is always
// included in the published tarball.
const require = createRequire(import.meta.url);
const pkg = require('../package.json') as { name: string; version: string };

export const NAME = pkg.name;
export const VERSION = pkg.version;
