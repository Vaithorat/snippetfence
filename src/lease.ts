import * as fs from 'node:fs';
import * as path from 'node:path';
import { getGitRoot } from './utils.js';

// ponytail: a lease is per file, local and untracked. It lifts the edit guard and the local pre-commit check;
// CI (check --base) ignores it, so a reviewed unfence commit is still what lands on protected branches.
export interface Lease {
  file: string; // repo-relative, posix
  expiresAt: string;
}

const MAX_MS = 24 * 60 * 60 * 1000;
export const LEASE_DIR = '.snippetfence';

export function parseDuration(input: string): number {
  const m = input.match(/^(\d+)([mh])$/);
  const ms = m ? Number(m[1]) * (m[2] === 'h' ? 3600000 : 60000) : 0;
  if (ms <= 0 || ms > MAX_MS) throw new Error('Duration must look like 30m or 2h, and be at most 24h');
  return ms;
}

function leaseFile(root: string): string {
  return path.join(root, LEASE_DIR, 'leases.json');
}

function load(root: string): Lease[] {
  try {
    const all = JSON.parse(fs.readFileSync(leaseFile(root), 'utf-8')) as Lease[];
    return all.filter(l => typeof l.file === 'string' && Date.parse(l.expiresAt) > Date.now());
  } catch {
    return [];
  }
}

function save(root: string, leases: Lease[]): void {
  fs.mkdirSync(path.join(root, LEASE_DIR), { recursive: true });
  fs.writeFileSync(leaseFile(root), JSON.stringify(leases, null, 2) + '\n', 'utf-8');
}

const rel = (root: string, file: string): string => path.relative(root, path.resolve(file)).split(path.sep).join('/');

export function listLeases(cwd: string): Lease[] {
  return load(getGitRoot(cwd));
}

export function leasedPaths(cwd: string): Set<string> {
  const root = getGitRoot(cwd);
  return new Set(load(root).map(l => path.resolve(root, l.file)));
}

export function isLeaseStore(cwd: string, absFile: string): boolean {
  const r = rel(getGitRoot(cwd), absFile);
  return r === LEASE_DIR || r.startsWith(LEASE_DIR + '/');
}

export function grantLease(cwd: string, absFile: string, ms: number): Lease {
  const root = getGitRoot(cwd);
  const file = rel(root, absFile);
  const lease = { file, expiresAt: new Date(Date.now() + ms).toISOString() };
  save(root, [...load(root).filter(l => l.file !== file), lease]);
  return lease;
}

// returns how many leases were ended
export function revokeLease(cwd: string, absFile?: string): number {
  const root = getGitRoot(cwd);
  const all = load(root);
  const keep = absFile ? all.filter(l => l.file !== rel(root, absFile)) : [];
  save(root, keep);
  return all.length - keep.length;
}
