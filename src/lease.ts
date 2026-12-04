import * as crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getGitRoot } from './utils.js';

// ponytail: a lease is per file, local and untracked. It lifts the edit guard and the local pre-commit check;
// CI (check --base) ignores it, so a reviewed unfence commit is still what lands on protected branches.
export interface Lease {
  file: string; // repo-relative, posix
  expiresAt: string;
}

export interface LeaseRequest {
  id: string;
  file: string;
  reason: string;
  createdAt: string;
  status: 'pending' | 'approved' | 'denied';
}

const MAX_MS = 24 * 60 * 60 * 1000;
export const LEASE_DIR = '.snippetfence';

export function parseDuration(input: string): number {
  const m = input.match(/^(\d+)([mh])$/);
  const ms = m ? Number(m[1]) * (m[2] === 'h' ? 3600000 : 60000) : 0;
  if (ms <= 0 || ms > MAX_MS) throw new Error('Duration must look like 30m or 2h, and be at most 24h');
  return ms;
}

// Inside the git common dir, so every worktree of a repo (parallel agents) shares leases and requests,
// and nothing here is tracked. Falls back to .snippetfence/ outside git.
export function storeDir(cwd: string): string {
  try {
    const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd, encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
    return path.join(path.resolve(cwd, common), 'snippetfence');
  } catch {
    return path.join(getGitRoot(cwd), LEASE_DIR);
  }
}

function readJson<T>(file: string): T[] {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as T[];
  } catch {
    return [];
  }
}

function writeJson(dir: string, name: string, data: unknown): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

export const leaseStorePath = (cwd: string): string => path.join(storeDir(cwd), 'leases.json');

function load(cwd: string): Lease[] {
  return readJson<Lease>(leaseStorePath(cwd)).filter(l => typeof l.file === 'string' && Date.parse(l.expiresAt) > Date.now());
}

const rel = (root: string, file: string): string => path.relative(root, path.resolve(file)).split(path.sep).join('/');

export function listLeases(cwd: string): Lease[] {
  return load(cwd);
}

export function leasedPaths(cwd: string): Set<string> {
  const root = getGitRoot(cwd);
  return new Set(load(cwd).map(l => path.resolve(root, l.file)));
}

export function grantLease(cwd: string, absFile: string, ms: number): Lease {
  const file = rel(getGitRoot(cwd), absFile);
  const lease = { file, expiresAt: new Date(Date.now() + ms).toISOString() };
  writeJson(storeDir(cwd), 'leases.json', [...load(cwd).filter(l => l.file !== file), lease]);
  return lease;
}

// returns how many leases were ended
export function revokeLease(cwd: string, absFile?: string): number {
  const all = load(cwd);
  const file = absFile ? rel(getGitRoot(cwd), absFile) : undefined;
  const keep = file ? all.filter(l => l.file !== file) : [];
  writeJson(storeDir(cwd), 'leases.json', keep);
  return all.length - keep.length;
}

// ---- requests: an agent asks, a human approves ----
const requestsFile = (cwd: string): string => path.join(storeDir(cwd), 'requests.json');

export function createRequest(cwd: string, absFile: string, reason: string): LeaseRequest {
  const file = rel(getGitRoot(cwd), absFile);
  const all = readJson<LeaseRequest>(requestsFile(cwd));
  const existing = all.find(r => r.file === file && r.status === 'pending');
  if (existing) return existing;
  const req: LeaseRequest = { id: crypto.randomBytes(3).toString('hex'), file, reason, createdAt: new Date().toISOString(), status: 'pending' };
  writeJson(storeDir(cwd), 'requests.json', [...all, req]);
  return req;
}

export function listRequests(cwd: string, status: LeaseRequest['status'] = 'pending'): LeaseRequest[] {
  return readJson<LeaseRequest>(requestsFile(cwd)).filter(r => r.status === status);
}

export function resolveRequest(cwd: string, id: string, status: 'approved' | 'denied'): LeaseRequest | undefined {
  const all = readJson<LeaseRequest>(requestsFile(cwd));
  const req = all.find(r => r.id === id && r.status === 'pending');
  if (!req) return undefined;
  req.status = status;
  writeJson(storeDir(cwd), 'requests.json', all);
  return req;
}
