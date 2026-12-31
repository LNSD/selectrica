---
name: code-inspect
description: Inspect TypeScript and Effect code by meaning with the typegraph MCP tools, or from the command line when they are missing. Use to find who uses a service or what its layer needs, which errors an Effect can fail with, why Effect reports a finding, or to preview its quick fix; also when a typegraph tool is absent, not ready or looks stale. Not for validating a change, use code-check for that
allowed-tools: Bash(just install) Bash(just check:*) Bash(just check-effect:*) Bash(git grep:*) mcp__typegraph__ts_project_info mcp__typegraph__ts_navigate_to mcp__typegraph__ts_references mcp__typegraph__ts_dependents mcp__typegraph__ts_hover mcp__typegraph__ts_effect_diagnostics mcp__typegraph__ts_code_actions
---

# Code Inspection

Answers questions about the code before and while you edit it. It never validates a change: `/code-check` does, and it
needs neither an MCP server nor an editor. Use plain text search for strings, comments and file names.

The tools are named `mcp__typegraph__ts_*` in Claude Code; other runtimes may show another prefix. Load their schemas
first if your runtime defers them.

## 1. Check the backend

Run `just install` in the checkout, wait for it to end, then call `ts_project_info` once per session. A session that only
reads code needs the install too.

| What you see | What it means | What to do |
|---|---|---|
| `backend.exe.source` is `@effect/tsgo` | Effect support is there | Go on |
| Any other source, or `unavailable: true` from a tool | Plain TypeScript: no Effect findings, which is not the same as none found | [Fallback](#4-fallback-without-the-tools) |
| `typegraph is not ready` | No checkout, or no dependencies yet | Install, then call again |
| `typegraph is unavailable`, or it stops again on the next call | This revision or host cannot run it | [Fallback](#4-fallback-without-the-tools) |
| No `ts_*` tool in the session | The server is not registered for this agent | [Fallback](#4-fallback-without-the-tools) |

`ts_project_info` prints the root as `.`, so it does not prove which checkout answers. The absolute paths in a fix
preview do.

**Edits to source files show up by themselves. A change to `tsconfig.json` or to dependencies does not: it needs a fresh
session.** Switching to a revision that changes either counts too. Until then the tools mix old and new configuration
while `ts_project_info` still looks right, so use the fallback for the rest of the session.

## 2. Pick the tool

| Question | Tool |
|---|---|
| Where is this service or function declared? | `ts_navigate_to` with `symbol` |
| Who uses this service? | `ts_references` with `file` and `symbol`: each `yield* TheService` is a dependent |
| Which files import this module? | `ts_dependents` with `file`, `depth: 1` and `includeTypeOnly: true`, or it leaves out type-only imports |
| What does this service's layer need? | `ts_hover` on the `layer` export: the third parameter of `Layer<provides, error, needs>` |
| What can this Effect fail with? | `ts_hover` on it: the second parameter of `Effect<success, error, needs>` |
| What does Effect find wrong in this file? | `ts_effect_diagnostics` with `file` |
| What would the quick fix change? | `ts_code_actions`, see below |

Prefer `ts_hover` to `ts_type_info` for an Effect: the latter shortens long types and can drop members of the error or
the needs (`Credential | ... 1 more ...`).

## 3. Read a finding and preview its fix

1. Call `ts_effect_diagnostics` with `file`. **No findings counts only when `summary.filesChecked` equals
   `summary.totalFiles` and is not 0.** A wrong path or a missing plugin also returns an empty list.
2. Call `ts_code_actions` with `file`, the finding's `line` and `column`, `only: ["quickfix"]`, and the finding itself in
   `diagnostics`. Without `diagnostics` it returns no fix.
3. Read the edit it returns. Nothing is written: apply it yourself if it is right. Skip the "Disable ... for this line"
   and "for entire file" actions, which only hide the finding.
4. Call `ts_effect_diagnostics` again to see the finding clear, then validate with `/code-check`.

A finding is advice. Fix those your change adds; leave the older ones to their own change.

## 4. Fallback without the tools

Say in your report that you used it. These read the files on disk, so they are never stale.

- **Who uses a service:** `git grep --untracked -nw TheService -- src test`. Without `--untracked` it misses a file you
  just added. It also matches comments and imports.
- **What Effect finds:** `just check-effect <file>...`, or no file for the whole project. It exits 0 with findings, so read
  the output. It fails when it could not check a file. It offers no fix preview.
- **What an Effect fails with or needs:** write a temporary `src/zz-probe.ts`, run `just check --noErrorTruncation`, read
  the types in its errors, and delete the file.

```ts
import type { Effect, Layer } from 'effect';
import type { sendChatMessage } from './client/chats';
import type { layer } from './services/chat-drafts';

type Call = ReturnType<typeof sendChatMessage>;
export const error: never = undefined as unknown as Effect.Error<Call>;
export const needs: never = undefined as unknown as Effect.Services<Call>;
export const layerNeeds: never = undefined as unknown as Layer.Services<typeof layer>;
```

Each line fails with `Type '...' is not assignable to type 'never'`, which names the full type. A line that does not fail
has nothing there.

## Next Steps

- Validate the change with `/code-check`.
