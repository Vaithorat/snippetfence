import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { guardToolCall, normalizeInput } from '../src/guard.js';

// Replays hook payloads from each agent (recorded where the fixture says so) through the real guard.
// When an agent changes its payload format, record a new fixture with `snippetfence debug-hook`.
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'hooks');
const FENCED = 'export const a = 1;\n// @fence-begin auth\nexport function validate() {\n  return true;\n}\n// @fence-end\nexport const b = 2;\n';

function project(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-fx-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'f.ts'), FENCED);
  fs.writeFileSync(path.join(dir, 'g.ts'), 'line1\nline2\n');
  return dir;
}

const fixtures = fs.readdirSync(DIR).filter(f => f.endsWith('.json')).sort();

describe('hook payload fixtures', () => {
  it('has fixtures for every built-in agent', () => {
    const agents = new Set(fixtures.map(f => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf-8')).agent));
    expect([...agents].sort()).toEqual(['claude', 'codex', 'cursor', 'gemini', 'windsurf']);
  });

  it.each(fixtures)('%s', name => {
    const fx = JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf-8'));
    const dir = project();
    const payload = JSON.parse(JSON.stringify(fx.payload).split('<DIR>').join(dir));
    const result = guardToolCall(normalizeInput(payload, fx.agent), dir);
    expect(result.blocked ? 'blocked' : 'allowed').toBe(fx.expect);
  });
});
