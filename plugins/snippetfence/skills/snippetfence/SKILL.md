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

1. Stop. Do not retry, do not work around it with Bash (`sed`, `mv`, `tee`), another tool, a new file, or by editing `.snippetfence/`.
2. Tell the user which region (file and lines) needs to change and why.
3. Ask the user to run this in their own terminal: `npx snippetfence unfence <file> --for 30m`. It needs a real terminal, so you cannot run it for them.
4. Continue only after the user confirms. The lease expires on its own; `npx snippetfence refence` ends it early.

## Setup and health

- `npx snippetfence init` installs the pre-commit hook, edit guards for detected agents, and a CI check.
- `npx snippetfence doctor` reports what is wired up.
