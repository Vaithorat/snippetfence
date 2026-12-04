import * as fs from 'node:fs';
import * as path from 'node:path';
import { getRepoFiles, parseFile } from './parser.js';
import { loadConfig } from './config.js';
import { findSymbolRanges } from './symbols.js';

// ponytail: keyword heuristic. Good enough to point at where to look; upgrade to git-history or model-based
// ranking if suggestions are too noisy.
const TOPICS: Record<string, RegExp> = {
  auth: /\b(auth\w*|login|logout|session|jwt|oauth|bearer|passw(or)?d|credential\w*|permission\w*|isAdmin|rbac)\b/gi,
  payments: /\b(payment\w*|stripe|charge\w*|invoice\w*|billing|refund\w*|checkout|price|ledger)\b/gi,
  crypto: /\b(crypto\w*|encrypt\w*|decrypt\w*|hmac|sha(1|256|512)|bcrypt|argon2|signature|private_?key|nonce)\b/gi,
  secrets: /\b(secret\w*|api_?key|access_?token|private_?key)\b/gi,
  migrations: /\b(migrat\w*|alter\s+table|drop\s+table|schema)\b/gi,
};

// top-level declarations that open a function/class
const DECL_NAME = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?|class|def|fn|func)\s+(\w+)/;

export interface Suggestion {
  file: string;
  start: number;
  end: number;
  symbol?: string;
  topics: string[];
  hits: number;
}

export function suggestFences(root: string, minHits = 3): Suggestion[] {
  const out: Suggestion[] = [];
  for (const abs of getRepoFiles(root, undefined, loadConfig(root))) {
    if (/\.(test|spec)\.|(^|\/)(tests?|__tests__)\//.test(abs)) continue;
    let content: string;
    try {
      if (parseFile(abs, root).length > 0) continue; // already fenced
      content = fs.readFileSync(abs, 'utf-8');
    } catch {
      continue;
    }
    const lines = content.split('\n');
    const file = path.relative(root, abs).split(path.sep).join('/');
    for (let i = 0; i < lines.length; i++) {
      const name = DECL_NAME.exec(lines[i])?.[1];
      if (!name) continue;
      const [range] = findSymbolRanges(lines, abs, name).filter(([s]) => s === i + 1);
      if (!range) continue;
      const body = lines.slice(range[0] - 1, range[1]).join('\n');
      const found = Object.entries(TOPICS).map(([topic, re]) => [topic, (body.match(re) ?? []).length] as const).filter(([, n]) => n > 0);
      const hits = found.reduce((sum, [, n]) => sum + n, 0);
      if (hits >= minHits) out.push({ file, start: range[0], end: range[1], symbol: name, topics: found.sort((a, b) => b[1] - a[1]).map(([t]) => t), hits });
      i = range[1] - 1;
    }
  }
  return out.sort((a, b) => b.hits - a.hits).slice(0, 25);
}
