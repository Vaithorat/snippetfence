import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { guardToolCall, normalizeInput } from '../src/guard.js';

const SRC = [
  'export const a = 1;',
  '// @fence-begin auth',
  'export function validate() {',
  '  return true;',
  '}',
  '// @fence-end',
  'export const b = 2;',
  '',
].join('\n');

function setup(): { dir: string; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-guard-'));
  const file = path.join(dir, 'f.ts');
  fs.writeFileSync(file, SRC);
  return { dir, file };
}

describe('guardToolCall', () => {
  it('blocks Edit inside a fenced region', () => {
    const { dir, file } = setup();
    const r = guardToolCall({ tool_name: 'Edit', tool_input: { file_path: file, old_string: 'return true;', new_string: 'return false;' } }, dir);
    expect(r.blocked).toBe(true);
    expect(r.message).toContain('f.ts:2-6');
  });

  it('blocks Edit that removes a fence marker', () => {
    const { dir, file } = setup();
    const r = guardToolCall({ tool_name: 'Edit', tool_input: { file_path: file, old_string: '// @fence-end\n', new_string: '' } }, dir);
    expect(r.blocked).toBe(true);
  });

  it('allows Edit outside the region', () => {
    const { dir, file } = setup();
    const r = guardToolCall({ tool_name: 'Edit', tool_input: { file_path: file, old_string: 'b = 2', new_string: 'b = 3' } }, dir);
    expect(r.blocked).toBe(false);
  });

  it('blocks MultiEdit when one edit touches the region', () => {
    const { dir, file } = setup();
    const r = guardToolCall({ tool_name: 'MultiEdit', tool_input: { file_path: file, edits: [{ old_string: 'a = 1' }, { old_string: 'validate' }] } }, dir);
    expect(r.blocked).toBe(true);
  });

  it('blocks Write that changes the fenced block', () => {
    const { dir, file } = setup();
    const r = guardToolCall({ tool_name: 'Write', tool_input: { file_path: file, content: SRC.replace('return true', 'return false') } }, dir);
    expect(r.blocked).toBe(true);
  });

  it('allows Write that keeps the fenced block intact', () => {
    const { dir, file } = setup();
    const r = guardToolCall({ tool_name: 'Write', tool_input: { file_path: file, content: SRC.replace('b = 2', 'b = 3') } }, dir);
    expect(r.blocked).toBe(false);
  });

  it('allows new files and files without fences', () => {
    const { dir } = setup();
    expect(guardToolCall({ tool_name: 'Write', tool_input: { file_path: path.join(dir, 'new.ts'), content: 'x' } }, dir).blocked).toBe(false);
    fs.writeFileSync(path.join(dir, 'plain.ts'), 'const x = 1;\n');
    expect(guardToolCall({ tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'plain.ts'), old_string: 'x' } }, dir).blocked).toBe(false);
  });

  it('allows unmatched Edit anchors (tool will fail by itself)', () => {
    const { dir, file } = setup();
    expect(guardToolCall({ tool_name: 'Edit', tool_input: { file_path: file, old_string: 'nope' } }, dir).blocked).toBe(false);
  });

  it('blocks Delete of a fenced file', () => {
    const { dir, file } = setup();
    expect(guardToolCall({ tool_name: 'Delete', tool_input: { file_path: file } }, dir).blocked).toBe(true);
  });
});

describe('codex apply_patch', () => {
  const patch = (body: string, file = 'f.ts'): { tool_name: string; tool_input: { command: string } } => ({
    tool_name: 'apply_patch',
    tool_input: { command: `*** Begin Patch\n*** Update File: ${file}\n${body}\n*** End Patch` },
  });

  it('blocks a patch that changes a fenced line', () => {
    const { dir } = setup();
    const r = guardToolCall(patch('@@\n-  return true;\n+  return false;'), dir);
    expect(r.blocked).toBe(true);
  });

  it('blocks a pure insertion inside the fence', () => {
    const { dir } = setup();
    const r = guardToolCall(patch('@@\n export function validate() {\n+  console.log(1);\n   return true;'), dir);
    expect(r.blocked).toBe(true);
  });

  it('allows a patch outside the fence, including right after the end marker', () => {
    const { dir } = setup();
    expect(guardToolCall(patch('@@\n-export const b = 2;\n+export const b = 3;'), dir).blocked).toBe(false);
    expect(guardToolCall(patch('@@\n // @fence-end\n+export const c = 0;\n export const b = 2;'), dir).blocked).toBe(false);
  });

  it('blocks deleting or moving a fenced file', () => {
    const { dir } = setup();
    expect(guardToolCall({ tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Delete File: f.ts\n*** End Patch' } }, dir).blocked).toBe(true);
    expect(guardToolCall(patch('*** Move to: g.ts\n@@\n-export const a = 1;\n+export const a = 2;'), dir).blocked).toBe(true);
  });
});

describe('normalizeInput', () => {
  it('maps gemini write_file and replace', () => {
    const { dir, file } = setup();
    const w = normalizeInput({ tool_name: 'write_file', tool_input: { file_path: file, content: SRC.replace('return true', 'return false') } }, 'gemini');
    expect(guardToolCall(w, dir).blocked).toBe(true);
    const e = normalizeInput({ tool_name: 'replace', tool_input: { file_path: file, old_string: 'b = 2', new_string: 'b = 3' } }, 'gemini');
    expect(guardToolCall(e, dir).blocked).toBe(false);
  });

  it('maps windsurf pre_write_code', () => {
    const { dir, file } = setup();
    const w = normalizeInput({ tool_info: { file_path: file, edits: [{ old_string: 'return true;', new_string: 'return false;' }] } }, 'windsurf');
    expect(guardToolCall(w, dir).blocked).toBe(true);
  });

  it('maps cursor Write/Edit/Delete payloads', () => {
    const { dir, file } = setup();
    const w = normalizeInput({ tool_name: 'Write', tool_input: { path: file, contents: SRC.replace('return true', 'return false') } }, 'cursor');
    expect(guardToolCall(w, dir).blocked).toBe(true);
    expect(guardToolCall(normalizeInput({ tool_name: 'Delete', tool_input: { path: file } }, 'cursor'), dir).blocked).toBe(true);
  });
});
