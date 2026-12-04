# Threat model

snippetfence stops AI coding agents from changing code they were told not to touch. This page says what that does and does not cover, so you can decide where to add other controls.

## What it defends against

An agent (or a prompt injection steering one) that edits protected code, deliberately or by accident: through the agent's edit tools, through shell commands, by removing fence markers, by rewriting or moving files, or by committing with `--no-verify`.

## Layers, and what each one catches

| Layer | Catches | Does not catch |
|---|---|---|
| Instruction files and skill | Agents that read and follow them | Anything: advisory only |
| Edit guard (agent hooks) | Edit, write and patch tool calls on fenced code, edits to snippetfence's own config, `--no-verify`, hook tampering, shell commands that name hook configs | Shell writes it cannot parse; agents without a hook system; hooks that were never approved (Codex) |
| Revert hook / `watch` | Any change to fenced code that landed on disk, including shell writes | Changes already staged; anything between the write and the next hook run |
| Pre-commit hook | Staged changes to fenced code | `--no-verify`, a removed hook |
| Pre-push hook | Commits made with `--no-verify`, before they leave the machine | `git push --no-verify`, a removed hook |
| CI (`check --base`, `verify`) | Everything that reaches a PR, including cloud agents with no local hooks | Nothing, if CI is optional or the workflow itself is edited without review |
| Lockfile + CODEOWNERS | A change that is not approved by the file's owners | Nothing, if review is not enforced by branch protection |

## What it cannot stop

- **An agent with unrestricted shell access and the will to disable the hooks.** The guard blocks the obvious routes (editing hook configs, `core.hooksPath`, `--no-verify`, `rm .husky`), but a shell is a general-purpose tool. If the agent can run arbitrary commands, local hooks are a speed bump, not a wall. The real boundary is CI plus branch protection plus CODEOWNERS, which an agent running on your laptop cannot edit.
- **Human approvals are a guardrail.** `unfence`, `approve` and `lock` refuse to run without a terminal, and the guard blocks agents from running them. An agent that can fake a terminal can still run them.
- **Hooks that do not run.** Codex ignores project hooks until you approve them in `/hooks`. Agents or modes that bypass hooks (some auto-approve or headless settings) are not covered. `snippetfence doctor --require-guards` in CI catches a PR that removes a guard; it cannot catch a hook that silently does not fire.
- **Read protection is best effort.** `hide` and `@fence-hide` block the Read tool and shell commands that name the file. They do not stop an agent that builds the file name at runtime, uses a glob, or searches with a tool that returns file contents.
- **Symbol protection is not a parser.** It uses regular expressions and brace or indent matching. Unusual declarations and `end`-delimited languages are missed.
- **Leases are local.** CI ignores them, so a change made under a lease still needs the fence removed or re-locked in a reviewed commit.
- **Untested adapters.** Cursor, Gemini CLI and Windsurf support follows the vendors' documentation and is not verified against the real tools. Claude Code and Codex are tested end to end (`npm run bench`).

## Recommended setup for real protection

1. `snippetfence init` in the repo, committed.
2. `snippetfence lock`, then `snippetfence codeowners --owner @your-team --write`, and require CODEOWNERS review in branch protection.
3. Add the GitHub Action (or the generated workflow) as a required status check.
4. Where your agent supports it, use managed or admin-level hook settings so a project cannot switch the guard off.
5. Run `npm run bench` after upgrading an agent.
