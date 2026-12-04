import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { findSymbolRanges } from '../src/symbols.js';
import { parseRepo } from '../src/parser.js';
import { validateConfig } from '../src/config.js';
import { guardToolCall } from '../src/guard.js';

const TS = [
  'export function charge(amount: number) {',
  '  const s = "}"; // brace in string',
  '  if (amount > 0) {',
  '    return s;',
  '  }',
  '  return null;',
  '}',
  '',
  'export class Vault {',
  '  open(code: string): boolean {',
  '    return code === "x";',
  '  }',
  '  close() { return 1; }',
  '}',
  '',
  'export const LIMIT = 100;',
  'export const cfg = {',
  '  a: 1,',
  '};',
].join('\n');

describe('findSymbolRanges', () => {
  const lines = TS.split('\n');
  it('finds functions, classes, methods and consts', () => {
    expect(findSymbolRanges(lines, 'a.ts', 'charge')).toEqual([[1, 7]]);
    expect(findSymbolRanges(lines, 'a.ts', 'Vault')).toEqual([[9, 14]]);
    expect(findSymbolRanges(lines, 'a.ts', 'open')).toEqual([[10, 12]]);
    expect(findSymbolRanges(lines, 'a.ts', 'LIMIT')).toEqual([[16, 16]]);
    expect(findSymbolRanges(lines, 'a.ts', 'cfg')).toEqual([[17, 19]]);
  });
  it('does not match calls or substrings', () => {
    expect(findSymbolRanges(['const x = charge(1);', 'chargeMore();'], 'a.ts', 'charge')).toEqual([]);
  });
  it('uses indentation for python', () => {
    const py = ['def keep():', '    x = 1', '', '    return x', 'def other():', '    pass'];
    expect(findSymbolRanges(py, 'a.py', 'keep')).toEqual([[1, 4]]);
  });
});

function proj(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-prot-'));
  fs.mkdirSync(path.join(dir, 'src/auth'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src/auth/token.ts'), 'export const a = 1;\nexport const b = 2;\n');
  fs.writeFileSync(path.join(dir, 'src/pay.ts'), TS);
  fs.writeFileSync(path.join(dir, 'snippetfence.yml'), 'rules:\n  - paths: ["src/auth/**"]\n    protect: true\n  - paths: ["src/pay.ts"]\n    protect: [charge, open]\n');
  return dir;
}

describe('config-declared protection', () => {
  it('turns protect rules into regions', () => {
    const dir = proj();
    const regions = parseRepo(dir).map(r => path.relative(dir, r.filePath) + ':' + r.startLine + '-' + r.endLine + ':' + r.reason);
    expect(regions).toContain('src/auth/token.ts:1-2:config: protected file');
    expect(regions).toContain('src/pay.ts:1-7:config: symbol charge');
    expect(regions).toContain('src/pay.ts:10-12:config: symbol open');
  });

  it('the edit guard honors them without any markers', () => {
    const dir = proj();
    const file = path.join(dir, 'src/pay.ts');
    expect(guardToolCall({ tool_name: 'Edit', tool_input: { file_path: file, old_string: 'return null;', new_string: 'return 0;' } }, dir).blocked).toBe(true);
    expect(guardToolCall({ tool_name: 'Edit', tool_input: { file_path: file, old_string: 'LIMIT = 100', new_string: 'LIMIT = 5' } }, dir).blocked).toBe(false);
    expect(guardToolCall({ tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'src/auth/token.ts'), old_string: 'b = 2', new_string: 'b = 3' } }, dir).blocked).toBe(true);
  });

  it('rejects a bad protect value', () => {
    const dir = proj();
    fs.writeFileSync(path.join(dir, 'snippetfence.yml'), 'rules:\n  - paths: ["x"]\n    protect: 5\n');
    expect(validateConfig(dir).valid).toBe(false);
  });
});
