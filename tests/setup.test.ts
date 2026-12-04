import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installAgentGuard, isAgentGuardInstalled, parseAgents } from '../src/agents.js';
import { grantLease, leaseStorePath, listLeases, parseDuration, revokeLease, leasedPaths } from '../src/lease.js';
import { guardToolCall } from '../src/guard.js';
import { checkStagedChanges } from '../src/enforcer.js';
import { CI_WORKFLOW, SKILL_MD } from '../src/templates.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'dist', 'cli.js');
const SRC = 'export const a = 1;\n// @fence-begin auth\nexport const k = 1;\n// @fence-end\nexport const b = 2;\n';

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-setup-'));
}
function git(dir: string, ...args: string[]): void {
  execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
}
function repo(): string {
  const dir = tmp();
  git(dir, 'init');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'config', 'user.email', 't@example.com');
  fs.writeFileSync(path.join(dir, 'f.ts'), SRC);
  git(dir, 'add', '.');
  git(dir, 'commit', '-m', 'init');
  return dir;
}

describe('agent hook install', () => {
  it('merges into an existing config without losing keys, and is idempotent', () => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, '.claude'));
    fs.writeFileSync(path.join(dir, '.claude/settings.json'), JSON.stringify({ permissions: { allow: ['Bash(ls)'] }, hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [] }] } }));
    expect(installAgentGuard(dir, 'claude').success).toBe(true);
    expect(installAgentGuard(dir, 'claude').message).toContain('already');
    const json = JSON.parse(fs.readFileSync(path.join(dir, '.claude/settings.json'), 'utf-8'));
    expect(json.permissions.allow).toEqual(['Bash(ls)']);
    expect(json.hooks.PreToolUse).toHaveLength(2);
    expect(isAgentGuardInstalled(dir, 'claude')).toBe(true);
  });

  it('writes each agent config in its own shape', () => {
    const dir = tmp();
    for (const a of ['codex', 'cursor', 'gemini', 'windsurf'] as const) expect(installAgentGuard(dir, a).success).toBe(true);
    const cursor = JSON.parse(fs.readFileSync(path.join(dir, '.cursor/hooks.json'), 'utf-8'));
    expect(cursor.version).toBe(1);
    expect(cursor.hooks.preToolUse[0].command).toBe('npx snippetfence guard --agent cursor');
    expect(fs.readFileSync(path.join(dir, '.codex/hooks.json'), 'utf-8')).toContain('apply_patch');
    expect(fs.readFileSync(path.join(dir, '.gemini/settings.json'), 'utf-8')).toContain('BeforeTool');
    expect(fs.readFileSync(path.join(dir, '.windsurf/hooks.json'), 'utf-8')).toContain('pre_write_code');
  });

  it('refuses invalid JSON instead of overwriting', () => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, '.gemini'));
    fs.writeFileSync(path.join(dir, '.gemini/settings.json'), '{ nope');
    expect(installAgentGuard(dir, 'gemini').success).toBe(false);
    expect(fs.readFileSync(path.join(dir, '.gemini/settings.json'), 'utf-8')).toBe('{ nope');
  });

  it('parses agent lists', () => {
    const dir = tmp();
    expect(parseAgents(undefined, dir)).toEqual(['claude']);
    fs.mkdirSync(path.join(dir, '.codex'));
    expect(parseAgents('auto', dir)).toEqual(['codex']);
    expect(parseAgents('all', dir)).toHaveLength(5);
    expect(parseAgents('claude, cursor', dir)).toEqual(['claude', 'cursor']);
    expect(() => parseAgents('vim', dir)).toThrow('Unknown agent');
  });
});

describe('leases', () => {
  it('parses durations and rejects bad ones', () => {
    expect(parseDuration('30m')).toBe(1800000);
    expect(parseDuration('2h')).toBe(7200000);
    for (const bad of ['0m', '25h', 'abc', '10']) expect(() => parseDuration(bad)).toThrow();
  });

  it('lifts the guard and the local check, then restores them', () => {
    const dir = repo();
    const file = path.join(dir, 'f.ts');
    const edit = { tool_name: 'Edit', tool_input: { file_path: file, old_string: 'k = 1', new_string: 'k = 2' } };
    expect(guardToolCall(edit, dir).blocked).toBe(true);

    grantLease(dir, file, 60000);
    expect(listLeases(dir)).toHaveLength(1);
    expect(guardToolCall(edit, dir).blocked).toBe(false);
    fs.writeFileSync(file, SRC.replace('k = 1', 'k = 2'));
    git(dir, 'add', '.');
    expect(checkStagedChanges(dir).passed).toBe(true);

    expect(revokeLease(dir)).toBe(1);
    expect(guardToolCall({ ...edit, tool_input: { ...edit.tool_input, old_string: 'k = 2', new_string: 'k = 3' } }, dir).blocked).toBe(true);
    expect(checkStagedChanges(dir).passed).toBe(false);
  });

  it('ignores expired leases', () => {
    const dir = repo();
    grantLease(dir, path.join(dir, 'f.ts'), 1);
    const store = leaseStorePath(dir);
    fs.writeFileSync(store, JSON.stringify([{ file: 'f.ts', expiresAt: new Date(Date.now() - 1000).toISOString() }]));
    expect(leasedPaths(dir).size).toBe(0);
  });

  it('blocks agents from editing the lease store', () => {
    const dir = repo();
    const target = path.join(dir, '.snippetfence/leases.json');
    expect(guardToolCall({ tool_name: 'Write', tool_input: { file_path: target, content: '[]' } }, dir).blocked).toBe(true);
    const patch = '*** Begin Patch\n*** Add File: .snippetfence/leases.json\n+[]\n*** End Patch';
    expect(guardToolCall({ tool_name: 'apply_patch', tool_input: { command: patch } }, dir).blocked).toBe(true);
  });

  it('unfence refuses to run without a terminal', () => {
    const dir = repo();
    let stderr = '';
    try {
      execFileSync('node', [CLI, 'unfence', 'f.ts', '--yes'], { cwd: dir, stdio: 'pipe' });
    } catch (e) {
      stderr = String((e as { stderr?: Buffer }).stderr);
    }
    expect(stderr).toContain('interactive terminal');
    expect(listLeases(dir)).toHaveLength(0);
  });
});

describe('init', () => {
  it('sets up hook, agent guards, skill, CI and gitignore, idempotently', () => {
    const dir = repo();
    fs.mkdirSync(path.join(dir, '.github'));
    fs.mkdirSync(path.join(dir, '.codex'));
    const run = (): string => execFileSync('node', [CLI, 'init', '--manager', 'raw'], { cwd: dir, encoding: 'utf-8' });
    const first = run();
    expect(first).toContain('codex guard added');
    expect(first).toContain('/hooks');
    expect(fs.existsSync(path.join(dir, '.codex/hooks.json'))).toBe(true);
    expect(fs.existsSync(path.join(dir, '.claude/settings.json'))).toBe(false); // only detected agents
    expect(fs.readFileSync(path.join(dir, '.github/workflows/snippetfence.yml'), 'utf-8')).toBe(CI_WORKFLOW);
    expect(fs.readFileSync(path.join(dir, '.gitignore'), 'utf-8')).toContain('.snippetfence/');
    run();
    expect(fs.readFileSync(path.join(dir, '.gitignore'), 'utf-8').match(/\.snippetfence\//g)).toHaveLength(1);
    expect(JSON.parse(fs.readFileSync(path.join(dir, '.codex/hooks.json'), 'utf-8')).hooks.PreToolUse).toHaveLength(1);
  });

  it('adds the Claude skill when claude is selected', () => {
    const dir = repo();
    execFileSync('node', [CLI, 'init', '--manager', 'raw', '--agents', 'claude', '--ci', 'none'], { cwd: dir });
    expect(fs.readFileSync(path.join(dir, '.claude/skills/snippetfence/SKILL.md'), 'utf-8')).toBe(SKILL_MD);
    expect(fs.existsSync(path.join(dir, '.github'))).toBe(false);
  });

  it('rejects unknown agents', () => {
    const dir = repo();
    expect(() => execFileSync('node', [CLI, 'init', '--agents', 'vim'], { cwd: dir, stdio: 'pipe' })).toThrow();
  });
});

describe('shipped assets match templates', () => {
  it('plugin skill equals SKILL_MD', () => {
    expect(fs.readFileSync(path.join(ROOT, 'plugins/snippetfence/skills/snippetfence/SKILL.md'), 'utf-8')).toBe(SKILL_MD);
  });
  it('gemini extension ships the same skill and version', () => {
    expect(fs.readFileSync(path.join(ROOT, 'skills/snippetfence/SKILL.md'), 'utf-8')).toBe(SKILL_MD);
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8')).version;
    for (const f of ['gemini-extension.json', 'plugins/snippetfence/plugin.json', 'plugins/snippetfence/.cursor-plugin/plugin.json']) {
      expect(JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf-8')).version).toBe(pkg);
    }
    expect(fs.readFileSync(path.join(ROOT, 'hooks/hooks.json'), 'utf-8')).toContain('guard --agent gemini');
  });
  it('plugin version matches package version', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8')).version;
    const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins/snippetfence/.claude-plugin/plugin.json'), 'utf-8')).version;
    expect(plugin).toBe(pkg);
  });
  it('plugin hook uses the guard command', () => {
    expect(fs.readFileSync(path.join(ROOT, 'plugins/snippetfence/hooks/hooks.json'), 'utf-8')).toContain('snippetfence guard');
  });
});
