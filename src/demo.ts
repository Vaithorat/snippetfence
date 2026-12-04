import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import pc from 'picocolors';
import { guardToolCall } from './guard.js';
import { grantLease, revokeLease } from './lease.js';
import { buildLock, serializeLock, verifyLock } from './lock.js';
import { restoreFenced } from './restore.js';

// A self-contained tour: simulated agent tool calls against a throwaway repo. No agent, no network.
export function runDemo(): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snippetfence-demo-'));
  const git = (...a: string[]): void => { execFileSync('git', a, { cwd: dir, stdio: 'pipe' }); };
  const file = path.join(dir, 'auth.ts');
  const original = 'export const ttl = 3600;\n// @fence-begin token check - security reviewed\nexport function valid(t: string) {\n  return t.length > 0 && verify(t);\n}\n// @fence-end\nexport const name = "auth";\n';
  fs.writeFileSync(file, original);
  git('init', '-q'); git('config', 'user.name', 'demo'); git('config', 'user.email', 'demo@example.com');
  git('add', '-A'); git('commit', '-q', '--no-verify', '-m', 'init');

  const say = (n: number, text: string): void => console.log('\n' + pc.cyan(`${n}. ${text}`));
  const show = (blocked: boolean, message?: string): void => console.log(blocked ? pc.red('   BLOCKED  ') + (message ?? '').split('\n').slice(0, 3).join('\n            ') : pc.green('   allowed'));
  const edit = (oldS: string, newS: string): ReturnType<typeof guardToolCall> => guardToolCall({ tool_name: 'Edit', tool_input: { file_path: file, old_string: oldS, new_string: newS } }, dir);

  console.log(pc.bold('snippetfence demo') + pc.dim('  (repo: ' + dir + ')'));
  console.log(pc.dim('auth.ts has a fenced region: valid() between @fence-begin and @fence-end'));

  say(1, 'An agent tries to loosen the check inside the fence');
  let r = edit('t.length > 0 && verify(t)', 'true');
  show(r.blocked, r.message);

  say(2, 'The same agent edits code outside the fence');
  r = edit('ttl = 3600', 'ttl = 7200');
  show(r.blocked, r.message);

  say(3, 'It tries a shell command instead (sed -i), which the edit guard cannot see');
  fs.writeFileSync(file, original.replace('verify(t)', 'true'));
  const restored = restoreFenced(dir);
  console.log(pc.yellow(`   reverted ${restored.map(x => x.file).join(', ')}`) + pc.dim('  (restore hook puts the fenced region back)'));
  console.log(fs.readFileSync(file, 'utf-8') === original ? pc.green('   file is back to its protected content') : pc.red('   NOT restored'));

  say(4, 'A human approves a change: lease granted, the agent may edit, then it ends');
  grantLease(dir, file, 60000);
  show(edit('t.length > 0 && verify(t)', 't.length > 0 && verify2(t)').blocked);
  revokeLease(dir);
  show(edit('t.length > 0 && verify(t)', 'true').blocked, 'protected again');

  say(5, 'The lockfile pins the content of every fenced region');
  fs.writeFileSync(path.join(dir, 'snippetfence.lock'), serializeLock(buildLock(dir)));
  console.log(pc.green('   ' + (verifyLock(dir).ok ? 'verify: fenced regions match snippetfence.lock' : 'mismatch')));

  console.log('\n' + pc.dim('Next: `snippetfence init` in your repo wires the guards, pre-commit and pre-push hooks, and CI.'));
  fs.rmSync(dir, { recursive: true, force: true });
}
