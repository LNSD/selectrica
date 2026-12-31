# selectrica - Agent Guide

Selectrica (a codename) is a mobile client for [Multica](https://github.com/multica-ai/multica), the AI agent
work-management platform. It is an Expo app, written in TypeScript with React Native and React Navigation, and it
talks to a Multica server over the same HTTP API the `multica` CLI uses. The API client, its errors, its
schemas and the app's services are written with [Effect](https://effect.website): `Schema` for every shape that
crosses the network, tagged errors for every failure, and services provided by layers.

The design is not settled. The release requirement document (PRD) in `docs/arch/` states what the release must
do, and decision records (ADRs) settle its consequential decisions. Within that approved scope, a short issue with
a goal and observable acceptance checks is enough to start building; [Brief-Led Changes](#brief-led-changes) says
what still needs a document. Do not infer structure that is not on disk.

## The Goal: The Experience on a Phone

**How selectrica feels in the hand is the point of the app. The user's experience on a phone comes first, ahead
of every other design concern.** The user can already read and act on Multica from a browser or the CLI.
Selectrica earns its place only if checking on agents and their work from a phone is plainly faster and easier
than that.

The user is a person with a phone, a few spare seconds and an unreliable connection. Judge every decision from
that seat:

- **It is fast.** The app opens on Chats. What the phone holds shows at once and is refreshed in the
  background. A tap answers immediately, even when the server has not answered yet.
- **It tolerates being offline.** A flaky or absent connection degrades the app, never breaks it: what was
  loaded stays readable, stale data is marked as stale, and an action taken offline is either queued or
  refused up front, never lost silently.
- **An error is clear and actionable.** It says what failed in the user's terms, whether the user's data is
  safe, and what to do next: retry, sign in again, or wait. A raw status code, a stack trace or an endless
  spinner is a bug.
- **It is built for one hand and a small screen.** The common action is one tap away, and nothing important
  hides behind a gesture the user has to discover.
- **The surface stays small.** A screen or an option that makes the common path slower or harder to learn
  needs a strong reason to exist.

When this experience conflicts with another concern, such as a simpler implementation, fewer requests, internal
elegance, or a faster path to a feature, the experience wins. The code absorbs the complexity so the user does
not. A trade against it is made on purpose: state what the user loses and why in the pull request, and in an ADR
when the trade is consequential in the sense of [Brief-Led Changes](#brief-led-changes).

What this asks of each kind of work:

- A PRD states the experience it wants: the screens the user moves through, what they see while waiting, and
  what they see when the network or the server fails.
- An ADR that chooses a flow, a cache or an error presentation shows the alternatives as the user would meet
  them, and argues the choice from the user's seat.
- A change to anything a user touches shows the before and after from the user's side: the screen, the
  loading state, the error text.
- A review treats a slow screen, lost input or an unhelpful error as a defect, not as taste.

## The Goal: An App Built to Be Observed

**The app is built to be observed. Every behaviour can be exercised by an automated check, every failure leaves
evidence an agent can read without a human, and speed is measured against a budget, not judged by feel.**

This goal serves [The Goal: The Experience on a Phone](#the-goal-the-experience-on-a-phone) and does not outrank
it. Agents build and review most of selectrica, so a behaviour no check exercises and a failure that leaves no
trace are both regressions waiting to ship unseen.

What this asks of a change:

- New behaviour of the app comes with a check that exercises it, through the same path the user or the caller
  takes. Only production code gets tests; workflow tooling (recipes, skill scripts, CI) is checked by running it.
- A failure path leaves evidence a later run can read: what failed, where and why, without a human
  reproducing it.
- A claim that something is fast or slow rests on a measurement, not on how it felt.

## Platform Scope: Android Only

**Selectrica targets Android only, for now. iOS is out of scope.**

- Do not design, implement or test for iOS: no iOS-specific screen, behaviour, native code, build, simulator run
  or acceptance check, and no iOS finding in a review or an audit.
- Keep the code ready for iOS later. Prefer the cross-platform Expo and React Native API over an Android-only
  one, and keep Android-specific code behind a platform check or a `.android.ts(x)` file, so that adding iOS
  later is an addition and not a rewrite.

## Accessibility Scope

**Accessibility (a11y) is out of scope for all agents.** Do not plan or implement accessibility work,
raise accessibility findings in review, or add or run dedicated accessibility checks. This includes
TalkBack speech and focus, large-text checks and accessibility audits.

Leave these checks out of acceptance criteria, QA reports and handoffs, even when older issues or test
notes mention them. They leave no coverage gap, require no waiver and never block approval. For a mixed
criterion, verify the in-scope behavior only. For example, check that copying shows a notice without
checking whether TalkBack announces it.

Keep running the standard suites unchanged. Functional tests may still locate controls by role or label.

## Upstream Sources

Selectrica reimplements a Multica client. [adr-006](docs/arch/adr-006-multica-compatibility.md) is the record, and
where this section and the record differ, the record wins.

- **Any upstream source may be read**, by anyone, for documents and for code: `server/`, `apps/`, `packages/`
  and their tests included. A contract fact a PRD or ADR states names the commit it was read at.
- **Nothing is copied.** No upstream code, test, wording, translation string, screenshot or other asset, and no
  file ported line by line. A review treats copied or ported upstream code as a defect. The upstream `LICENSE`,
  Part I 1(b), binds an interface derived from upstream interface code to keep Multica's logo, name and
  attribution.
- **A test fixture is a recorded server reply, live connection message or `multica` CLI output** (decision 4),
  named by the server it came from, with credentials and personal data replaced.
- **Selectrica's design is its own** (decision 5). Its look may follow Multica's. By owner exception the
  README keeps the title Multica Mobile and the Multica logo, and the phone shows the app as Multica, with that logo
  as its icon, and with the logo and the name Multica on its launch screen. The welcome page shows the logo too. The logos of agent
  tools in `assets/images/tools/` are copied from Multica's web app, and its README records the source of each. The link
  scheme is `multica`. Nothing else is excepted: no screen inside the app carries the name as its own, and no other screen carries the Multica logo.

## Quick Start

If you are an AI agent working on this repository, follow these rules first:

1. Invoke `/code-rules` before planning or coding. Load the `docs/code/` rules that govern the affected module or concern, and the accepted decision records in `docs/arch/` that bind it.
2. Use skills for common operations. Invoke `/code-format`, `/code-check`, `/code-test`, `/code-rules-check`, `/docs-rules`, `/docs-rules-check`, `/feat-discovery`, `/feat-validate`, or `/feat-status` instead of inventing direct commands.
3. Follow the validation order: format, type-check, lint, then targeted tests when warranted.
4. Fix all type errors and lint findings. Do not leave known warnings behind.
5. Keep changes small, compliant with the code rules, and aligned with the architecture and feature docs.
6. Judge every choice a user can see by [The Goal: The Experience on a Phone](#the-goal-the-experience-on-a-phone). It outranks implementation convenience.

Testing default: run tests only after `/code-format` and `/code-check` are green. Default to the tests of the edited module. Escalate to the whole suite only for shared modules, shared types, or changes to `package.json`, the lockfile or the tool configuration.

Builder, Verifier and Tester keep host and device check logs under this worktree's ignored
`.android-target/run/`. Use a separate log for each suite or pass. For a required comparison,
identify the base and candidate logs by full revision and run the same scenario on both builds.

Every change gets the offline checks. Device changes add the functional or acceptance checks.
Coverage accumulates across handoffs. Builder runs the affected checks while editing and hands off
the candidate revision, evidence and gaps. Tester and Verifier independently review the evidence
and complete missing, invalidated or explicitly challenged checks. Record the reason for a recheck.
Changing roles alone never requires a repeat. Follow `/code-test` for the scope of each result.
Independent review and manual QA remain due.

Reserve mutation testing for Coverage Reviewer during the scheduled weekly QA assessment on
`main`. Follow `/code-test` for one scoped, report-only run at the pinned revision, included in the same QA report.
During development, delivery QA, rechecks and ad hoc reviews, skip Stryker and manual fault injection.
Never request or require mutation evidence for delivery. Keep ordinary tests and bug regression
checks, including reproducing the real bug before the fix and verifying the fix.

Skip performance tests during development, including PR review, QA and rechecks. Run only the
measurements directly required by the issue, such as launch timing for a startup optimization.
A skipped performance check leaves no gap in routine PR coverage.

| Tier | What | When |
|---|---|---|
| `offline` | `/code-format`, `/code-check` and the tests above | Every push, locally. Hand off without waiting for CI |
| `functional` | Check the affected behavior on one build. Cite kept evidence at its original revision and use `/android-loop` for outstanding journeys | Assess gaps on every return after the first device pass |
| `acceptance` | Full acceptance pass on the emulator with `/android-loop`: themes, landscape, untimed startup | Once per pull request, and again only when shared code changed widely |

Before shipping each release candidate, run release regression validation through `/android-loop`
on a quiet host. Require acceptance and passing cold-launch and Android bundle size budgets
for that revision. Missing or inconclusive results block release.

Follow [tests-organization](docs/code/tests-organization.md) for test placement and
[tests-tiering](docs/code/tests-tiering.md) for tags and cumulative coverage. Use `/code-test` to run a
tier or select one kind of test. Device tests read state from the emulator screen. iOS and physical
phones are outside these tiers.

## Workspace

One Expo app at the repository root, managed with pnpm. The Nix flake (`flake.nix`, `flake.lock`) is the only
source of the toolchain: node, pnpm, just, uv, gitlint and pre-commit, locally and in CI. Run every command
in its dev shell, as `nix develop -c just <recipe>`, unless your shell already has it loaded through direnv. Screens live in `src/app/`, grouped by feature in `src/app/<feature>/` and registered in one React Navigation
native stack declared in `src/app/navigator.tsx` (adr-017). The Multica client is `src/client/`, the design system
`src/design/`, the Effect services that outlive a screen `src/services/`, and `src/runtime/` alone wires the phone's
adapters into their layers. Native Android code the app needs sits in `modules/`, as local Expo modules that
autolinking adds to the build; `docs/code/modules-layout.md` says what lives where and what each may import, and the
lint enforces it. Tests sit beside the code as `*.test.ts`, or under `test/`.
Biome formats and lints, `tsc` type-checks, and Vitest runs every test from one `vitest.config.ts`: the `logic`
project runs the TypeScript tests, and the `mobile` project runs the screen integration tests in `test/mobile/`
as `*.test.tsx` with `vitest-native`. Tests import from `vitest`, never call `jest.*`.
The `device` project runs the self-hosted tests and the Maestro flows in `test/android/` on a leased emulator. `/android-loop` is the one
command for checking a change on an Android target, for Builder, Tester and Verifier.

When `nix` is not on PATH, an agent shell may simply have skipped the Nix profile. Check the default profile
before reporting Nix missing, and use it for the current shell:

```bash
command -v nix || { [ -x /nix/var/nix/profiles/default/bin/nix ] && export PATH="/nix/var/nix/profiles/default/bin:$PATH"; }
command -v nix || echo "Nix is not installed: install it (https://nixos.org/download), then open a new shell" >&2
```

Report Nix missing only when the second check fails. An empty `adb devices` list before `/android-loop` starts
does not mean the emulator is missing: the loop, a journey and a profile each boot this worktree's emulator when it has
none, and stop it when they exit. Report a target problem only when the loop fails at `android-target`.

The host runs a limited number of emulators, and a profile has the host alone, so an Android command may wait up to
30 minutes. It says what it waits for: let it wait, and never start it again. `just android-diagnostics` shows the
limit, the line and where the log is. Worktrees on revisions from before the daemon keep working, but do not queue.
`/android-target` has the details.

### Tooling

Use the latest stable release of the standard tooling for Expo and React Native development, and get every
tool through the Nix flake:

- **Nix is the only way a tool enters the project.** Add a tool to `flake.nix`, then use it through the dev
  shell. Do not install it globally, with `npx`, `pnpm dlx`, Homebrew, `apt`, `curl | sh`, or a version
  manager (`nvm`, `fnm`, `volta`, `asdf`, `corepack`).
- **Prefer the standard tool over a niche one.** Use what the Expo and React Native documentation recommends
  (Expo CLI, EAS CLI, the Android SDK, Maestro) before reaching for an alternative, and add an alternative
  only with a recorded reason.
- **Effect is the framework.** Reach for Effect and its `@effect/*` packages (Schema, services and layers,
  `@effect/vitest`) before adding another library for validation, errors, dependency injection, concurrency
  or testing. Keep every `effect` and `@effect/*` package on the same, latest stable release.
- **Use the latest stable version.** When adding or bumping a tool, take its latest stable release from
  nixpkgs, or update `flake.lock` (`nix flake update`) to get it. Do not pin an older version without a
  comment in `flake.nix` that says why.
- **Keep the flake and `package.json` consistent.** Node and pnpm versions come from the flake; JavaScript
  libraries and Expo SDK packages come from `package.json` and the lockfile, aligned with
  `npx expo install --check` run inside the dev shell.

`justfile` is the command authority. Every script lives inline in its recipe, as a shebang recipe when it
needs more than one line, or, when it belongs to a skill, in that skill's `scripts/` directory; there is no
top-level `scripts/` directory. Use `just --list` to discover recipes; do not duplicate their
implementation in documentation.

## Authority Order

When guidance conflicts, use this precedence:

1. Skills in `.agents/skills/` define command workflows, flags, escalation rules, and operational details.
2. `AGENTS.md` defines repository-level workflow, policy, and navigation.
3. `docs/code/` defines the authoritative code rules. An accepted decision record in `docs/arch/` binds code
   the same way.
4. Merged implementation and its tests establish shipped behavior. `docs/feat/` describes it and is kept in
   step with it.
5. Any other document in `docs/arch/` records what was required or decided, and binds nothing.
6. Other docs are supporting context.

Do not duplicate command recipes in project docs. Put command behavior in the relevant skill and link to it by skill name.

## Canonical Resources

| Resource | Purpose |
|---|---|
| `AGENTS.md` | Project-level agent policy and workflow |
| `.agents/skills/` | Canonical command workflows and operational instructions |
| `.claude/` | Claude Code settings; `.claude/skills` is a compatibility symlink to `.agents/skills/` |
| `docs/arch/` | Architecture documents written before and while a release is built: product requirements (PRDs) and decision records (ADRs), numbered in one shared sequence |
| `docs/code/` | Authoritative code rules |
| `docs/feat/` | Feature documentation describing shipped behavior |
| `docs/__meta__/` | Specs: the rules for writing each corpus under `docs/` and the skills, a prose `.md` plus the JSON half `lorecraft check` applies |

## Skill Routing

Use the relevant skill before running covered operations:

| Need | Skill |
|---|---|
| Load the code rules before work | `/code-rules` |
| Check a changeset against the rules | `/code-rules-check` |
| Find who uses a service, what an Effect fails with or needs, or preview an Effect fix | `/code-inspect` |
| Format TypeScript | `/code-format` |
| Type-check and lint | `/code-check` |
| Run targeted tests | `/code-test` |
| Deep review before a PR | `/code-review` |
| Load feature context | `/feat-discovery` |
| Validate feature implementation | `/feat-validate` |
| Inspect feature maturity | `/feat-status` |
| Load the doc rules before writing, a PRD or an ADR included | `/docs-rules` |
| Check a document against the doc rules | `/docs-rules-check` |
| Write or change a spec in `docs/__meta__/` | `/docs-rules-creator` |
| Write or check an agent skill | `/skills-check` |
| Diagnose the Android toolchain, start or stop the Android target | `/android-target` |
| Build and install the Android app, edit with Metro | `/android-build` |
| Run a journey on the Android target | `/android-test` |
| Time or trace the Android cold launch | `/android-profile` |
| Check a change on Android in one command, or replay a result | `/android-loop` |
| Measure delivery time, tokens, repeated checks and defects per merge | `/delivery-report` |
| Commit message help | `/commit` |

Only run direct `pnpm`, `just`, or tool-specific commands when no skill covers the operation, or when the skill explicitly instructs you to run that command.

## Development Workflow

Follow this workflow for code changes, feature work, and bug fixes:

1. Research the code. Identify affected modules, screens, architecture documents, feature docs, tests, and existing patterns. Use `/code-inspect` for usages, layers and inferred types.
2. Start from the issue and the architecture documents. A change is built to its issue's goal and acceptance checks, the release PRD and the accepted ADRs in `docs/arch/` that bind it. Write a new document first only when [Brief-Led Changes](#brief-led-changes) says the decision needs one.
3. Invoke `/code-rules`. Load the module-specific, core, architectural, or principle rules that match the task before drafting a plan or editing code.
4. Load feature context when shipped behavior is involved. Use `/feat-discovery` for feature semantics and `/feat-validate` when checking implementation against documented behavior.
5. Plan from loaded guidance. The plan must reflect repository conventions for module layout, error handling, documentation, tests, and validation boundaries.
6. Implement the smallest correct change. Prefer clear, type-safe, maintainable code over clever abstractions.
7. Run `/code-format` after each coherent edit chunk and before checks.
8. Run `/code-check`. Fix type errors first, then lint findings. Re-run until clean.
9. Run `/code-test` only after format, type-check and lint are clean, using the smallest scope justified by the blast radius.
10. Run `/code-rules-check` once the implementation is complete. It checks the changeset against the rules in `docs/code/` and reports violations with the document behind each one. Fix every finding, or record why the deviation is deliberate.
11. Complete by documenting skipped tests or checks and calling out residual risk. Use `/code-review` when the change is large or risky enough to need bugs, regressions, security, and soundness examined as well.

If validation fails, fix the issue and return to `/code-format`, then `/code-check`, then `/code-test` as needed.

## Brief-Led Changes

Within the approved scope of the current release, an issue with a goal and observable acceptance checks is a
sufficient brief. Reuse the release PRD; do not open a separate specification issue or document for an ordinary
change.

- **Reversible choices are made in the implementation.** A layout, a copy string, a loading state or a module
  split is chosen by the implementer and stated in the pull request, not decided in a document first.
- **Consequential decisions need an ADR first.** Write one, through `/docs-rules`, when a change sets or moves a
  trust boundary, changes how or where data is stored on the phone (credentials included), or changes
  compatibility with a Multica server, a stored format or a published update.
- **Some things stay fixed whatever the brief says.** Public contracts, the no-copy rule, security,
  explicit product decisions, formal approval of a PRD or ADR, and the review and testing requirements in this
  guide all still apply.

## Planning Requirements

Plans must be grounded in the loaded rules and the recorded decisions, not assumptions. This applies equally when the user explicitly asks for a plan.

Before drafting a plan, agents must:

1. Understand the request and likely affected modules.
2. Read the issue, the release PRD and the accepted ADRs in `docs/arch/` that the request touches.
3. Invoke `/code-rules` for the relevant implementation guidance.
4. Load the boundary rules when the change parses external input, such as a response from the Multica API or data read back from the phone's storage.
5. Write down what the user sees and does after the change, online and offline, and check it against [The Goal: The Experience on a Phone](#the-goal-the-experience-on-a-phone).
6. Take a reversible choice yourself and state it in the pull request. Ask a concise question only when the choice is not reversible, or when the requirements are ambiguous enough that implementation would be guesswork.

Skipping `/code-rules` commonly causes invalid plans, such as using the wrong module layout, error pattern, or validation boundary.

## Validation Gates

Use these gates before considering work complete:

| Gate | Requirement |
|---|---|
| Format | `/code-format` after edits and before checks |
| Check | `/code-check` after formatting; type errors must be fixed |
| Lint | `/code-check` lint path; findings must be fixed |
| Generated code | `just gen` after changing a generator's input; `just check-gen` fails when its output is not committed and current |
| Tests | `/code-test` after checks are green; default to the edited module |
| Rules | `/code-rules-check` after tests pass; every violation fixed or justified |
| Docs write | `/docs-rules` before writing or editing anything under `docs/` |
| Docs rules | `/docs-rules-check` after editing anything under `docs/`; `lorecraft check` decides the mechanical rules |

Do not run tests before the type-check and lint are clean. Do not broaden test or check scope for convenience; broaden only when the skill's blast-radius signals apply. A test filter that ran zero tests is no evidence.

## Coding Principles

**Make invalid states unrepresentable.** Encode invariants in the type system to enforce them at
compile time. Use runtime checks for facts the compiler cannot verify, such as whether
external input is valid. Capture those guarantees in the resulting types so callers can rely on them.

The `principle-*` documents are the design rules. Their `/code-rules` catalog descriptions state each rule in
full, so loading the catalog gives you all of them; read a full document when you need its examples or its
Pragmatism Caveat to argue a decision.

## Documentation Rules

- The code rules in `docs/code/` are authoritative for implementation style; "code rules" and "code guidelines" name the same corpus.
- Architecture documents in `docs/arch/` state what a release must do (PRD) and record its consequential decisions (ADR). An accepted ADR binds code like a code rule.
- Feat docs in `docs/feat/` describe shipped behavior; merged implementation and its tests establish it. A feat doc links the PRD and the ADRs it comes from; an architecture document never links a feat doc.
- A change that alters behavior updates the affected feat doc in the same pull request. When code and a doc disagree, investigate which one matches the intended behavior before changing either, then fix the other in the same change.
- Use `/docs-rules` before writing or editing anything under `docs/`; it routes to the specs that govern the document.
- Use `/docs-rules-check` after editing anything under `docs/`; it resolves a document's specs from its path.
- Use `/feat-discovery` for feature context before behavior changes.
- Use `/feat-validate` to check documented functionality against implementation and tests.
- Use `/feat-status` when asked about maturity, readiness, or implementation status.

## Commits and Pull Requests

Commit only when requested, through the `/commit` skill: Conventional Commits, signed, with a DCO sign-off, and
no AI attribution or session links. A pull request holds exactly one commit; its title is the commit title, and
its description is the commit body without the `Signed-off-by:` trailer, followed by the issue links.
`CONTRIBUTING.md` states the rest.

## Essential Conventions

- Never expose secrets, keys, or credentials.
- Validate external input at boundaries; keep trusted domain code simple.
- Preserve type safety. Prefer types that prevent invalid states.
- Keep docs and code in sync in the same change.

## Project References

- Project overview: `README.md`
- Documentation entry point: `docs/README.md`
