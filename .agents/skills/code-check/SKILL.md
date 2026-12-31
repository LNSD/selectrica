---
name: code-check
description: Type-check and lint TypeScript code after changes. Use after editing .ts or .tsx files, when user mentions type errors, linting, Biome warnings, dependency versions, or before commits/PRs. Runs `just check` (tsc) and `just lint` (Biome), after optional editor or Effect diagnostics. To explore types or usages, use code-inspect.
allowed-tools: Bash(just check:*) Bash(just lint:*) Bash(just check-effect:*) Bash(just check-releases) Bash(just check-release-range) Bash(just check-deps:*) Bash(just export:*) mcp__typegraph__ts_effect_diagnostics mcp__ide__getDiagnostics LSP
---

# Code Checking Skill

This skill validates the project codebase: types with `tsc`, lints with Biome, dependency versions against the
Expo SDK, and, when warranted, a bundle of the app. It is ordered for **minimum wall-clock time to first error**:
cheapest signal first, auto-fix before hand-fix.

## When to Use This Skill

Use this skill when you need to:
- Validate TypeScript code after making changes
- Lint code with Biome (and apply its safe fixes)
- Confirm dependencies match the Expo SDK after a dependency change
- Ensure code quality before commits or PRs

## Command Selection: Funnel

Run the stages in order. Move to the next stage only after the current one is clean.

```
Stage 0 (optional)        Stage 1 — mandatory    Stage 2 — mandatory        Stage 3 — on signal
Quick diagnostics    →    just check (tsc)   →   just lint --write     →    just check-deps / just export
```

`tsc` checks the whole project at once; there is no per-module variant, and the project is small enough that
none is needed.

## Stage 0 — Quick Diagnostics (Optional)

Use what the session has, on the files you edited, and skip to Stage 1 when it has nothing:

- **Effect code:** `ts_effect_diagnostics` from the typegraph MCP server, read as `/code-inspect` says, or
  `just check-effect <file>...` without it. Neither reports ordinary type errors.
- **An editor is attached:** `mcp__ide__getDiagnostics`, once with no `uri` as a probe, then per edited file. Agents that
  Multica starts have none.

**Stage 0 is advisory, never terminal**: the tools can be stale or unavailable, and a finding that was there before your
change does not hold up Stage 1. `just check` and `just lint` validate a change, and need no editor and no MCP server.

## Available Commands

### Type-check
```bash
just check [EXTRA_FLAGS]
```
Runs `tsc --noEmit` over the project, tests included.

### Lint
```bash
just lint [EXTRA_FLAGS]
```
Runs `biome lint`. `just lint --write` applies the safe fixes; re-run without it to list the residue, then
hand-fix it. Re-run `/code-format` if fixes changed source.

### Effect mistakes
```bash
just check-effect [FILES]
```
Reports Effect mistakes that `just check` cannot see, in the project or in the given files. It changes nothing. Findings are
advisory and exit 0, so read the output; it fails only when it could not check a file. Fix the correctness findings your
change adds.

### Recorded server releases
```bash
just check-releases
```
Runs `scripts/server-releases.ts`, which parses `src/client/` without running it and fails for a call, schema,
capability flag, header or failure code with no `@server` entry, and for a call whose route arrived after the
lower bound in `multica-releases.json` unless a `@server covered by` entry names the declaration covering it.
Run it when `src/client/` changed; the notation is the code rule `module-client-server-release`.

### Supported release range
```bash
just check-release-range
```
Runs `scripts/release-range.ts`, which fails when `multica-releases.json` does not hold exactly a lower and an upper
bound, each a tag and full SHA of a published, non-draft, non-prerelease release of `multica-ai/multica`, when the
lower bound is not a `.0` release, or when a bound's tag or SHA is written in code under `src/` outside comments,
tests and fixtures (adr-006 decisions 14 to 16 and 20). It calls the GitHub API; set `GITHUB_TOKEN` to lift the rate
limit. Run it when `multica-releases.json` changed.

### Dependency versions
```bash
just check-deps
```
Runs `expo install --check`. Run it when `package.json` or `pnpm-lock.yaml` changed.

### Bundle smoke check
```bash
just export
```
Runs `expo export --platform all`: Metro bundles the app for every platform `app.json` lists, Android and iOS.
Run it when screens under `src/app/`, `app.json`, Babel or Metro configuration, or a native dependency changed. It
writes `dist/`, which is ignored.

## Notes

### MANDATORY: Run Checks After Changes

Before considering a task complete: `just check` and `just lint` MUST pass with zero errors and zero warnings.

### Example Workflow

1. Format changes: use `/code-format`.
2. **Stage 0** — for Effect code, `ts_effect_diagnostics` or `just check-effect` on the edited files; fix what your change added.
3. **Stage 1** — `just check` → fix type errors → repeat until clean.
4. **Stage 2** — `just lint --write`, then `just lint` for the residue; hand-fix it.
5. **Stage 3** — `just check-releases` after a change to `src/client/`; `just check-deps` after a dependency change; `just export` after a routing or build change.
6. Done when every stage that ran is clean.

## Common Mistakes to Avoid

### Anti-patterns
- **Never run `tsc`, `biome` or `expo` directly** — use the `just` recipes.
- **Never silence an error with `any`, `as` or `@ts-expect-error`** to get a green check; fix the type.
- **Never skip Stage 1 because Stage 0 is clean.**
- **Never ignore lint warnings** — CI runs `just lint`.

## Pre-approved Commands

These commands can run without user permission:
- `mcp__typegraph__ts_effect_diagnostics`, `mcp__ide__getDiagnostics` and `LSP` operations — read-only.
- `just check`, `just check-effect`, `just lint`, `just lint --write`, `just check-releases`, `just check-release-range`, `just check-deps`, `just export`.

## Next Steps

After all checks pass:
1. **Run targeted tests when warranted** → Use `/code-test`
2. **Check the changeset against the rules** → Use `/code-rules-check`
3. **Commit changes** → Ensure all checks are green first
