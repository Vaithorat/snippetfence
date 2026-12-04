import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkStagedChanges } from '../src/enforcer.js';
import { parseFenceMeta, parseRepo } from '../src/parser.js';
import { validateConfig } from '../src/config.js';
import { guardToolCall, normalizeCustom } from '../src/guard.js';
import { runDoctor } from '../src/doctor.js';
import { installAgentGuard } from '../src/agents.js';
import { restoreFenced } from '../src/restore.js';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'cli.js');
const git = (dir: string, ...a: string[]): string => execFileSync('git', a, { cwd: dir, encoding: 'utf-8', stdio: 'pipe' });
const w = (dir: string, f: string, c: string): void => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), c); };
function repo(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-pol-'));
  git(dir, 'init'); git(dir, 'config', 'user.name', 't'); git(dir, 'config', 'user.email', 't@e.c');
  for (const [f, c] of Object.entries(files)) w(dir, f, c);
  git(dir, 'add', '.'); git(dir, 'commit', '-m', 'init');
  return dir;
}
const fenced = (head: string, body = 'k = 1'): string => 'a\n// @fence-begin ' + head + '\n' + body + '\n// @fence-end\nb\n';

describe('fence metadata', () => {
  it('parses owner, expires and allow-if tokens', () => {
    expect(parseFenceMeta('auth owner=@org/sec owner=@bob expires=2027-03-01 allow-if=sec-tests')).toEqual({ owners: ['@org/sec', '@bob'], expires: '2027-03-01', allowIf: 'sec-tests' });
    expect(parseFenceMeta(undefined)).toEqual({ owners: [], expires: undefined, allowIf: undefined });
  });
  it('feeds owners into regions and doctor flags expired fences', () => {
    const dir = repo({ 'f.ts': fenced('x owner=@sec expires=2020-01-01') });
    expect(parseRepo(dir)[0].owners).toEqual(['@sec']);
    expect(runDoctor(dir).expiredFences[0]).toContain('f.ts:2');
  });
});

describe('allow-if checks', () => {
  const cfg = (cmd: string): string => 'checks:\n  sec: "' + cmd + '"\n';
  it('lets a change through when the named check passes, blocks when it fails or is unknown', () => {
    for (const [cmd, label, ok] of [['true', 'sec', true], ['false', 'sec', false], ['true', 'nope', false]] as const) {
      const dir = repo({ 'snippetfence.yml': cfg(cmd), 'f.ts': fenced('x allow-if=' + label) });
      w(dir, 'f.ts', fenced('x allow-if=' + label, 'k = 2'));
      git(dir, 'add', '.');
      expect(checkStagedChanges(dir).passed, cmd + label).toBe(ok);
    }
  });
  it('the edit guard and restore leave allow-if regions to the commit check', () => {
    const dir = repo({ 'snippetfence.yml': cfg('false'), 'f.ts': fenced('x allow-if=sec') });
    const edit = { tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'f.ts'), old_string: 'k = 1', new_string: 'k = 2' } };
    expect(guardToolCall(edit, dir).blocked).toBe(false);
    w(dir, 'f.ts', fenced('x allow-if=sec', 'k = 2'));
    expect(restoreFenced(dir)).toEqual([]);
  });
});

describe('extends', () => {
  it('merges base rules, checks and hide underneath the local file', () => {
    const dir = repo({
      'policies/base.yml': 'checks:\n  a: "true"\nhide:\n  - "secrets/**"\nrules:\n  - paths: ["src/**"]\n    protect: true\n',
      'snippetfence.yml': 'extends: ./policies/base.yml\nchecks:\n  b: "true"\n',
      'src/a.ts': 'x\n',
    });
    const v = validateConfig(dir);
    expect(v.valid).toBe(true);
    expect(Object.keys(v.config.checks).sort()).toEqual(['a', 'b']);
    expect(v.config.hide).toEqual(['secrets/**']);
    expect(parseRepo(dir).some(r => r.reason === 'config: protected file')).toBe(true);
  });
});

describe('declarative adapters', () => {
  const spec = { tool: 'action', file: 'args.path', content: 'args.body', old: 'args.find', new: 'args.replace', command: 'args.cmd', write_tools: ['put'], edit_tools: ['patch'], shell_tools: ['run'] };
  it('maps a made-up agent payload onto the guard', () => {
    const dir = repo({ 'f.ts': fenced('x') });
    const file = path.join(dir, 'f.ts');
    expect(guardToolCall(normalizeCustom({ action: 'patch', args: { path: file, find: 'k = 1', replace: 'k = 2' } }, spec), dir).blocked).toBe(true);
    expect(guardToolCall(normalizeCustom({ action: 'put', args: { path: file, body: 'z' } }, spec), dir).blocked).toBe(true);
    expect(guardToolCall(normalizeCustom({ action: 'run', args: { cmd: 'git commit --no-verify' } }, spec), dir).blocked).toBe(true);
    expect(guardToolCall(normalizeCustom({ action: 'think', args: {} }, spec), dir).blocked).toBe(false);
  });
  it('guard --agent <name> picks the adapter from snippetfence.yml', () => {
    const dir = repo({ 'snippetfence.yml': 'adapters:\n  mine:\n    tool: action\n    file: args.path\n    old: args.find\n    edit_tools: [patch]\n', 'f.ts': fenced('x') });
    const payload = JSON.stringify({ action: 'patch', args: { path: path.join(dir, 'f.ts'), find: 'k = 1' } });
    let code = 0;
    try { execFileSync('node', [CLI, 'guard', '--agent', 'mine'], { cwd: dir, input: payload, stdio: 'pipe' }); } catch (e) { code = (e as { status: number }).status; }
    expect(code).toBe(2);
  });
  it('debug-hook records the payload', () => {
    const dir = repo({ 'f.ts': 'x\n' });
    execFileSync('node', [CLI, 'debug-hook', '--agent', 'x'], { cwd: dir, input: '{"a":1}', stdio: 'pipe' });
    const common = path.resolve(dir, git(dir, 'rev-parse', '--git-common-dir').trim());
    expect(fs.readFileSync(path.join(common, 'snippetfence/hook-payloads.jsonl'), 'utf-8')).toContain('"a":1');
  });
});

describe('read protection', () => {
  it('hides files by glob and by @fence-hide, for Read and shell reads', () => {
    const dir = repo({ 'snippetfence.yml': 'hide:\n  - "secrets/**"\n  - ".env"\n', 'secrets/k.txt': 'S', '.env': 'A=1', 'open.ts': 'x', 'marked.ts': '// @fence-hide pii\nx\n' });
    const read = (f: string): boolean => guardToolCall({ tool_name: 'Read', tool_input: { file_path: path.join(dir, f) } }, dir).blocked;
    expect(read('secrets/k.txt')).toBe(true);
    expect(read('.env')).toBe(true);
    expect(read('marked.ts')).toBe(true);
    expect(read('open.ts')).toBe(false);
    const sh = (c: string): boolean => guardToolCall({ tool_name: 'Bash', tool_input: { command: c } }, dir).blocked;
    expect(sh('cat .env')).toBe(true);
    expect(sh('head -5 secrets/k.txt')).toBe(true);
    expect(sh('git add .env.example')).toBe(false);
    expect(sh('cat open.ts')).toBe(false);
  });
  it('init --read-guard adds the read tool to the matcher', () => {
    const dir = repo({ 'f.ts': 'x' });
    installAgentGuard(dir, 'claude', { read: true });
    expect(fs.readFileSync(path.join(dir, '.claude/settings.json'), 'utf-8')).toContain('Edit|Write|MultiEdit|Bash|Read');
  });
});
