import * as fs from 'node:fs';
import * as path from 'node:path';

export const AGENT_NAMES = ['claude', 'codex', 'cursor', 'gemini', 'windsurf'] as const;
export type AgentName = (typeof AGENT_NAMES)[number];

interface AgentSpec {
  markers: string[]; // files/dirs whose presence means the agent is used in this repo
  file: string;
  event: string;
  entry: (command: string) => Record<string, unknown>;
  base?: Record<string, unknown>;
  // extra hook that reverts shell writes the edit guard cannot see
  post?: { event: string; args: string; entry: (command: string) => Record<string, unknown> };
}

const claudeStyle = (matcher: string, extra: Record<string, unknown> = {}) => (command: string) =>
  ({ matcher, hooks: [{ type: 'command', command, ...extra }] });

const SPECS: Record<AgentName, AgentSpec> = {
  claude: { markers: ['.claude', 'CLAUDE.md'], file: '.claude/settings.json', event: 'PreToolUse', entry: claudeStyle('Edit|Write|MultiEdit|Bash'),
    post: { event: 'PostToolUse', args: 'restore --hook', entry: claudeStyle('Bash') } },
  codex: { markers: ['.codex'], file: '.codex/hooks.json', event: 'PreToolUse', entry: claudeStyle('apply_patch|Bash', { statusMessage: 'Checking snippetfence' }),
    post: { event: 'PostToolUse', args: 'restore --hook --agent codex', entry: claudeStyle('Bash') } },
  gemini: { markers: ['.gemini', 'GEMINI.md'], file: '.gemini/settings.json', event: 'BeforeTool', entry: claudeStyle('write_file|replace|run_shell_command') },
  cursor: { markers: ['.cursor', '.cursorrules'], file: '.cursor/hooks.json', event: 'preToolUse', base: { version: 1 }, entry: command => ({ command, matcher: 'Write|Delete|Shell', failClosed: true }) },
  windsurf: { markers: ['.windsurf', '.windsurfrules'], file: '.windsurf/hooks.json', event: 'pre_write_code', entry: command => ({ command }) },
};

// Hooks run on every tool call, and npx adds ~270 ms each time. When snippetfence is installed in the project
// (POSIX shells only) call it directly through node instead.
function binary(cwd?: string): string {
  if (cwd && process.platform !== 'win32' && fs.existsSync(path.join(cwd, 'node_modules', 'snippetfence', 'dist', 'cli.js'))) {
    return 'node "$(git rev-parse --show-toplevel)/node_modules/snippetfence/dist/cli.js"';
  }
  return 'npx snippetfence';
}

export function guardCommand(agent: AgentName, cwd?: string): string {
  return binary(cwd) + (agent === 'claude' ? ' guard' : ' guard --agent ' + agent);
}

export function detectAgents(cwd: string): AgentName[] {
  return AGENT_NAMES.filter(a => SPECS[a].markers.some(m => fs.existsSync(path.join(cwd, m))));
}

export function parseAgents(list: string | undefined, cwd: string): AgentName[] {
  if (!list || list === 'auto') {
    const found = detectAgents(cwd);
    return found.length > 0 ? found : ['claude'];
  }
  if (list === 'all') return [...AGENT_NAMES];
  const names = list.split(',').map(s => s.trim()).filter(Boolean);
  const bad = names.filter(n => !(AGENT_NAMES as readonly string[]).includes(n));
  if (bad.length > 0) throw new Error('Unknown agent: ' + bad.join(', ') + '. Valid: ' + AGENT_NAMES.join(', '));
  return names as AgentName[];
}

const GUARD_RE = /snippetfence.*\bguard\b/;
const RESTORE_RE = /snippetfence.*\brestore\b/;

export function isAgentGuardInstalled(cwd: string, agent: AgentName): boolean {
  try {
    return GUARD_RE.test(fs.readFileSync(path.join(cwd, SPECS[agent].file), 'utf-8'));
  } catch {
    return false;
  }
}

const READ_TOOLS: Partial<Record<AgentName, string>> = { claude: 'Read', gemini: 'read_file', cursor: 'Read' };

// Merge the guard hook (and the shell-write reverter, where supported) without touching anything else
export function installAgentGuard(cwd: string, agent: AgentName, opts: { read?: boolean } = {}): { success: boolean; message: string } {
  const spec = SPECS[agent];
  const filePath = path.join(cwd, spec.file);
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : '';
  const guardEntry = spec.entry(guardCommand(agent, cwd));
  if (opts.read && READ_TOOLS[agent] && typeof guardEntry.matcher === 'string') guardEntry.matcher += '|' + READ_TOOLS[agent];
  const wanted = [
    ...(GUARD_RE.test(existing) ? [] : [{ event: spec.event, entry: guardEntry }]),
    ...(spec.post && !RESTORE_RE.test(existing) ? [{ event: spec.post.event, entry: spec.post.entry(binary(cwd) + ' ' + spec.post.args) }] : []),
  ];
  if (wanted.length === 0) return { success: true, message: agent + ' guard already in ' + spec.file };

  let json: Record<string, unknown> = {};
  if (existing) {
    try {
      json = JSON.parse(existing);
    } catch {
      return { success: false, message: spec.file + ' is not valid JSON; fix it or add the guard hook by hand' };
    }
  }

  const hooks = (json.hooks ?? {}) as Record<string, unknown[]>;
  for (const w of wanted) hooks[w.event] = [...(hooks[w.event] ?? []), w.entry];
  const merged = { ...spec.base, ...json, hooks };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(merged, null, 2) + '\n', 'utf-8');
  return { success: true, message: agent + ' guard added to ' + spec.file };
}
