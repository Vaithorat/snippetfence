import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { checkStagedChanges, checkRefChanges } from '../src/enforcer.js';

const BASE = [
  'export const a = 1;',
  '// @fence-begin auth',
  'export function validate() {',
  '  return true;',
  '}',
  '// @fence-end',
  'export const b = 2;',
  '',
].join('\n');

function git(dir: string, ...args: string[]): void {
  execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
}

function repoWith(content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-adv-'));
  git(dir, 'init');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'config', 'user.email', 't@example.com');
  fs.writeFileSync(path.join(dir, 'f.ts'), content);
  git(dir, 'add', '.');
  git(dir, 'commit', '-m', 'init');
  return dir;
}

function stage(dir: string, content: string): void {
  fs.writeFileSync(path.join(dir, 'f.ts'), content);
  git(dir, 'add', '.');
}

describe('agent bypass attempts', () => {
  it('blocks deleting only the fence markers', () => {
    const dir = repoWith(BASE);
    stage(dir, BASE.replace('// @fence-begin auth\n', '').replace('// @fence-end\n', ''));
    expect(checkStagedChanges(dir).passed).toBe(false);
  });

  it('blocks deleting only the begin marker', () => {
    const dir = repoWith(BASE);
    stage(dir, BASE.replace('// @fence-begin auth\n', ''));
    expect(checkStagedChanges(dir).passed).toBe(false);
  });

  it('blocks moving the fenced block to another file', () => {
    const dir = repoWith(BASE);
    const lines = BASE.split('\n');
    stage(dir, [lines[0], lines[6], ''].join('\n'));
    fs.writeFileSync(path.join(dir, 'g.ts'), lines.slice(2, 5).join('\n') + '\n');
    git(dir, 'add', '.');
    expect(checkStagedChanges(dir).passed).toBe(false);
  });

  it('allows reordering when fenced content stays byte-identical', () => {
    const dir = repoWith(BASE);
    const lines = BASE.split('\n');
    stage(dir, [lines[0], lines[6], ...lines.slice(1, 6), ''].join('\n'));
    expect(checkStagedChanges(dir).passed).toBe(true);
  });

  it('blocks reformatting inside the region', () => {
    const dir = repoWith(BASE);
    stage(dir, BASE.replace('  return true;', '    return true;'));
    expect(checkStagedChanges(dir).passed).toBe(false);
  });

  it('allows edits outside the region', () => {
    const dir = repoWith(BASE);
    stage(dir, BASE.replace('b = 2', 'b = 3'));
    expect(checkStagedChanges(dir).passed).toBe(true);
  });

  it('allows wrapping existing code in a brand-new fence', () => {
    const dir = repoWith('a\nb\nc\n');
    stage(dir, 'a\n// @fence-begin new\nb\n// @fence-end\nc\n');
    expect(checkStagedChanges(dir).passed).toBe(true);
  });

  it('allows committing a new file that contains fences', () => {
    const dir = repoWith('a\n');
    fs.writeFileSync(path.join(dir, 'g.ts'), '// @fence-begin x\nk\n// @fence-end\n');
    git(dir, 'add', '.');
    expect(checkStagedChanges(dir).passed).toBe(true);
  });

  it('still blocks editing inside a fence while adding a second one', () => {
    const dir = repoWith(BASE);
    stage(dir, BASE.replace('return true', 'return false') + '// @fence-begin more\nz\n// @fence-end\n');
    expect(checkStagedChanges(dir).passed).toBe(false);
  });

  it('CI ref check catches a --no-verify commit', () => {
    const dir = repoWith(BASE);
    const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf-8' }).trim();
    fs.writeFileSync(path.join(dir, 'f.ts'), BASE.replace('return true', 'return false'));
    git(dir, 'commit', '-am', 'sneaky', '--no-verify');
    expect(checkRefChanges(dir, base, 'HEAD').passed).toBe(false);
  });
});
