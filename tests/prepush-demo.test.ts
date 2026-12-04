import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'cli.js');
const run = (cwd: string, cmd: string, ...a: string[]): string => execFileSync(cmd, a, { cwd, encoding: 'utf-8', stdio: 'pipe' });

describe('pre-push', () => {
  it('blocks a --no-verify commit at push time and allows a clean one', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-push-'));
    const remote = path.join(root, 'remote.git');
    const dir = path.join(root, 'work');
    fs.mkdirSync(remote); run(remote, 'git', 'init', '--bare', '-q');
    fs.mkdirSync(path.join(dir, 'node_modules/.bin'), { recursive: true });
    fs.symlinkSync(CLI, path.join(dir, 'node_modules/.bin/snippetfence'));
    run(dir, 'git', 'init', '-q'); run(dir, 'git', 'config', 'user.name', 't'); run(dir, 'git', 'config', 'user.email', 't@e.c');
    run(dir, 'git', 'remote', 'add', 'origin', remote);
    fs.writeFileSync(path.join(dir, 'f.ts'), 'a\n// @fence-begin x\nk = 1\n// @fence-end\nb\n');
    run(dir, 'git', 'add', '-A', '-f'); run(dir, 'git', 'commit', '-q', '-m', 'base');
    run(dir, 'git', 'push', '-q', 'origin', 'HEAD:main');
    run(dir, 'node', CLI, 'init', '--manager', 'raw', '--agents', 'claude', '--ci', 'none');
    expect(fs.readFileSync(path.join(dir, '.git/hooks/pre-push'), 'utf-8')).toContain('snippetfence prepush');

    fs.writeFileSync(path.join(dir, 'f.ts'), 'a\n// @fence-begin x\nk = 2\n// @fence-end\nb\n');
    run(dir, 'git', 'commit', '-q', '-am', 'sneaky', '--no-verify');
    expect(() => run(dir, 'git', 'push', 'origin', 'HEAD:main')).toThrow();

    run(dir, 'git', 'reset', '-q', '--hard', 'origin/main');
    fs.writeFileSync(path.join(dir, 'f.ts'), 'a\n// @fence-begin x\nk = 1\n// @fence-end\nb2\n');
    run(dir, 'git', 'commit', '-q', '-am', 'fine', '--no-verify');
    run(dir, 'git', 'push', '-q', 'origin', 'HEAD:main');
  });
});

describe('doctor --require-guards', () => {
  it('fails when a detected agent has no guard, passes after init', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-rg-'));
    run(dir, 'git', 'init', '-q');
    fs.mkdirSync(path.join(dir, '.codex'));
    expect(() => run(dir, 'node', CLI, 'doctor', '--require-guards')).toThrow();
    run(dir, 'node', CLI, 'init', '--manager', 'raw', '--agents', 'codex', '--ci', 'none');
    run(dir, 'node', CLI, 'doctor', '--require-guards');
  });
});

describe('demo', () => {
  it('runs end to end', () => {
    const out = run(process.cwd(), 'node', CLI, 'demo');
    expect(out).toContain('BLOCKED');
    expect(out).toContain('back to its protected content');
    expect(out).toContain('fenced regions match snippetfence.lock');
  });
});
