import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseFile } from './parser.js';
import { isLeaseStore, leasedPaths } from './lease.js';
import type { ProtectedRegion } from './types.js';

export type GuardAgent = 'claude' | 'cursor' | 'codex' | 'gemini' | 'windsurf';

export interface GuardInput {
  tool_name?: string;
  tool_input?: {
    file_path?: string;
    old_string?: string;
    new_string?: string;
    replace_all?: boolean;
    content?: string;
    edits?: { old_string?: string; replace_all?: boolean }[];
    command?: string; // codex apply_patch
  };
  cwd?: string;
}

export interface GuardResult {
  blocked: boolean;
  message?: string;
}

// ponytail: guards Edit/Write/MultiEdit only; Bash writes (sed, mv) are left to the pre-commit hook and CI
export function guardToolCall(input: GuardInput, fallbackCwd: string): GuardResult {
  const toolInput = input.tool_input ?? {};
  const cwd = input.cwd ?? fallbackCwd;
  if (input.tool_name === 'apply_patch' && toolInput.command) return guardPatch(toolInput.command, cwd);
  if (!toolInput.file_path) return { blocked: false };

  const filePath = path.resolve(cwd, toolInput.file_path);
  if (isLeaseStore(cwd, filePath)) return STORE_BLOCK;
  const loaded = loadFenced(filePath, cwd);
  if (!loaded) return { blocked: false };
  const { regions, lines, content } = loaded;
  const touched = new Set<ProtectedRegion>();

  if (input.tool_name === 'Delete') {
    regions.forEach(r => touched.add(r));
  } else if (input.tool_name === 'Write') {
    const next = toolInput.content ?? '';
    for (const region of regions) {
      const block = lines.slice(region.startLine - 1, region.endLine).join('\n');
      if (!next.includes(block)) touched.add(region);
    }
  } else {
    const edits = input.tool_name === 'MultiEdit' ? toolInput.edits ?? [] : [toolInput];
    for (const edit of edits) {
      if (!edit.old_string) continue;
      for (const [start, end] of findLineRanges(content, edit.old_string)) {
        for (const region of regions) {
          if (start <= region.endLine && end >= region.startLine) touched.add(region);
        }
      }
    }
  }

  return report(new Map([[filePath, touched]]), cwd);
}

const STORE_BLOCK: GuardResult = {
  blocked: true,
  message: 'snippetfence: BLOCKED. .snippetfence/ holds human approvals and cannot be edited by agents. Ask the user to run `snippetfence unfence <file>` themselves.',
};

function loadFenced(filePath: string, cwd: string): { regions: ProtectedRegion[]; lines: string[]; content: string } | null {
  if (!fs.existsSync(filePath) || leasedPaths(cwd).has(filePath)) return null;
  try {
    const regions = parseFile(filePath, cwd).filter(r => r.severity === 'error');
    if (regions.length === 0) return null;
    const content = fs.readFileSync(filePath, 'utf-8');
    return { regions, lines: content.split('\n'), content };
  } catch {
    return null;
  }
}

function report(touchedByFile: Map<string, Set<ProtectedRegion>>, cwd: string): GuardResult {
  const list = [...touchedByFile].flatMap(([file, regions]) =>
    [...regions].map(r => `  ${path.relative(cwd, file)}:${r.startLine}-${r.endLine}${r.reason ? ` (${r.reason})` : ''}`));
  if (list.length === 0) return { blocked: false };
  return {
    blocked: true,
    message: [
      'snippetfence: BLOCKED. This edit touches a protected region:',
      ...list,
      'Do not edit it and do not remove the fence markers. Tell the user which region needs to change and ask them to unfence it themselves.',
    ].join('\n'),
  };
}

// Codex apply_patch: "*** Update File: p" sections with @@ hunks of ' ', '-', '+' lines
function guardPatch(patch: string, cwd: string): GuardResult {
  const touchedByFile = new Map<string, Set<ProtectedRegion>>();
  const touch = (file: string, r: ProtectedRegion): void => {
    touchedByFile.set(file, (touchedByFile.get(file) ?? new Set()).add(r));
  };

  for (const section of patch.split(/^(?=\*\*\* (?:Update|Add|Delete) File: )/m)) {
    const head = section.match(/^\*\*\* (Update|Add|Delete) File: (.+)$/m);
    if (!head) continue;
    const file = path.resolve(cwd, head[2].trim());
    if (isLeaseStore(cwd, file)) return STORE_BLOCK;
    const loaded = loadFenced(file, cwd);
    if (!loaded) continue;
    const { regions, lines } = loaded;
    const body = section.split('\n').slice(1);

    if (head[1] === 'Delete' || /^\*\*\* Move to: /m.test(section)) {
      regions.forEach(r => touch(file, r));
      continue;
    }
    if (head[1] === 'Add') { // overwrites an existing fenced file
      const next = body.filter(l => l.startsWith('+')).map(l => l.slice(1)).join('\n');
      for (const r of regions) {
        if (!next.includes(lines.slice(r.startLine - 1, r.endLine).join('\n'))) touch(file, r);
      }
      continue;
    }

    const hunks: string[][] = [];
    for (const line of body) {
      if (line.startsWith('@@')) hunks.push([]);
      else if (/^[ +-]/.test(line) || line === '') (hunks[hunks.length - 1] ?? hunks[hunks.push([]) - 1]).push(line);
    }
    for (const hunk of hunks) {
      const old = hunk.filter(l => !l.startsWith('+')).map(l => l.slice(1));
      let n = findSequence(lines, old); // 0-based index of the first old line
      if (n < 0) n = old.length === 0 ? lines.length : -1;
      if (n < 0) continue; // codex itself will reject a patch that does not apply
      for (const l of hunk) {
        if (l.startsWith('+')) {
          // inserted between line n and n+1 (1-based); inside a fence if after begin marker and before end marker
          regions.filter(r => r.startLine <= n && n < r.endLine).forEach(r => touch(file, r));
        } else {
          if (l.startsWith('-')) regions.filter(r => r.startLine <= n + 1 && n + 1 <= r.endLine).forEach(r => touch(file, r));
          n++;
        }
      }
    }
  }
  return report(touchedByFile, cwd);
}

function findSequence(lines: string[], seq: string[]): number {
  if (seq.length === 0) return -1;
  for (const norm of [(s: string) => s, (s: string) => s.trimEnd(), (s: string) => s.trim()]) {
    for (let i = 0; i + seq.length <= lines.length; i++) {
      if (seq.every((s, j) => norm(lines[i + j]) === norm(s))) return i;
    }
  }
  return -1;
}

// Map each agent's hook payload onto the Claude-shaped GuardInput
export function normalizeInput(raw: Record<string, any>, agent: GuardAgent): GuardInput {  const ti = raw.tool_input ?? {};
  switch (agent) {
    case 'gemini':
      return { cwd: raw.cwd, tool_name: raw.tool_name === 'write_file' ? 'Write' : 'Edit', tool_input: ti };
    case 'windsurf': {
      const info = raw.tool_info ?? {};
      return { tool_name: 'MultiEdit', tool_input: { file_path: info.file_path, edits: info.edits } };
    }
    case 'cursor':
      return {
        cwd: raw.cwd,
        tool_name: raw.tool_name === 'Delete' ? 'Delete' : ti.edits ? 'MultiEdit' : ti.old_string !== undefined ? 'Edit' : 'Write',
        tool_input: {
          ...ti,
          file_path: ti.file_path ?? ti.path ?? ti.target_file,
          content: ti.content ?? ti.contents ?? ti.file_text,
        },
      };
    default:
      return raw;
  }
}

// 1-based inclusive line ranges of every occurrence of needle in content
function findLineRanges(content: string, needle: string): [number, number][] {
  const ranges: [number, number][] = [];
  const span = needle.replace(/\n$/, '').split('\n').length - 1;
  for (let i = content.indexOf(needle); i !== -1; i = content.indexOf(needle, i + 1)) {
    const start = content.slice(0, i).split('\n').length;
    ranges.push([start, start + span]);
  }
  return ranges;
}
