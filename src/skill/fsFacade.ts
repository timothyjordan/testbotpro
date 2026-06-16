import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';

/** What kind of entry sits at a path (without following symlinks). */
export type EntryKind = 'file' | 'dir' | 'symlink' | 'none';

/**
 * The filesystem surface the skill installer needs. Injected so `plan`/`run` are
 * unit-tested against an in-memory fake with no real I/O. `nodeFs()` is the real
 * implementation used by the CLI.
 */
export interface SkillFs {
  /** Does anything exist at `p` (following symlinks for the final check)? */
  exists(p: string): boolean;
  /** Kind of the entry at `p`, NOT following symlinks. */
  lstatKind(p: string): EntryKind;
  /** File content (following symlinks), or null if missing / unreadable. */
  readText(p: string): string | null;
  /** Absolute symlink target at `p`, or null if `p` is not a symlink. */
  readlink(p: string): string | null;
  /** Write `content` to `p`, creating parent dirs and replacing any symlink. */
  writeText(p: string, content: string): void;
  /** Create `dir` (recursively); a no-op if it already exists. */
  mkdirp(dir: string): void;
  /** Create a directory symlink at `linkPath` pointing at `target`, replacing any existing entry. */
  symlinkDir(target: string, linkPath: string): void;
  /** Remove a file, symlink, or directory (recursively); a no-op if missing. */
  rm(p: string): void;
  /** Entry names directly under `dir`, or [] if `dir` is missing. */
  listDir(dir: string): string[];
}

/** The real, node:fs-backed implementation. */
export function nodeFs(): SkillFs {
  return {
    exists: (p) => existsSync(p),
    lstatKind: (p) => {
      try {
        const s = lstatSync(p);
        if (s.isSymbolicLink()) return 'symlink';
        if (s.isDirectory()) return 'dir';
        if (s.isFile()) return 'file';
        return 'none';
      } catch {
        return 'none';
      }
    },
    readText: (p) => {
      try {
        return readFileSync(p, 'utf8');
      } catch {
        return null;
      }
    },
    readlink: (p) => {
      try {
        if (!lstatSync(p).isSymbolicLink()) return null;
        const target = readlinkSync(p);
        return isAbsolute(target) ? target : resolve(dirname(p), target);
      } catch {
        return null;
      }
    },
    writeText: (p, content) => {
      mkdirSync(dirname(p), { recursive: true });
      // Replace a symlink rather than writing through it.
      try {
        if (lstatSync(p).isSymbolicLink()) rmSync(p);
      } catch {
        /* nothing there */
      }
      writeFileSync(p, content, 'utf8');
    },
    mkdirp: (dir) => mkdirSync(dir, { recursive: true }),
    symlinkDir: (target, linkPath) => {
      mkdirSync(dirname(linkPath), { recursive: true });
      rmSync(linkPath, { recursive: true, force: true });
      symlinkSync(target, linkPath, 'dir');
    },
    rm: (p) => rmSync(p, { recursive: true, force: true }),
    listDir: (dir) => {
      try {
        return readdirSync(dir);
      } catch {
        return [];
      }
    },
  };
}
