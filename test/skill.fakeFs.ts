import { dirname } from 'node:path';
import type { EntryKind, SkillFs } from '../src/skill/fsFacade.js';

type Entry = { type: 'file'; content: string } | { type: 'symlink'; target: string } | { type: 'dir' };

/**
 * A small in-memory SkillFs for unit tests: paths are POSIX-style absolute
 * strings, symlinks are followed when reading. Faithful enough to exercise the
 * copy/link/up-to-date/blocked branches without touching the real disk.
 */
export class FakeFs implements SkillFs {
  private entries = new Map<string, Entry>();

  /** Seed a file (creating parent dirs). */
  seedFile(path: string, content: string): this {
    this.ensureParents(path);
    this.entries.set(path, { type: 'file', content });
    return this;
  }

  /** Seed a directory (and its parents). */
  seedDir(path: string): this {
    this.ensureParents(path);
    this.entries.set(path, { type: 'dir' });
    return this;
  }

  /** Seed a symlink (no parent auto-creation beyond the link's own dir). */
  seedSymlink(linkPath: string, target: string): this {
    this.ensureParents(linkPath);
    this.entries.set(linkPath, { type: 'symlink', target });
    return this;
  }

  snapshot(): Map<string, Entry> {
    return new Map(this.entries);
  }

  private ensureParents(path: string): void {
    let dir = dirname(path);
    while (dir && dir !== dirname(dir)) {
      if (!this.entries.has(dir)) this.entries.set(dir, { type: 'dir' });
      dir = dirname(dir);
    }
  }

  /** Resolve intermediate symlinks (a tiny realpath). */
  private realpath(path: string): string {
    const parts = path.split('/').filter(Boolean);
    let cur = '';
    for (const part of parts) {
      cur = `${cur}/${part}`;
      const e = this.entries.get(cur);
      if (e && e.type === 'symlink') cur = e.target;
    }
    return cur || '/';
  }

  exists(p: string): boolean {
    return this.entries.has(this.realpath(p));
  }

  lstatKind(p: string): EntryKind {
    const e = this.entries.get(p);
    if (!e) return 'none';
    return e.type === 'symlink' ? 'symlink' : e.type === 'dir' ? 'dir' : 'file';
  }

  readText(p: string): string | null {
    const e = this.entries.get(this.realpath(p));
    return e && e.type === 'file' ? e.content : null;
  }

  readlink(p: string): string | null {
    const e = this.entries.get(p);
    return e && e.type === 'symlink' ? e.target : null;
  }

  writeText(p: string, content: string): void {
    this.ensureParents(p);
    this.entries.set(p, { type: 'file', content });
  }

  mkdirp(dir: string): void {
    this.ensureParents(dir);
    this.entries.set(dir, { type: 'dir' });
  }

  symlinkDir(target: string, linkPath: string): void {
    this.rm(linkPath);
    this.ensureParents(linkPath);
    this.entries.set(linkPath, { type: 'symlink', target });
  }

  rm(p: string): void {
    this.entries.delete(p);
    const prefix = `${p}/`;
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(prefix)) this.entries.delete(key);
    }
  }

  listDir(dir: string): string[] {
    const out: string[] = [];
    for (const key of this.entries.keys()) {
      if (dirname(key) === dir) out.push(key.slice(dir.length + 1));
    }
    return out;
  }
}
