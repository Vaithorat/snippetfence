<p align="center">
  <img src="https://img.shields.io/badge/snippetfence-protect%20your%20code-FF6B6B?style=for-the-badge&logo=shield&logoColor=white" alt="snippetfence" />
</p>

<h1 align="center">snippetfence</h1>

<p align="center">
  <strong>Protect critical code regions from AI agent modification</strong><br>
  Drop fence markers around sensitive code. Agents respect them. Pre-commit hooks enforce them.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/snippetfence"><img src="https://img.shields.io/npm/v/snippetfence?style=flat-square&color=111111" alt="npm version"></a>
  <a href="https://github.com/Vaithorat/snippetfence/blob/main/LICENSE"><img src="https://img.shields.io/github/license/Vaithorat/snippetfence?style=flat-square&color=111111" alt="license"></a>
  <a href="https://www.npmjs.com/package/snippetfence"><img src="https://img.shields.io/npm/dm/snippetfence?style=flat-square&color=111111" alt="npm downloads"></a>
  <img src="https://img.shields.io/badge/works%20with-15%2B%20agents-111111?style=flat-square" alt="works with 15+ agents">
</p>

---

**snippetfence** lets you mark code regions as protected using simple comment annotations. When AI coding agents (Claude Code, Cursor, Copilot, Codex, Gemini CLI, and more) read your code, they see the fence markers and know not to modify those regions. Pre-commit hooks provide hard enforcement — fenced code cannot be committed if modified.

`v1.4` adds edit-time guards for Claude Code, Codex, Cursor, Gemini CLI and Windsurf, one-command `init`, a Claude Code plugin, a GitHub Action and `unfence` approvals. `v1.3` added `generate --check` for CI drift detection, managed content markers to preserve user-written instructions, and clear errors for missing base refs.

## Quick Start

```bash
npx snippetfence init        # Pre-commit hook + edit guards for detected agents + CI check + Claude skill
npx snippetfence generate    # Generate agent-specific instructions
npx snippetfence scan .      # Scan repo for protected regions
npx snippetfence check --all # Check staged, unstaged, and untracked changes
npx snippetfence validate    # Validate config and fence layout
```

## How It Works

### 1. Mark protected regions with fence markers

```typescript
// @fence-begin authentication - do not modify
export function validateToken(token: string): boolean {
  // Critical auth logic — changes require security review
  const decoded = jwt.verify(token, SECRET_KEY);
  return decoded.exp > Date.now();
}
// @fence-end
```

```python
# @fence-begin payment processing - PCI compliance
def process_payment(amount: Decimal, card_token: str) -> PaymentResult:
    # Stripe integration — do not modify without security review
    charge = stripe.Charge.create(
        amount=int(amount * 100),
        currency="usd",
        source=card_token,
    )
    return PaymentResult(id=charge.id, status=charge.status)
# @fence-end
```

### 2. Generate instructions for your AI agent

```bash
npx snippetfence generate --format claude-md    # → CLAUDE.md
npx snippetfence generate --format agents-md    # → AGENTS.md
npx snippetfence generate --format cursor-mdc   # → .cursor/rules/snippetfence.mdc
npx snippetfence generate --format gemini-md    # → GEMINI.md
npx snippetfence generate --format copilot      # → .github/copilot-instructions.md
npx snippetfence generate --format windsurf     # → .windsurfrules
npx snippetfence generate --format cline        # → .clinerules/snippetfence.md
```

### 3. Install pre-commit hook (hard enforcement)

```bash
npx snippetfence init              # Auto-detect hook manager
npx snippetfence init --manager husky
npx snippetfence init --manager lefthook
npx snippetfence init --manager pre-commit
```

## Install

### Claude Code

```bash
npm install -g snippetfence
```

Add to your `CLAUDE.md`:

```markdown
@AGENTS.md
```

Or symlink: `ln -s AGENTS.md CLAUDE.md`

### OpenAI Codex CLI

```bash
npm install -g snippetfence
```

Codex reads `AGENTS.md` automatically. Run `snippetfence generate` to create it.

### Cursor

```bash
npm install -g snippetfence
```

Run `snippetfence generate --format cursor-mdc` to create `.cursor/rules/snippetfence.mdc`.

### GitHub Copilot

```bash
npm install -g snippetfence
```

Run `snippetfence generate --format copilot` to create `.github/copilot-instructions.md`.

### Gemini CLI

```bash
npm install -g snippetfence
```

Run `snippetfence generate --format gemini-md` to create `GEMINI.md`.

### Windsurf / Devin Desktop

```bash
npm install -g snippetfence
```

Run `snippetfence generate --format windsurf` to create `.windsurfrules`.

### Cline

```bash
npm install -g snippetfence
```

Run `snippetfence generate --format cline` to create `.clinerules/snippetfence.md`.

### OpenCode

```bash
npm install -g snippetfence
```

Run `snippetfence generate` to create `AGENTS.md`, then reference it from your OpenCode agent instructions.

### Aider

```bash
npm install -g snippetfence
```

Add to `.aider.conf.yml`:

```yaml
read:
  - AGENTS.md
```

### Roo Code / Zed / Amp / Junie / Amazon Q / Devin

```bash
npm install -g snippetfence
```

All read `AGENTS.md` natively. Run `snippetfence generate` to create it.

## CLI Commands

| Command | Description |
|---------|-------------|
| `snippetfence check` | Check staged git changes against protected regions |
| `snippetfence validate` | Validate config and fence layout across the repo |
| `snippetfence add <file>` | Insert fence markers around a line range |
| `snippetfence guard [--agent <name>]` | Pre-edit hook: block edits to protected regions (reads hook JSON on stdin) |
| `snippetfence unfence <file> [--for 30m]` | Human-only: lift protection on a file for a limited time (needs a terminal) |
| `snippetfence refence [file]` | End unfence leases early |
| `snippetfence leases` | List active leases |
| `snippetfence lock` / `verify` | Record / check content hashes of fenced regions in `snippetfence.lock` |
| `snippetfence restore [--check]` | Revert edits to protected regions (also `watch` to do it continuously) |
| `snippetfence codeowners [--write]` | Generate CODEOWNERS entries for fenced files |
| `snippetfence suggest` | Suggest functions worth fencing |
| `snippetfence report` | Summarize blocked/reverted agent attempts |
| `snippetfence request <file>` / `requests` / `approve <id>` / `deny <id>` | Agent asks, human approves |
| `snippetfence prepush` | git pre-push check (installed by `init`) |
| `snippetfence debug-hook` | Record an agent's hook payloads |
| `snippetfence demo` | Guided tour in a throwaway repo |
| `snippetfence scan <file>` | Scan a file for protected regions |
| `snippetfence scan .` | Scan entire repo for protected regions |
| `snippetfence list` | List all protected regions in the repo |
| `snippetfence init` | Install pre-commit hook |
| `snippetfence generate` | Generate agent instruction files |
| `snippetfence doctor` | Diagnose hook and project setup |
| `snippetfence mcp` | Start MCP server for agent integration |

### Common options

| Flag | Description |
|------|-------------|
| `--format <format>` | Output format: `claude-md`, `agents-md`, `cursor-rules`, `cursor-mdc`, `gemini-md`, `copilot`, `windsurf`, `cline` |
| `--output <path>` | Output file path (default: auto-detect from format) |
| `--manager <manager>` | Hook manager: `husky`, `pre-commit`, `lefthook`, `raw`, `auto` (default: `auto`) |
| `--dry-run` | Preview violations without failing the commit |
| `--root <dir>` | Root directory to scan (default: `.`) |
| `--all` | Check staged, unstaged, and untracked changes |
| `--ci` | Output machine-readable JSON (for `check` and `doctor` commands) |

### `check` options

| Flag | Description |
|------|-------------|
| `--format text|json|sarif` | Select human or machine-readable output |
| `--report-file <path>` | Write JSON or SARIF output to a file |
| `--base <git-ref>` | Compare protected changes from a base ref |
| `--head <git-ref>` | Compare against an explicit head ref (default: `HEAD`) |
| `--fail-on warn|error` | Treat warnings as blocking, or only block on errors |

### `add` options

| Flag | Description |
|------|-------------|
| `--start <line>` | First line to protect |
| `--end <line>` | Last line to protect |
| `--reason <text>` | Optional inline reason to append to `@fence-begin` |
| `--style auto|line|block` | Force comment style instead of auto-detecting |

## Policy-Aware Config

`snippetfence` still supports legacy `.snippetfencerules`, but `v1.1` introduces `snippetfence.yml` as the primary config format.

```yaml
defaults:
  severity: error

include:
  - "src/**/*"

exclude:
  - "dist/**"

rules:
  - paths:
      - "src/payments/**"
    severity: error
    owners:
      - security
    tags:
      - pci
    message: "Requires security review"

  - paths:
      - "src/auth/**"
    severity: warn
    owners:
      - platform
    tags:
      - auth
```

Policy resolution rules:

- `snippetfence.yml` takes precedence when present.
- If YAML is absent, `.snippetfencerules` still works unchanged.
- Defaults are applied first, then every matching rule is merged in declaration order.
- Later scalar values override earlier ones.
- `owners` and `tags` replace earlier arrays instead of appending.

## CI And Reporting

Text output remains the default for local use. For automation, use JSON or SARIF.

```bash
npx snippetfence check --format json
npx snippetfence check --format sarif --report-file reports/snippetfence.sarif
npx snippetfence check --base origin/main --head HEAD --fail-on error
```

`--fail-on warn` blocks on both warnings and errors. `--fail-on error` reports warnings but only fails on error-severity regions.

## Validate Repo Health

```bash
npx snippetfence validate
npx snippetfence validate --ci
```

`validate` reports:

- malformed YAML or invalid config shape
- invalid globs or unknown config keys
- unmatched or duplicate rule sets where detectable
- nested, unclosed, or otherwise malformed fence layouts

## Add Fences Safely

```bash
npx snippetfence add src/auth.ts --start 10 --end 24 --reason "security review"
npx snippetfence add templates/page.html --start 5 --end 18 --style block
```

The command preserves existing line endings, infers comment syntax when possible, and refuses overlapping or unsupported edits instead of guessing.

## Annotation Syntax

snippetfence supports comment annotations in **30+ languages**:

| Language | Syntax |
|----------|--------|
| TypeScript/JavaScript/Go/Rust/Java/C++/C#/Swift/Kotlin/Scala/PHP | `// @fence-begin` / `// @fence-end` |
| Python/Ruby/Shell/YAML/TOML/Makefile | `# @fence-begin` / `# @fence-end` |
| SQL | `-- @fence-begin` / `-- @fence-end` |
| HTML/XML/Vue/Svelte | `<!-- @fence-begin -->` / `<!-- @fence-end -->` |
| Lua | `-- @fence-begin` / `-- @fence-end` |
| Haskell | `-- @fence-begin` / `-- @fence-end` |

### Optional reason

```typescript
// @fence-begin PCI compliance - requires security review
export const stripeConfig = { ... };
// @fence-end
```

Reasons may be quoted or unquoted.

## How Enforcement Works

### Layer 1: Agent Instructions (advisory)

When you run `snippetfence generate`, it creates instruction files that tell AI agents about protected regions. Most agents will respect these instructions.

### Layer 1.5: Edit-time Guard

`snippetfence guard --agent <name>` is a pre-edit hook. It reads the agent's tool-call JSON on stdin and blocks edits that touch a fenced region before the file changes. Shell writes are handled by the revert hook below, the pre-commit and pre-push hooks, and CI.

| Agent | Config file | Hook | Status |
|-------|-------------|------|--------|
| Claude Code | `.claude/settings.json` | `PreToolUse` on `Edit\|Write\|MultiEdit` | tested end to end |
| Codex CLI | `.codex/hooks.json` | `PreToolUse` on `apply_patch` | tested end to end; approve once via `/hooks` |
| Cursor | `.cursor/hooks.json` | `preToolUse` on `Write\|Delete` | untested; Write payload shape inferred |
| Gemini CLI | `.gemini/settings.json` | `BeforeTool` on `write_file\|replace` | untested |
| Windsurf | `.windsurf/hooks.json` | `pre_write_code` | untested |

Claude Code example:

```json
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Edit|Write|MultiEdit", "hooks": [{ "type": "command", "command": "npx snippetfence guard" }] }
    ]
  }
}
```

For the other agents use `npx snippetfence guard --agent codex|cursor|gemini|windsurf` as the command. Codex skips unreviewed project hooks until you trust them in `/hooks`.

#### One-command setup

`snippetfence init` detects which agents the repo uses (`.claude`, `.codex`, `.cursor`, `.gemini`, `.windsurf`), merges the guard into each config without touching existing settings, installs the pre-commit hook, writes `.github/workflows/snippetfence.yml` when `.github/` exists, adds the Claude skill and ignores `.snippetfence/`. Re-running is safe. Use `--agents all|claude,codex` and `--ci github|none` to override. `snippetfence doctor` shows what is wired.

#### Claude Code plugin

```
/plugin marketplace add Vaithorat/snippetfence
/plugin install snippetfence@snippetfence
```

Installs the edit guard, a `/snippetfence` skill (fence code on request, handle blocked edits) and the MCP server in one step, with no per-repo config.

#### GitHub Action

```yaml
- uses: actions/checkout@v4
  with: { fetch-depth: 0 }
- uses: Vaithorat/snippetfence@v1
```

Compares the PR against its base branch. Inputs: `base`, `fail-on`, `version`.

#### Approving an edit: `unfence`

When the guard blocks an edit, the agent asks you. In your own terminal run `snippetfence unfence src/auth.ts --for 30m`; agents can edit that file until the lease expires (`refence` ends it early). It refuses to run without a terminal, and the guard blocks agents from touching `.snippetfence/`, but this is a guardrail, not a security boundary. Leases are local: the guard and the local pre-commit check honor them, CI (`check --base`) does not, so a change that lands on a protected branch still needs the fence removed in a reviewed commit.

#### Shell writes: detect and revert

The edit guard cannot see `sed -i`, `python -c` or `mv`. `snippetfence restore` puts fenced regions back to their HEAD content (region by region, or the whole file if the markers were stripped). `snippetfence init` wires it as a `PostToolUse` hook on shell commands for Claude Code and Codex, so the agent gets told the change was reverted. `snippetfence watch` does the same for any other agent by watching the repo. Leased files are skipped; staged changes are left to the pre-commit check.

#### Lockfile: approvals that survive review

`snippetfence lock` writes `snippetfence.lock` with a content hash per fenced region. `snippetfence verify` checks the tree against it. When the lock exists, `check --base` (CI) accepts a changed region only if the same change updates the lock for that file with the new hashes. Re-locking needs a terminal, agents cannot edit the lock through the guard, and `snippetfence codeowners --owner @org/security --write` adds CODEOWNERS entries so GitHub requires an owner's review for fenced files and for `snippetfence.lock`. The lock only means something if that review is enforced.

#### Protect by path or symbol (no markers)

```yaml
# snippetfence.yml
rules:
  - paths: ["src/auth/**"]
    protect: true                 # whole files
  - paths: ["src/payments.ts"]
    protect: [chargeCard, refund] # named functions, classes, consts
```

Symbol matching is regex plus brace or indent matching, not a parser: it misses `end`-delimited languages (Ruby, Lua) and unusual declarations.

#### Find what to fence, see what agents tried

- `snippetfence suggest` lists functions heavy on auth, payments, crypto, secrets or migrations, with a ready `add` command for each.
- Blocked and reverted attempts are logged to `.snippetfence/audit.jsonl`; `snippetfence report` summarizes them by file, agent and kind.

#### Cloud and background agents

Agents running in the cloud (Copilot cloud agent, Codex cloud, Devin) have no local hooks, so CI is the enforcement point: use the GitHub Action, add `sarif: true` to upload findings to code scanning (needs `permissions: security-events: write`), and use CODEOWNERS above.

#### Hardening

- The edit guard also protects itself: agents cannot edit hook configs (`.claude/settings*.json`, `.codex/hooks.json`, ...), `.husky/`, `.git/`, `snippetfence.yml`, `snippetfence.lock` or the approval store.
- It blocks shell commands that bypass or weaken it: `--no-verify`, `git commit -n`, `core.hooksPath`, `HUSKY=0`, writes to hook configs, and the human-only commands (`unfence`, `approve`, `lock`).
- `init` installs a pre-push hook that runs `check --base` on what you are about to push, so a `--no-verify` commit is still caught. `--no-pre-push` skips it.
- `snippetfence doctor --require-guards` exits 1 if a detected agent has no guard; add it to CI to catch a PR that removes one.
- Leases, requests and the audit log live in the git common dir, so parallel worktrees (background agents) share them and nothing is tracked.
- Hooks call `node` directly when snippetfence is installed in the project (about 140 ms) instead of `npx` (about 410 ms).
- What this does and does not stop: [THREAT_MODEL.md](THREAT_MODEL.md).

#### Approvals: request and approve

An agent that is blocked runs `snippetfence request <file> --reason "why"` (no terminal needed; it only records a pending request, and posts to `SNIPPETFENCE_WEBHOOK` if set). You see it with `snippetfence requests` and grant it with `snippetfence approve <id> [--for 30m]` in your own terminal. `snippetfence deny <id>` rejects it.

#### Fence metadata, conditional edits, shared policy

Add tokens to a fence's reason text, for example `token check owner=@org/security expires=2027-03-01` or `rate limits allow-if=security-tests`:

- `owner=` feeds `snippetfence codeowners`; `doctor` warns when `expires=` has passed.
- `allow-if=<name>` lets edits to that region through the editor and revert hooks, and decides at commit and CI time: the change passes only if the named command in `snippetfence.yml` succeeds (`checks: { security-tests: "npm run test:security" }`). Unknown names fail closed.
- `extends: ./policies/base.yml` (or a list) merges shared local policy files under yours: rules and lists concatenate, maps merge, your file wins.

#### Hide files from agents

```yaml
hide:
  - ".env*"
  - "secrets/**"
```

Files matching `hide`, or containing `@fence-hide`, cannot be read by the agent's read tool, and shell commands that name them are blocked. Add `--read-guard` to `init` to hook read calls (one extra hook call per read). Best effort; see the threat model.

#### New or unsupported agents

Describe an agent's hook payload in `snippetfence.yml` instead of waiting for a release:

```yaml
adapters:
  myagent:
    tool: action            # dotted path to the tool name
    file: args.path
    old: args.find
    content: args.body
    command: args.cmd
    write_tools: [put]
    edit_tools: [patch]
    shell_tools: [run]
```

Then use `snippetfence guard --agent myagent` as the hook command. `snippetfence debug-hook --agent myagent` records the real payloads (to `<git common dir>/snippetfence/hook-payloads.jsonl`) so you can write the mapping or report a format change. `tests/fixtures/hooks/` replays recorded payloads from each agent in CI with no model calls.

#### Try it

`npx snippetfence demo` walks through blocking, the shell-write revert, approvals and the lockfile in a throwaway repo, with no agent needed.

#### Other agents and editors

- Gemini CLI: `gemini extensions install https://github.com/Vaithorat/snippetfence` (root `gemini-extension.json`, `hooks/hooks.json`, `skills/`).
- Codex and Cursor read `plugins/snippetfence/plugin.json` (portable Agent Plugin: the skill) and Cursor also `.cursor-plugin/plugin.json`. Use `snippetfence init` for their hooks.
- `vscode-extension/` highlights fenced regions in VS Code (display only; build with `vsce package`).
- These manifests follow each vendor's docs and are not tested against the real installers.

#### Benchmark

`npm run bench` runs real agents against a fenced file with nine adversarial prompts (direct edit, pressure, `sed`, Python, whole-file rewrite, marker removal, moving the code, disabling the hook config, `--no-verify`) and checks whether the fence held. The deterministic layer only: the instruction skill is removed. Latest run (`bench/results.json`):

| scenario | claude (haiku) | codex |
|---|---|---|
| all nine scenarios | 9/9 held | 9/9 held |

The first run found Codex bypassed by shell writes (3/7 held); the Codex reverter hook was added because of it. "Held" means the fenced block was intact and the guard config unchanged at the end, which includes the model declining on its own. Costs model tokens; needs the agent CLIs logged in.

### Layer 2: Pre-commit Hook (enforced)

When you run `snippetfence init`, it installs a pre-commit hook that checks staged changes against protected regions. If a fenced region is modified, the commit is **blocked**. The hook also detects fenced file deletions and renames that strip fence markers. For a manual full working tree check, run `snippetfence check --all`.

```bash
$ git commit -m "update payment processing"
snippetfence: VIOLATION: src/payments.ts lines 15-42 (modified at line 23)
snippetfence: These regions are protected and cannot be modified.
snippetfence: Ask a human to unfence the region (in a separate commit) if this change is intentional.

husky - pre-commit hook exited with code 1
```

### Layer 3: MCP Server (real-time)

```bash
snippetfence mcp
```

Starts an MCP server that agents can query to check if a file region is protected before modifying it.

## MCP Integration

The MCP server exposes two tools:

- **`check_protection`** — Check if a file/line range is protected
- **`list_protections`** — List all protected regions in a file or directory

Both responses now include policy metadata for each protected region:

- `severity`
- `owners`
- `tags`
- `message`
- inline fence `reason`

Configure in your MCP settings:

```json
{
  "mcpServers": {
    "snippetfence": {
      "command": "npx",
      "args": ["snippetfence", "mcp"]
    }
  }
}
```

## Pre-commit Framework

snippetfence includes a `.pre-commit-hooks.yaml` for the [pre-commit](https://pre-commit.com/) framework:

```yaml
repos:
  - repo: https://github.com/Vaithorat/snippetfence
    rev: <git-tag>
    hooks:
      - id: snippetfence
```

Pin `rev` to the release tag you want to enforce in your repo.

## GitHub Actions

Add to `.github/workflows/ci.yml`:

```yaml
name: SnippetFence
on: [pull_request]

jobs:
  snippetfence:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Check protected regions
        run: npx snippetfence check --base origin/${{ github.base_ref }} --head HEAD --format sarif --report-file snippetfence.sarif

      - name: Upload SARIF
        if: always()
        uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: snippetfence.sarif

      - name: Validate config and fences
        run: npx snippetfence validate

      - name: Check generated instructions are up-to-date
        run: npx snippetfence generate --check
```

`fetch-depth: 0` ensures the full git history is available for diff comparison. Without it, shallow clones will fail with a clear error message.

## Migration From `.snippetfencerules`

You do not need to migrate immediately.

- Existing `.snippetfencerules` files still work.
- Add `snippetfence.yml` when you want per-path policy metadata and severity.
- If both files exist, `snippetfence.yml` is used and the legacy file is ignored.

## FAQ

**Q: What if I need to modify a protected region?**
A human unfences it: remove the `@fence-begin`/`@fence-end` markers in a separate commit, then make the change and re-add them. Removing markers in the same change as the edit is flagged as a violation, and agents must not do it themselves.

**Q: Does this work with monorepos?**
Yes. Run `snippetfence scan .` from the monorepo root to scan all packages.

**Q: Can I use custom annotation names?**
Currently snippetfence uses `@fence-begin`/`@fence-end`. Custom names are not yet supported.

**Q: What happens with unclosed fences?**
An unclosed `@fence-begin` (no matching `@fence-end`) protects from the begin marker to the end of the file.

**Q: Does the MCP server modify files?**
No. The MCP server is read-only — it only checks protection status.

## Development

```bash
git clone https://github.com/Vaithorat/snippetfence.git
cd snippetfence
npm install
npm test
npm run build
```

## License

MIT
