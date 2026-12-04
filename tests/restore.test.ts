import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { restoreFenced } from '../src/restore.js';
import { grantLease } from '../src/lease.js';
import { installAgentGuard } from '../src/agents.js';

const SRC = 'a\n// @fence-begin auth\nk = 1\n// @fence-end\nb\n// @fence-begin two\nm = 1\n// @fence-end\nc\n';
function repo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-restore-'));
  const git = (...a: string[]): void => { execFileSync('git', a, { cwd: dir, stdio: 'pipe' }); };
  git('init'); git('config', 'user.name', 't'); git('config', 'user.email', 't@e.c');
  fs.writeFileSync(path.join(dir, 'f.ts'), SRC);
  git('add', '.'); git('commit', '-m', 'init');
  return dir;
}
const read = (dir: string): string => fs.readFileSync(path.join(dir, 'f.ts'), 'utf-8');

describe('restoreFenced', () => {
  it('reverts only the edited region and keeps other edits', () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, 'f.ts'), SRC.replace('k = 1', 'k = 2').replace('\nb\n', '\nb2\n'));
    expect(restoreFenced(dir)).toEqual([{ file: 'f.ts', mode: 'regions' }]);
    expect(read(dir)).toBe(SRC.replace('\nb\n', '\nb2\n'));
  });

  it('handles line-count changes and several regions', () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, 'f.ts'), SRC.replace('k = 1', 'k = 1\nextra\nmore').replace('m = 1', 'm = 9'));
    restoreFenced(dir);
    expect(read(dir)).toBe(SRC);
  });

  it('restores the whole file when markers were removed or the file deleted', () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, 'f.ts'), 'a\nk = 2\n');
    expect(restoreFenced(dir)).toEqual([{ file: 'f.ts', mode: 'file' }]);
    expect(read(dir)).toBe(SRC);
    fs.rmSync(path.join(dir, 'f.ts'));
    restoreFenced(dir);
    expect(read(dir)).toBe(SRC);
  });

  it('dry run reports without writing; clean tree reports nothing', () => {
    const dir = repo();
    expect(restoreFenced(dir)).toEqual([]);
    const edited = SRC.replace('k = 1', 'k = 2');
    fs.writeFileSync(path.join(dir, 'f.ts'), edited);
    expect(restoreFenced(dir, true)).toHaveLength(1);
    expect(read(dir)).toBe(edited);
  });

  it('skips leased files', () => {
    const dir = repo();
    fs.writeFileSync(path.join(dir, 'f.ts'), SRC.replace('k = 1', 'k = 2'));
    grantLease(dir, path.join(dir, 'f.ts'), 60000);
    expect(restoreFenced(dir)).toEqual([]);
  });

  it('claude init also installs the PostToolUse reverter, once', () => {
    const dir = repo();
    installAgentGuard(dir, 'claude');
    installAgentGuard(dir, 'claude');
    const hooks = JSON.parse(fs.readFileSync(path.join(dir, '.claude/settings.json'), 'utf-8')).hooks;
    expect(hooks.PreToolUse).toHaveLength(1);
    expect(hooks.PostToolUse).toHaveLength(1);
  });
});
