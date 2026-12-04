import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { guardCommand, installAgentGuard, isAgentGuardInstalled } from '../src/agents.js';

describe('hook command form', () => {
  it('uses npx when snippetfence is not installed locally', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-lat-'));
    expect(guardCommand('claude', dir)).toBe('npx snippetfence guard');
    expect(guardCommand('codex', dir)).toBe('npx snippetfence guard --agent codex');
  });

  it.skipIf(process.platform === 'win32')('calls node directly when installed locally, and stays detectable and idempotent', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-lat-'));
    fs.mkdirSync(path.join(dir, 'node_modules/snippetfence/dist'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'node_modules/snippetfence/dist/cli.js'), '');
    expect(guardCommand('claude', dir)).toContain('node "$(git rev-parse --show-toplevel)/node_modules/snippetfence/dist/cli.js" guard');
    installAgentGuard(dir, 'claude');
    expect(isAgentGuardInstalled(dir, 'claude')).toBe(true);
    installAgentGuard(dir, 'claude');
    const hooks = JSON.parse(fs.readFileSync(path.join(dir, '.claude/settings.json'), 'utf-8')).hooks;
    expect(hooks.PreToolUse).toHaveLength(1);
    expect(hooks.PostToolUse).toHaveLength(1);
  });
});
