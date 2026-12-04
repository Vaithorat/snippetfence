import * as fs from 'node:fs';
import * as path from 'node:path';
import { storeDir } from './lease.js';

export interface AuditEvent {
  ts: string;
  event: 'blocked' | 'reverted';
  agent?: string;
  tool?: string;
  files: string[];
}

const logPath = (cwd: string): string => path.join(storeDir(cwd), 'audit.jsonl');

// Best effort: auditing must never break a hook
export function logEvent(cwd: string, event: Omit<AuditEvent, 'ts'>): void {
  try {
    fs.mkdirSync(storeDir(cwd), { recursive: true });
    fs.appendFileSync(logPath(cwd), JSON.stringify({ ts: new Date().toISOString(), ...event }) + '\n');
  } catch {
    // ignore
  }
}

export function readEvents(cwd: string): AuditEvent[] {
  try {
    return fs.readFileSync(logPath(cwd), 'utf-8').split('\n').filter(Boolean).map(l => JSON.parse(l) as AuditEvent);
  } catch {
    return [];
  }
}

export function summarize(events: AuditEvent[]): string {
  if (events.length === 0) return 'No blocked or reverted attempts recorded.';
  const count = (key: (e: AuditEvent) => string[]): [string, number][] => {
    const m = new Map<string, number>();
    for (const e of events) for (const k of key(e)) m.set(k, (m.get(k) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  const fmt = (rows: [string, number][]): string => rows.slice(0, 10).map(([k, n]) => '  ' + String(n).padStart(4) + '  ' + k).join('\n');
  return [
    events.length + ' attempt(s) since ' + events[0].ts.slice(0, 10),
    'By file:', fmt(count(e => e.files)),
    'By agent:', fmt(count(e => [e.agent ?? 'unknown'])),
    'By kind:', fmt(count(e => [e.event + (e.tool ? ' (' + e.tool + ')' : '')])),
  ].join('\n');
}
