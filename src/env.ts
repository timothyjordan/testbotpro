import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Parse `.env`-style content into key/value pairs. Skips blank lines and `#`
 * comments, tolerates a leading `export `, and strips a single pair of matching
 * surrounding quotes. Intentionally minimal: no interpolation, no multiline.
 */
export function parseDotenv(content: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, '');
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    out.push([key, value]);
  }
  return out;
}

/**
 * Dependency-free `.env` loader. Reads `.env` then `.env.local` from `dir`
 * (default cwd) and copies KEY=VALUE pairs into `process.env`, with precedence
 * real environment > `.env.local` > `.env`: a variable already set in the real
 * environment is never overwritten, and `.env.local` overrides `.env`. This is
 * the one ergonomic the keyed paths (the benchmark and the CI provider) need so
 * a local `ANTHROPIC_API_KEY` is picked up without exporting it by hand.
 */
export function loadDotenv(dir: string = process.cwd()): void {
  const merged = new Map<string, string>();
  // `.env` first, then `.env.local`, so local overrides base.
  for (const file of ['.env', '.env.local']) {
    const path = join(dir, file);
    if (!existsSync(path)) continue;
    for (const [key, value] of parseDotenv(readFileSync(path, 'utf8'))) {
      merged.set(key, value);
    }
  }
  for (const [key, value] of merged) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
