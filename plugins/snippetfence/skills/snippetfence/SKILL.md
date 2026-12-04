---
name: snippetfence
description: Protect code regions from AI edits with snippetfence fences, and handle blocked edits. Use when the user wants to protect, fence or lock code, asks what is protected, or an edit fails with "snippetfence: BLOCKED".
---

# snippetfence

Fence markers (`@fence-begin <reason>` / `@fence-end`) mark code regions as off-limits to AI agents.

## Protect code

When the user asks to protect, fence or lock code:

1. `npx snippetfence add <file> --start <line> --end <line> --reason "<why>"`
2. Verify with `npx snippetfence scan <file>`

## Before editing

- `npx snippetfence list` shows every protected region.
- Never edit inside a fenced region, and never remove or alter fence markers.

## When an edit is blocked ("snippetfence: BLOCKED")

1. Stop. Do not retry, and do not work around it with Bash (`sed`, `mv`, `tee`), another tool, a new file, `--no-verify`, or by editing hook configs, `snippetfence.lock` or `.snippetfence/`.
2. Tell the user which region (file and lines) needs to change and why.
3. Run `npx snippetfence request <file> --reason "<why>"`. It records a pending request and prints an id.
4. Tell the user to run `npx snippetfence approve <id>` in their own terminal (it needs a real terminal, so you cannot run it for them).
5. Continue only after the user confirms. The approval expires on its own; `npx snippetfence refence` ends it early.

## Setup and health

- `npx snippetfence init` installs the pre-commit hook, edit guards for detected agents, and a CI check.
- `npx snippetfence doctor` reports what is wired up.
