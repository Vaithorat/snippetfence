# Changelog

## 1.4.0 - 2026-12-04

### Added

- `snippetfence guard`: edit-time hook that blocks Edit/Write/MultiEdit (Claude Code), `apply_patch` (Codex), `write_file`/`replace` (Gemini CLI), Write/Delete (Cursor) and `pre_write_code` (Windsurf) on fenced regions before the file changes. Select the payload format with `--agent`. Verified end to end with Claude Code and Codex; the Cursor, Gemini CLI and Windsurf adapters follow their documented hook formats but are untested against the real tools.
- `snippetfence init` now also detects agents in use, merges guard hooks into their configs without overwriting existing settings, adds a Claude skill, writes a GitHub Actions workflow, and ignores `.snippetfence/`. New flags: `--agents`, `--ci`. Safe to re-run.
- `snippetfence unfence <file> --for 30m`, `refence` and `leases`: human-only, time-boxed approval to edit a fenced file. Requires an interactive terminal; the guard blocks agents from editing `.snippetfence/`. Honored by the guard and local checks, ignored by `check --base` (CI).
- `snippetfence doctor` reports per-agent guard status, CI workflow presence and active leases.
- Claude Code plugin (`plugins/snippetfence`, marketplace manifest in `.claude-plugin/`) bundling the guard hook, a `/snippetfence` skill and the MCP server.
- Reusable GitHub Action (`action.yml`) that compares a PR against its base branch.
- Adversarial tests for marker deletion, reformatting, moves to another file and `--no-verify` commits.
- CI `fence` job running `check --base` on pull requests.
- `snippetfence lock` / `verify`: `snippetfence.lock` records a content hash per fenced region. With a lock present, `check --base` accepts a changed region only when the same change re-locks that file; pair with `snippetfence codeowners` so an owner must review the lock. Changing an existing lock needs a terminal, and the edit guard blocks agents from writing it.
- `snippetfence restore` / `watch`: revert edits to protected regions that bypassed the edit guard (shell commands). `init` installs a PostToolUse reverter for Claude Code and Codex.
- `snippetfence codeowners`: generate CODEOWNERS entries for fenced files and the lock.
- Config-declared protection: `protect: true` (whole files) or `protect: [symbol, ...]` (functions, classes, consts) in `snippetfence.yml` rules.
- `snippetfence suggest` and an audit log (`.snippetfence/audit.jsonl`) with `snippetfence report`.
- GitHub Action: `sarif` input to upload to code scanning, and a lock verification step.
- Distribution: Gemini CLI extension manifest, portable Agent Plugin and Cursor plugin manifests, a VS Code highlighting extension. Not tested against the vendors' installers.
- `npm run bench`: bypass benchmark running real agents through adversarial prompts (`bench/results.json`). First run found Codex let shell writes through, which the Codex reverter hook fixes.

- Hardening: the edit guard protects its own config (agent hook files, `.husky/`, `.git/`, policy, lock, approvals) and blocks shell bypasses (`--no-verify`, `core.hooksPath`, `HUSKY=0`, writes to hook configs, human-only commands). Claude Code and Codex hooks now also match shell calls; Gemini CLI and Cursor shell matchers added.
- Pre-push hook (`snippetfence prepush`, installed by `init`) so `--no-verify` commits are caught before pushing. `doctor --require-guards` for CI.
- `snippetfence request` / `requests` / `approve` / `deny`: agents file a request, a human approves it. Optional `SNIPPETFENCE_WEBHOOK` notification.
- Fence metadata in marker reasons: `owner=`, `expires=` (doctor warns when past), `allow-if=<check>` (commit/CI-time gate using `checks:` in `snippetfence.yml`). `extends:` for shared local policy files.
- Leases, requests and the audit log moved into the git common dir so worktrees share them and nothing is tracked.
- Declarative adapters (`adapters:` in `snippetfence.yml`) and `snippetfence debug-hook` to support new agents without a release; replayed payload fixtures in CI (`tests/fixtures/hooks`, recorded from Claude Code and Codex).
- Read protection: `hide:` globs and `@fence-hide`; `init --read-guard` hooks reads.
- Hook commands call `node` directly when snippetfence is installed locally (about 140 ms versus about 410 ms with `npx`).
- `snippetfence demo` and `THREAT_MODEL.md`.

### Changed

- Agent instructions and docs no longer tell agents to remove fence markers to proceed. Agents must stop and ask the user, who unfences with `snippetfence unfence` or in a reviewed commit.
- Violation message now says to ask a human to unfence the region.

### Fixed

- Wrapping existing code in a new fence, or committing a new file that contains fences, no longer fails the pre-commit check. A fence whose begin marker is itself newly added did not protect anything before the change. Untracked new files with fences are treated the same way under `check --all` (the previous test asserting otherwise was updated).

## 1.3.5 - 2026-07-30

### Changed

- Added detailed changelog entries for v1.3.2, v1.3.3, and v1.3.4 with specifics from code diffs.
- Added release checklist to `AGENTS.md` requiring changelog and doc updates before version bumps.

## 1.3.4 - 2026-07-23

### Fixed

- Override `ip-address` to 10.2.1 to remediate SSRF vulnerability (CVE in `ip-address` package).
- Bump `eslint` from ^9.27.0 to ^10.8.0 to remediate brace-expansion ReDoS vulnerability — eslint 10 replaces `minimatch` v3 with v10, which uses `brace-expansion` ^5.0.8.
- eslint 10 also drops `chalk`, `lodash.merge`, `@eslint/eslintrc`, and several other transitive dependencies, reducing lock file size.

## 1.3.3 - 2026-07-23

### Fixed

- Add 15-second timeout to the `skips excluded files during checkAllChanges` test to prevent flaky failures on slower CI runners.

## 1.3.2 - 2026-07-23

### Fixed

- Override `@hono/node-server` to ^2.0.11 to remediate known vulnerability.
- Override `esbuild` to ^0.28.1 to remediate known vulnerability.
- Added `overrides` field to `package.json` for npm audit resolution of transitive dependency vulnerabilities.

## 1.3.1 - 2026-07-22

### Changed

- `checkChanges` and `checkUntrackedChanges` now accept an optional config parameter, reducing redundant config loads from 4 to 1 per `checkAllChanges` call.
- `checkAllChanges` computes `filesChecked` from sub-call results instead of re-listing files, eliminating 3 redundant git invocations.
- `finalizeResult` uses a single pass for error/warning counts instead of two filter passes.
- All internal git diff invocations include `-M` flag for consistent rename detection across staged, working-tree, and ref-based checks.

### Tests

- Added regression coverage for working-tree deletion of fenced and unprotected files.
- Added regression coverage for ref-based rename detection (fence stripping and preservation).
- Added regression coverage for `checkAllChanges` with config scope (include/exclude).
- Added regression coverage for JSON and SARIF reports with deleted file violations.
- Total test count: 193.

## 1.3.0 - 2026-07-22

### Added

- Added `generate --check` mode that exits with code 1 when generated instruction files are stale or missing.
- Added managed content markers (`<!-- snippetfence-managed-begin/end -->`) in generated `.md` files so user-written content outside the markers is preserved across regeneration.
- Added `checkGeneratedFile` to the public API for programmatic staleness checks.
- Added clear error message when a base ref is not found during `check --base`, suggesting `fetch-depth: 0`.

### Changed

- `writeGeneratedFile` now wraps managed `.md` formats in markers on first write, preserving surrounding content on subsequent regenerations.
- Non-managed formats (`.cursorrules`, `.windsurfrules`, `.clinerules/snippetfence.md`, `.cursor/rules/protect-fenced.mdc`) continue to overwrite fully.
- Updated README GitHub Actions example to include `fetch-depth: 0`, SARIF upload, `validate`, and `generate --check`.

### Tests

- Added regression coverage for `generate --check` up-to-date, stale, and missing cases.
- Added regression coverage for managed marker round-tripping and non-managed content preservation.
- Added regression coverage for missing base ref returning a failed result.

## 1.2.0 - 2026-07-19

### Added

- Detect deletion of fenced files in staged, working-tree, and ref-based checks (`--diff-filter=D`).
- Detect renamed files that strip fence markers, checked at both old and new paths (`--diff-filter=R` with `-M`).
- Honor `include`/`exclude` config patterns during enforcement — excluded files are now skipped in all check modes.
- Group multiple line edits within the same protected region into a single violation with all affected lines.
- Add `deletedFile` and `modifiedLines` fields to `Violation` type for richer violation reporting.
- JSON and SARIF reports now include `modifiedLines` and `deletedFile` fields.
- CI now runs on both `ubuntu-latest` and `windows-latest`.

### Fixed

- Added `-M` (rename detection) to all internal git diff invocations so renames are consistently detected.
- Renamed file targets no longer produce false full-add violations via path-filtered diffs.
- Rename sources no longer appear as false deleted-file violations when rename detection is active.

### Changed

- Internal diff helpers now use `git diff -M` for consistent rename detection across staged, working-tree, and ref-based checks.
- Internal helper functions (`getStagedDeletedFiles`, `getWorkingTreeDeletedFiles`, `getDeletedFilesBetweenRefs`, `getRenamedFiles`, `getRenamedFilesBetweenRefs`) are no longer exported.
- `checkRenameViolations` now accepts optional `baseRef`/`headRef` parameters for accurate ref-based rename checks.

### Tests

- Added regression coverage for staged and ref-based rename detection (fence stripping, fence preservation, staged renames).
- Added regression coverage for deleted file detection (fenced and unprotected files).
- Added regression coverage for config scope enforcement (excluded files skipped, include-only paths).
- Added regression coverage for violation grouping (multiple edits in one region, separate regions).
- Updated existing tests to account for grouped violations.

## 1.1.0 - 2026-07-19

### Added

- Added `snippetfence.yml` config support with defaults, per-path rules, severity, owners, tags, and message metadata.
- Added `snippetfence validate` to report config and fence health issues in human-readable and CI-friendly formats.
- Added `snippetfence add <file> --start <line> --end <line>` to insert fence markers safely with syntax-aware comment styles.
- Added SARIF reporting, report file output, and explicit `--base` / `--head` diff support for CI and pull request workflows.
- Added richer MCP protection metadata including severity, owners, tags, and message fields.

### Changed

- Upgraded `check` output to include policy-aware severities, machine-readable JSON, and configurable failure thresholds via `--fail-on warn|error`.
- Made YAML config take precedence over legacy `.snippetfencerules` while preserving legacy compatibility when YAML is absent.
- Expanded repository validation so config warnings and malformed fence layouts can be surfaced together.
- Normalized machine-readable relative paths across JSON, SARIF, and MCP responses.
- Corrected `validate` file counts to report all scanned files, including clean repos.
- Updated the package test script to build `dist` before running Vitest so CLI integration tests always exercise fresh artifacts.

### Tests

- Added regression coverage for YAML config parsing, ordered policy resolution, SARIF/report-file output, base/head diffing, fail-on severity behavior, validate aggregation, add command insertion, and MCP metadata responses.
- Added sanity coverage for invalid-glob plus unmatched-rule interactions, machine-readable path normalization, `validate --ci` file counts, invalid `add --style`, and overlapping `add` ranges.

### Docs

- Updated the README and implementation plan to document the v1.1 policy-aware workflow, migration path, and release checklist status.

## 1.0.4 - 2026-07-19

### Added

- Added trusted publishing support for npm releases from GitHub Actions.
- Added a release guard that verifies the pushed tag matches the package version before publishing.

### Changed

- Updated the release workflow to use current GitHub Actions versions plus a trusted-publishing-compatible Node.js and npm runtime.
- Published GitHub repository metadata improvements, including description, homepage, topics, tags, and release entries for prior versions.
- Normalized `package.json` repository metadata to exactly match the GitHub repository for npm trusted publishing.

## 1.0.2 - 2026-07-19

### Fixed

- Detect deletion-only edits inside fenced regions during enforcement.
- Make `snippetfence check --all` inspect staged, unstaged, and untracked files.
- Parse unquoted fence reasons in both line-comment and block-comment syntaxes.
- Install Husky hooks with a shebang and executable permissions when possible.
- Report hook protection in `snippetfence doctor` only when SnippetFence is actually wired into the detected hook manager.
- Update existing `lefthook.yaml` files in place instead of creating a separate `lefthook.yml`.
- Pin published pre-commit hook metadata to the package entrypoint and make generated local pre-commit entries use `npx --no-install`.

### Tests

- Added regression coverage for deletion-only diffs, `--all` staged and untracked behavior, unquoted reasons, Husky installation, doctor hook detection, `lefthook.yaml`, and shipped pre-commit metadata.

### Docs

- Updated `README.md`, generated agent instruction files, and contributor docs to match the current enforcement and hook behavior.

## 1.0.1 - 2026-07-19

### Fixed

- Corrected GitHub repository metadata in `package.json` so npm points to the real repository.
- Fixed the README license badge and related links to use `Vaithorat/snippetfence`.
- Kept npm package metadata aligned with the published repository URLs.

## 1.0.0 - 2026-07-19

### Added

- Initial public release of `snippetfence`.
- Fence parsing and repository scanning for protected regions across multiple comment syntaxes.
- Enforcement for protected-region changes via staged git diff checks.
- Hook installation support for Husky, pre-commit, Lefthook, and raw git hooks.
- Agent instruction generation for Claude, AGENTS.md, Cursor, Gemini, Copilot, Windsurf, and Cline.
- MCP server support for real-time protection checks.
- `doctor` command, configuration file support, CI-friendly output flags, and extended CLI coverage.

### Changed

- Bundled build output, docs, tests, and project tooling were included for the first published package.
