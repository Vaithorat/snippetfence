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
}

const claudeStyle = (matcher: string, extra: Record<string, unknown> = {}) => (command: string) =>
  ({ matcher, hooks: [{ type: 'command', command, ...extra }] });

const SPECS: Record<AgentName, AgentSpec> = {
  claude: { markers: ['.claude', 'CLAUDE.md'], file: '.claude/settings.json', event: 'PreToolUse', entry: claudeStyle('Edit|Write|MultiEdit') },
  codex: { markers: ['.codex'], file: '.codex/hooks.json', event: 'PreToolUse', entry: claudeStyle('apply_patch', { statusMessage: 'Checking snippetfence' }) },
  gemini: { markers: ['.gemini', 'GEMINI.md'], file: '.gemini/settings.json', event: 'BeforeTool', entry: claudeStyle('write_file|replace') },
  cursor: { markers: ['.cursor', '.cursorrules'], file: '.cursor/hooks.json', event: 'preToolUse', base: { version: 1 }, entry: command => ({ command, matcher: 'Write|Delete', failClosed: true }) },
  windsurf: { markers: ['.windsurf', '.windsurfrules'], file: '.windsurf/hooks.json', event: 'pre_write_code', entry: command => ({ command }) },
};

export function guardCommand(agent: AgentName): string {
  return agent === 'claude' ? 'npx snippetfence guard' : 'npx snippetfence guard --agent ' + agent;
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

export function isAgentGuardInstalled(cwd: string, agent: AgentName): boolean {
  try {
    return fs.readFileSync(path.join(cwd, SPECS[agent].file), 'utf-8').includes('snippetfence guard');
  } catch {
    return false;
  }
}

// Merge the guard hook into the agent's config without touching anything else
export function installAgentGuard(cwd: string, agent: AgentName): { success: boolean; message: string } {
  const spec = SPECS[agent];
  const filePath = path.join(cwd, spec.file);
  if (isAgentGuardInstalled(cwd, agent)) return { success: true, message: agent + ' guard already in ' + spec.file };

  let json: Record<string, unknown> = {};
  if (fs.existsSync(filePath)) {
    try {
      json = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    } catch {
      return { success: false, message: spec.file + ' is not valid JSON; fix it or add the guard hook by hand' };
    }
  }

  const hooks = (json.hooks ?? {}) as Record<string, unknown[]>;
  hooks[spec.event] = [...(hooks[spec.event] ?? []), spec.entry(guardCommand(agent))];
  const merged = { ...spec.base, ...json, hooks };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(merged, null, 2) + '\n', 'utf-8');
  return { success: true, message: agent + ' guard added to ' + spec.file };
}
