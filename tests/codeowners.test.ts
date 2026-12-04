import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { applyCodeownersBlock, buildCodeowners } from '../src/codeowners.js';

function proj(config?: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-co-'));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src/auth.ts'), '// @fence-begin a\nx\n// @fence-end\n');
  fs.writeFileSync(path.join(dir, 'src/pay.ts'), '// @fence-begin p\nx\n// @fence-end\n');
  fs.writeFileSync(path.join(dir, 'snippetfence.lock'), '{}');
  if (config) fs.writeFileSync(path.join(dir, 'snippetfence.yml'), config);
  return dir;
}

describe('codeowners', () => {
  it('lists fenced files and the lock with the fallback owner', () => {
    const out = buildCodeowners(proj(), ['@org/sec']);
    expect(out).toContain('/src/auth.ts @org/sec');
    expect(out).toContain('/src/pay.ts @org/sec');
    expect(out).toContain('/snippetfence.lock @org/sec');
  });

  it('uses owners from config rules over the fallback', () => {
    const out = buildCodeowners(proj('rules:\n  - paths: ["src/pay.ts"]\n    owners: ["@org/payments"]\n'), ['@org/sec']);
    expect(out).toContain('/src/pay.ts @org/payments');
    expect(out).toContain('/src/auth.ts @org/sec');
  });

  it('errors when a file has no owner', () => {
    expect(() => buildCodeowners(proj(), [])).toThrow('No owner');
  });

  it('replaces its own block and keeps the rest', () => {
    const dir = proj();
    const block1 = buildCodeowners(dir, ['@a']);
    const first = applyCodeownersBlock('* @everyone\n', block1);
    const second = applyCodeownersBlock(first, buildCodeowners(dir, ['@b']));
    expect(second.startsWith('* @everyone\n')).toBe(true);
    expect(second).toContain('@b');
    expect(second).not.toContain('@a\n');
    expect(second.match(/snippetfence-begin/g)).toHaveLength(1);
  });
});
