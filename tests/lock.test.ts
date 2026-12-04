import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLock, serializeLock, verifyLock, LOCK_FILE } from '../src/lock.js';
import { checkRefChanges } from '../src/enforcer.js';
import { guardToolCall } from '../src/guard.js';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'cli.js');
const SRC = 'a\n// @fence-begin auth\nk = 1\n// @fence-end\nb\n';

function git(dir: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf-8', stdio: 'pipe' });
}
function repo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-lock-'));
  git(dir, 'init'); git(dir, 'config', 'user.name', 't'); git(dir, 'config', 'user.email', 't@e.c');
  fs.writeFileSync(path.join(dir, 'f.ts'), SRC);
  fs.writeFileSync(path.join(dir, LOCK_FILE), serializeLock(buildLock(dir)));
  git(dir, 'add', '.'); git(dir, 'commit', '-m', 'init');
  return dir;
}

describe('lockfile', () => {
  it('verifies clean, flags changed regions, warns on unlocked ones', () => {
    const dir = repo();
    expect(verifyLock(dir).ok).toBe(true);
    fs.appendFileSync(path.join(dir, 'g.ts'), '// @fence-begin new\nx\n// @fence-end\n');
    const warn = verifyLock(dir);
    expect(warn.ok).toBe(true);
    expect(warn.issues[0].level).toBe('warn');
    fs.writeFileSync(path.join(dir, 'f.ts'), SRC.replace('k = 1', 'k = 2'));
    const bad = verifyLock(dir);
    expect(bad.ok).toBe(false);
    expect(bad.issues.some(i => i.level === 'error' && i.message.includes('f.ts'))).toBe(true);
  });

  it('a changed region still fails ref checks, but passes when re-locked in the same change', () => {
    const dir = repo();
    const base = git(dir, 'rev-parse', 'HEAD').trim();
    fs.writeFileSync(path.join(dir, 'f.ts'), SRC.replace('k = 1', 'k = 2'));
    git(dir, 'commit', '-am', 'edit without approval');
    expect(checkRefChanges(dir, base, 'HEAD').passed).toBe(false);

    fs.writeFileSync(path.join(dir, LOCK_FILE), serializeLock(buildLock(dir)));
    git(dir, 'commit', '-am', 'approve');
    expect(checkRefChanges(dir, base, 'HEAD').passed).toBe(true);
  });

  it('lock must match the head content to approve', () => {
    const dir = repo();
    const base = git(dir, 'rev-parse', 'HEAD').trim();
    fs.writeFileSync(path.join(dir, 'f.ts'), SRC.replace('k = 1', 'k = 2'));
    fs.writeFileSync(path.join(dir, LOCK_FILE), serializeLock(buildLock(dir)).replace(/"hash": "[0-9a-f]{8}/, '"hash": "deadbeef'));
    git(dir, 'commit', '-am', 'forged lock');
    expect(checkRefChanges(dir, base, 'HEAD').passed).toBe(false);
  });

  it('guard blocks agents from editing the lock file', () => {
    const dir = repo();
    const r = guardToolCall({ tool_name: 'Write', tool_input: { file_path: path.join(dir, LOCK_FILE), content: '{}' } }, dir);
    expect(r.blocked).toBe(true);
  });

  it('lock CLI creates the file freely, then refuses changes without a terminal', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-lockcli-'));
    fs.writeFileSync(path.join(dir, 'f.ts'), SRC);
    execFileSync('node', [CLI, 'lock'], { cwd: dir, stdio: 'pipe' });
    expect(fs.existsSync(path.join(dir, LOCK_FILE))).toBe(true);
    fs.writeFileSync(path.join(dir, 'f.ts'), SRC.replace('k = 1', 'k = 2'));
    expect(() => execFileSync('node', [CLI, 'lock'], { cwd: dir, stdio: 'pipe' })).toThrow();
    expect(() => execFileSync('node', [CLI, 'verify'], { cwd: dir, stdio: 'pipe' })).toThrow();
  });
});
