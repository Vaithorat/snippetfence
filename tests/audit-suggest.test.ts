import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { logEvent, readEvents, summarize } from '../src/audit.js';
import { suggestFences } from '../src/suggest.js';

const tmp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-as-'));

describe('audit', () => {
  it('appends and summarizes events', () => {
    const dir = tmp();
    expect(summarize(readEvents(dir))).toContain('No blocked');
    logEvent(dir, { event: 'blocked', agent: 'claude', tool: 'Edit', files: ['a.ts'] });
    logEvent(dir, { event: 'blocked', agent: 'codex', tool: 'apply_patch', files: ['a.ts'] });
    logEvent(dir, { event: 'reverted', agent: 'claude', tool: 'Bash', files: ['b.ts'] });
    const text = summarize(readEvents(dir));
    expect(text).toContain('3 attempt(s)');
    expect(text).toMatch(/2\s+a\.ts/);
    expect(text).toMatch(/2\s+claude/);
  });
});

describe('suggest', () => {
  it('points at risky functions, skips fenced files and tests', () => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, 'src'));
    fs.mkdirSync(path.join(dir, 'tests'));
    const risky = 'export function validateToken(token: string) {\n  const jwt = decode(token);\n  if (!jwt.session) return false;\n  return checkPassword(jwt.password);\n}\n\nexport function add(a: number, b: number) {\n  return a + b;\n}\n';
    fs.writeFileSync(path.join(dir, 'src/auth.ts'), risky);
    fs.writeFileSync(path.join(dir, 'src/fenced.ts'), '// @fence-begin x\n' + risky + '// @fence-end\n');
    fs.writeFileSync(path.join(dir, 'tests/auth.test.ts'), risky);
    const s = suggestFences(dir, 3);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ file: 'src/auth.ts', symbol: 'validateToken', start: 1, end: 5 });
    expect(s[0].topics[0]).toBe('auth');
  });
});
