import * as fs from 'node:fs';
import * as path from 'node:path';
import { isGitRepo } from './utils.js';
import { detectHookManager, isSnippetfenceHookInstalled } from './hook.js';
import { getRelativeRegionPath, parseAndValidateRepo } from './parser.js';
import { AGENT_NAMES, detectAgents, isAgentGuardInstalled } from './agents.js';
import { listLeases } from './lease.js';
import type { DoctorResult } from './types.js';

export function hasCiWorkflow(cwd: string): boolean {
  const dir = path.join(cwd, '.github', 'workflows');
  try {
    return fs.readdirSync(dir).some(f => fs.readFileSync(path.join(dir, f), 'utf-8').includes('snippetfence'));
  } catch {
    return false;
  }
}

export function runDoctor(cwd: string): DoctorResult {
  const gitRepo = isGitRepo(cwd);
  const hookManager = detectHookManager(cwd);
  const hookInstalled = isSnippetfenceHookInstalled(cwd, hookManager);

  const { regions, warnings } = parseAndValidateRepo(cwd);
  const detected = detectAgents(cwd);

  return {
    gitRepo,
    hookInstalled,
    hookManager,
    fencesValid: warnings.length === 0,
    warnings,
    protectedRegions: regions.length,
    agents: AGENT_NAMES.map(name => ({ name, detected: detected.includes(name), guarded: isAgentGuardInstalled(cwd, name) })),
    ciWorkflow: hasCiWorkflow(cwd),
    activeLeases: listLeases(cwd).length,
    expiredFences: regions.filter(r => r.expires && r.expires < new Date().toISOString().slice(0, 10)).map(r => getRelativeRegionPath(cwd, r) + ':' + r.startLine + ' (expired ' + r.expires + ')'),
  };
}
