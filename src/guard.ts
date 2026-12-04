import * as fs from 'node:fs';
import * as path from 'node:path';
import fg from 'fast-glob';
import { loadConfig, matchesAnyPattern, toRepoRelativePath } from './config.js';
import { parseFile } from './parser.js';
import { leasedPaths } from './lease.js';
import type { AdapterSpec, ProtectedRegion } from './types.js';

export type GuardAgent = 'claude' | 'cursor' | 'codex' | 'gemini' | 'windsurf' | (string & {});

export interface GuardInput {
  tool_name?: string;
  tool_input?: {
    file_path?: string;
    old_string?: string;
    new_string?: string;
    replace_all?: boolean;
    content?: string;
    edits?: { old_string?: string; replace_all?: boolean }[];
    command?: string; // codex apply_patch, Bash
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
  if (input.tool_name === 'Bash') return toolInput.command ? guardBash(toolInput.command, cwd) : { blocked: false };
  if (input.tool_name === 'Read') {
    return toolInput.file_path && isHidden(cwd, path.resolve(cwd, toolInput.file_path)) ? HIDE_BLOCK : { blocked: false };
  }
  if (input.tool_name === 'apply_patch' && toolInput.command) return guardPatch(toolInput.command, cwd);
  if (!toolInput.file_path) return { blocked: false };

  const filePath = path.resolve(cwd, toolInput.file_path);
  if (touchesSelf(filePath)) return SELF_BLOCK;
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

const SELF_PROTECTED = [
  /(^|\/)\.(claude|codex|gemini|cursor|windsurf)\/(settings(\.local)?\.json|hooks\.json|hooks\/|config\.toml)/,
  /(^|\/)\.git\//,
  /(^|\/)\.snippetfence(\/|$)/,
  /(^|\/)snippetfence\.(lock|yml)$|(^|\/)\.snippetfencerules$/,
  /(^|\/)\.github\/workflows\/snippetfence\.yml$/,
];
const HOOK_FILES = /(^|\/)(\.husky\/[^/]+|\.pre-commit-config\.yaml|lefthook\.ya?ml)$/;

const SELF_BLOCK: GuardResult = {
  blocked: true,
  message: 'snippetfence: BLOCKED. This file configures snippetfence itself (hooks, lock, policy or approvals), so agents cannot change it. Ask the user to make the change.',
};

const HIDE_BLOCK: GuardResult = {
  blocked: true,
  message: 'snippetfence: BLOCKED. This file is hidden from agents (it holds secrets or sensitive data). Do not read it by any route; ask the user for what you need, or `npx snippetfence request <file>`.',
};

// A file is hidden by a `hide` glob in snippetfence.yml, or by an @fence-hide marker anywhere in it
function isHidden(cwd: string, abs: string): boolean {
  if (leasedPaths(cwd).has(abs)) return false;
  try {
    if (matchesAnyPattern(toRepoRelativePath(cwd, abs), loadConfig(cwd).hide)) return true;
    return fs.existsSync(abs) && fs.statSync(abs).size < 2_000_000 && fs.readFileSync(abs, 'utf-8').includes('@fence-hide');
  } catch {
    return false;
  }
}

// ponytail: best effort. Shell commands that name a hidden file (by path or file name) are blocked; a
// command that builds the name at runtime or reads the file via a glob gets through.
function mentionsHidden(command: string, cwd: string): boolean {
  try {
    const hide = loadConfig(cwd).hide;
    if (hide.length === 0) return false;
    const leased = leasedPaths(cwd);
    return fg.sync(hide, { cwd, dot: true, absolute: true }).some(abs => {
      if (leased.has(abs)) return false;
      const name = path.basename(abs).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp('(^|[\\s/"\'=])' + name + '($|[\\s"\';|&)])').test(command);
    });
  } catch {
    return false;
  }
}

function touchesSelf(abs: string): boolean {
  const p = abs.split(path.sep).join('/');
  if (SELF_PROTECTED.some(re => re.test(p))) return true;
  try {
    return HOOK_FILES.test(p) && fs.readFileSync(abs, 'utf-8').includes('snippetfence');
  } catch {
    return false;
  }
}

const BASH_PATHS = /\.husky|\.git\/hooks|\.(claude|codex|gemini|cursor|windsurf)\/(settings|hooks)|\.snippetfence|snippetfence\.(lock|yml)|\.git\/snippetfence/;
const BASH_WRITES = />|\b(rm|mv|cp|sed|tee|chmod|truncate|dd|ln|perl|python3?|node|ruby)\b/;
const BASH_RULES: [RegExp, string][] = [
  [/--no-?verify\b/, 'skipping git hooks'],
  [/\bgit\s+commit\b[^;&|\n]*\s-[a-zA-Z]*n[a-zA-Z]*(\s|$)/, 'skipping git hooks'],
  [/core\.hooksPath/, 'redirecting git hooks'],
  [/\bHUSKY=0\b|\bSKIP=\S*snippetfence|\bSNIPPETFENCE_DISABLE/, 'disabling hooks'],
  [/\bsnippetfence\s+(unfence|lock|approve|deny)\b/, 'a human-only snippetfence command'],
];

export function guardBash(command: string, cwd?: string): GuardResult {
  const hit = BASH_RULES.find(([re]) => re.test(command))?.[1]
    ?? (BASH_PATHS.test(command) && BASH_WRITES.test(command) ? 'writing to snippetfence or hook configuration' : undefined);
  if (!hit) return cwd && mentionsHidden(command, cwd) ? HIDE_BLOCK : { blocked: false };
  return { blocked: true, message: 'snippetfence: BLOCKED. This command would bypass or weaken snippetfence (' + hit + '). Ask the user to run it themselves.' };
}

function loadFenced(filePath: string, cwd: string): { regions: ProtectedRegion[]; lines: string[]; content: string } | null {
  if (!fs.existsSync(filePath) || leasedPaths(cwd).has(filePath)) return null;
  try {
    const regions = parseFile(filePath, cwd).filter(r => r.severity === 'error' && !r.allowIf);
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
      'Do not edit it, work around it, or touch the fence markers. Run `npx snippetfence request <file> --reason "why"`, then tell the user to approve it with `npx snippetfence approve <id>` in their own terminal.',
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
    if (touchesSelf(file)) return SELF_BLOCK;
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
const GEMINI_TOOLS: Record<string, string> = { write_file: 'Write', replace: 'Edit', run_shell_command: 'Bash', read_file: 'Read' };

export function normalizeInput(raw: Record<string, any>, agent: GuardAgent): GuardInput {
  const ti = raw.tool_input ?? {};
  switch (agent) {
    case 'gemini':
      return { cwd: raw.cwd, tool_name: GEMINI_TOOLS[raw.tool_name] ?? 'Edit', tool_input: ti };
    case 'windsurf': {
      const info = raw.tool_info ?? {};
      return { tool_name: 'MultiEdit', tool_input: { file_path: info.file_path, edits: info.edits } };
    }
    case 'cursor':
      if (raw.tool_name === 'Shell') return { cwd: raw.cwd, tool_name: 'Bash', tool_input: ti };
      if (raw.tool_name === 'Read') return { cwd: raw.cwd, tool_name: 'Read', tool_input: { file_path: ti.file_path ?? ti.path ?? ti.target_file } };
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

const dig = (obj: unknown, dotted?: string): unknown => (dotted ? dotted.split('.').reduce<any>((o, k) => o?.[k], obj) : undefined);

// Declarative adapter from snippetfence.yml `adapters:`, so a new agent needs config, not a release
export function normalizeCustom(raw: Record<string, any>, spec: AdapterSpec): GuardInput {
  const name = String(dig(raw, spec.tool ?? 'tool_name') ?? '');
  const kind = spec.write_tools?.includes(name) ? 'Write'
    : spec.delete_tools?.includes(name) ? 'Delete'
    : spec.shell_tools?.includes(name) ? 'Bash'
    : spec.read_tools?.includes(name) ? 'Read'
    : spec.edit_tools?.includes(name) ? 'Edit' : undefined;
  if (!kind) return {};
  const str = (p?: string): string | undefined => {
    const v = dig(raw, p);
    return typeof v === 'string' ? v : undefined;
  };
  return {
    tool_name: kind,
    cwd: str(spec.cwd) ?? raw.cwd,
    tool_input: { file_path: str(spec.file), old_string: str(spec.old), new_string: str(spec.new), content: str(spec.content), command: str(spec.command) },
  };
}
