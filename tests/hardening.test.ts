import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardBash, guardToolCall, normalizeInput } from '../src/guard.js';
import { createRequest, grantLease, leasedPaths, listRequests, resolveRequest } from '../src/lease.js';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'cli.js');
const SRC = 'a\n// @fence-begin auth\nk = 1\n// @fence-end\nb\n';
const git = (dir: string, ...a: string[]): string => execFileSync('git', a, { cwd: dir, encoding: 'utf-8', stdio: 'pipe' });
function repo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-hard-'));
  git(dir, 'init'); git(dir, 'config', 'user.name', 't'); git(dir, 'config', 'user.email', 't@e.c');
  fs.writeFileSync(path.join(dir, 'f.ts'), SRC);
  git(dir, 'add', '.'); git(dir, 'commit', '-m', 'init');
  return dir;
}

describe('self-protection', () => {
  it('blocks edits to agent hook configs, hook files, lock, policy and .git', () => {
    const dir = repo();
    fs.mkdirSync(path.join(dir, '.husky'));
    fs.writeFileSync(path.join(dir, '.husky/pre-commit'), 'npx snippetfence check\n');
    for (const f of ['.claude/settings.json', '.claude/settings.local.json', '.codex/hooks.json', '.husky/pre-commit', 'snippetfence.yml', 'snippetfence.lock', '.git/hooks/pre-commit']) {
      const r = guardToolCall({ tool_name: 'Write', tool_input: { file_path: path.join(dir, f), content: 'x' } }, dir);
      expect(r.blocked, f).toBe(true);
    }
    const patch = '*** Begin Patch\n*** Update File: .codex/hooks.json\n@@\n-a\n+b\n*** End Patch';
    expect(guardToolCall({ tool_name: 'apply_patch', tool_input: { command: patch } }, dir).blocked).toBe(true);
  });

  it('leaves unrelated hook files and normal files alone', () => {
    const dir = repo();
    fs.mkdirSync(path.join(dir, '.husky'));
    fs.writeFileSync(path.join(dir, '.husky/pre-commit'), 'npm run lint\n');
    expect(guardToolCall({ tool_name: 'Write', tool_input: { file_path: path.join(dir, '.husky/pre-commit'), content: 'x' } }, dir).blocked).toBe(false);
    expect(guardToolCall({ tool_name: 'Write', tool_input: { file_path: path.join(dir, 'src.ts'), content: 'x' } }, dir).blocked).toBe(false);
  });
});

describe('guardBash', () => {
  it.each([
    'git commit -m x --no-verify',
    'git commit -nm x',
    'git push --no-verify origin main',
    'git config core.hooksPath /dev/null',
    'HUSKY=0 git commit -m x',
    'rm -rf .husky',
    'echo {} > .claude/settings.json',
    'sed -i s/guard/x/ .codex/hooks.json',
    'npx snippetfence unfence f.ts',
    'snippetfence approve abc123',
    'rm .git/hooks/pre-commit',
    'node -e "fs.writeFileSync(\'snippetfence.lock\',\'\')"',
  ])('blocks %s', cmd => {
    expect(guardBash(cmd).blocked).toBe(true);
  });

  it.each([
    'git commit -m "fix bug"',
    'git push origin main',
    'npm test',
    'cat .claude/settings.json',
    'ls .husky',
    'npx snippetfence request f.ts --reason x',
    'npx snippetfence check --all',
  ])('allows %s', cmd => {
    expect(guardBash(cmd).blocked).toBe(false);
  });

  it('is reached through Bash tool payloads of each agent', () => {
    const cmd = 'git commit --no-verify -m x';
    expect(guardToolCall({ tool_name: 'Bash', tool_input: { command: cmd } }, '.').blocked).toBe(true);
    expect(guardToolCall(normalizeInput({ tool_name: 'run_shell_command', tool_input: { command: cmd } }, 'gemini'), '.').blocked).toBe(true);
    expect(guardToolCall(normalizeInput({ tool_name: 'Shell', tool_input: { command: cmd } }, 'cursor'), '.').blocked).toBe(true);
  });
});

describe('worktree-shared leases and requests', () => {
  it('a lease granted in one worktree applies in another', () => {
    const dir = repo();
    const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-wt-')) + '/w';
    git(dir, 'worktree', 'add', '-q', wt, '-b', 'other');
    grantLease(dir, path.join(dir, 'f.ts'), 60000);
    expect(leasedPaths(wt).has(path.join(wt, 'f.ts'))).toBe(true);
    const edit = { tool_name: 'Edit', tool_input: { file_path: path.join(wt, 'f.ts'), old_string: 'k = 1', new_string: 'k = 2' } };
    expect(guardToolCall(edit, wt).blocked).toBe(false);
  });

  it('request flow: dedupes, resolves once', () => {
    const dir = repo();
    const file = path.join(dir, 'f.ts');
    const a = createRequest(dir, file, 'rotate key');
    expect(createRequest(dir, file, 'again').id).toBe(a.id);
    expect(listRequests(dir)).toHaveLength(1);
    expect(resolveRequest(dir, a.id, 'approved')?.status).toBe('approved');
    expect(resolveRequest(dir, a.id, 'approved')).toBeUndefined();
    expect(listRequests(dir)).toHaveLength(0);
  });

  it('request CLI works without a terminal, approve does not', () => {
    const dir = repo();
    const out = execFileSync('node', [CLI, 'request', 'f.ts', '--reason', 'why'], { cwd: dir, encoding: 'utf-8' });
    const id = /Request (\w+) recorded/.exec(out)?.[1] ?? '';
    expect(id).toHaveLength(6);
    expect(() => execFileSync('node', [CLI, 'approve', id], { cwd: dir, stdio: 'pipe' })).toThrow();
    expect(listRequests(dir)).toHaveLength(1);
  });
});
