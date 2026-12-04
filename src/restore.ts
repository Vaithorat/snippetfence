import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadConfig, matchesAnyPattern, resolvePolicy, toRepoRelativePath } from './config.js';
import { getHeadFileContent } from './enforcer.js';
import { leasedPaths } from './lease.js';
import { hashRegion } from './lock.js';
import { parseContent } from './parser.js';
import type { ProtectedRegion } from './types.js';

export interface Restored {
  file: string;
  mode: 'regions' | 'file';
}

function changedFiles(cwd: string): string[] {
  try {
    const out = execFileSync('git', ['diff', 'HEAD', '--name-only', '--no-renames'], { cwd, encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] });
    return out.split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

const block = (content: string, r: ProtectedRegion): string[] => content.replace(/\r\n/g, '\n').split('\n').slice(r.startLine - 1, r.endLine);

// Put fenced regions back to their HEAD content. Splices region by region when the markers survive,
// otherwise restores the whole file from HEAD. Leased files are skipped. dryRun only reports.
// ponytail: working tree only; changes already staged are left to the pre-commit check
export function restoreFenced(cwd: string, dryRun = false): Restored[] {
  const config = loadConfig(cwd);
  const leased = leasedPaths(cwd);
  const restored: Restored[] = [];

  for (const rel of changedFiles(cwd)) {
    const abs = path.resolve(cwd, rel);
    if (leased.has(abs) || matchesAnyPattern(toRepoRelativePath(cwd, abs), config.exclude)) continue;
    const head = getHeadFileContent(rel, cwd);
    if (head === null) continue;
    const policy = resolvePolicy(config, cwd, abs);
    const prev = parseContent(head, abs, 0, policy).filter(r => r.severity === 'error' && !r.allowIf);
    if (prev.length === 0) continue;

    const current = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf-8') : null;
    const eol = current?.includes('\r\n') ? '\r\n' : '\n';
    const cur = current === null ? [] : parseContent(current, abs, 0, policy);
    const curHashes = cur.map(r => hashRegion(current ?? '', r.startLine, r.endLine));
    const live = curHashes.map((h, i) => ({ h, i, used: false }));
    const missing = prev.filter(r => {
      const hit = live.find(l => !l.used && l.h === hashRegion(head, r.startLine, r.endLine));
      if (hit) hit.used = true;
      return !hit;
    });
    if (missing.length === 0) continue;

    const spare = live.filter(l => !l.used);
    let mode: Restored['mode'] = 'file';
    if (current !== null && spare.length >= missing.length) {
      mode = 'regions';
      if (!dryRun) {
        const lines = current.replace(/\r\n/g, '\n').split('\n');
        // bottom-up so earlier line numbers stay valid
        const pairs = missing.map((m, k) => ({ prev: m, cur: cur[spare[k].i] })).sort((a, b) => b.cur.startLine - a.cur.startLine);
        for (const p of pairs) lines.splice(p.cur.startLine - 1, p.cur.endLine - p.cur.startLine + 1, ...block(head, p.prev));
        fs.writeFileSync(abs, lines.join(eol), 'utf-8');
      }
    } else if (!dryRun) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, head, 'utf-8');
    }
    restored.push({ file: rel, mode });
  }
  return restored;
}
