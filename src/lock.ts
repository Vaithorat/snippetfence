import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseRepo } from './parser.js';

// snippetfence.lock records a content hash per fenced region. Changing a region means changing this file,
// so protecting it with CODEOWNERS / branch protection makes a human review the approval.
export const LOCK_FILE = 'snippetfence.lock';

export interface LockEntry {
  file: string; // repo-relative, posix
  hash: string;
  reason?: string;
}

export interface LockFile {
  version: 1;
  regions: LockEntry[];
}

export function hashRegion(content: string, startLine: number, endLine: number): string {
  const text = content.replace(/\r\n/g, '\n').split('\n').slice(startLine - 1, endLine).join('\n');
  return crypto.createHash('sha256').update(text).digest('hex');
}

export function buildLock(root: string): LockFile {
  const cache = new Map<string, string>();
  const regions = parseRepo(root).map(r => {
    const content = cache.get(r.filePath) ?? fs.readFileSync(r.filePath, 'utf-8');
    cache.set(r.filePath, content);
    return {
      file: path.relative(root, r.filePath).split(path.sep).join('/'),
      hash: hashRegion(content, r.startLine, r.endLine),
      ...(r.reason ? { reason: r.reason } : {}),
    };
  });
  regions.sort((a, b) => a.file.localeCompare(b.file) || a.hash.localeCompare(b.hash));
  return { version: 1, regions };
}

export function serializeLock(lock: LockFile): string {
  return JSON.stringify(lock, null, 2) + '\n';
}

export function parseLock(content: string | null): LockFile | null {
  if (content === null) return null;
  try {
    const lock = JSON.parse(content) as LockFile;
    return lock.version === 1 && Array.isArray(lock.regions) ? lock : null;
  } catch {
    return null;
  }
}

export function hashesFor(lock: LockFile | null, file: string): string[] {
  return (lock?.regions ?? []).filter(r => r.file === file).map(r => r.hash).sort();
}

export interface LockIssue {
  level: 'error' | 'warn';
  message: string;
}

// Compare the working tree against the committed lock
export function verifyLock(root: string): { ok: boolean; issues: LockIssue[]; exists: boolean } {
  const lockPath = path.join(root, LOCK_FILE);
  if (!fs.existsSync(lockPath)) return { ok: true, issues: [], exists: false };
  const lock = parseLock(fs.readFileSync(lockPath, 'utf-8'));
  if (!lock) return { ok: false, issues: [{ level: 'error', message: LOCK_FILE + ' is not valid' }], exists: true };

  const current = buildLock(root);
  const issues: LockIssue[] = [];
  const files = new Set([...lock.regions, ...current.regions].map(r => r.file));
  for (const file of [...files].sort()) {
    const locked = [...lock.regions.filter(r => r.file === file)];
    const live = [...current.regions.filter(r => r.file === file)];
    for (const l of [...locked]) {
      const i = live.findIndex(c => c.hash === l.hash);
      if (i >= 0) {
        live.splice(i, 1);
        locked.splice(locked.indexOf(l), 1);
      }
    }
    for (const l of locked) issues.push({ level: 'error', message: file + ': locked region' + (l.reason ? ' "' + l.reason + '"' : '') + ' was changed or removed' });
    for (const c of live) issues.push({ level: 'warn', message: file + ': fenced region' + (c.reason ? ' "' + c.reason + '"' : '') + ' is not in the lock (run `snippetfence lock`)' });
  }
  return { ok: !issues.some(i => i.level === 'error'), issues, exists: true };
}

// true when head's lock matches the head regions of a file AND the lock entry for it changed vs base:
// i.e. someone deliberately re-locked the file in this change
export function lockApproves(headLock: LockFile | null, baseLock: LockFile | null, file: string, headHashes: string[]): boolean {
  if (!headLock) return false;
  const approved = hashesFor(headLock, file);
  const sorted = [...headHashes].sort();
  return approved.length === sorted.length && approved.every((h, i) => h === sorted[i]) && hashesFor(baseLock, file).join() !== approved.join();
}
