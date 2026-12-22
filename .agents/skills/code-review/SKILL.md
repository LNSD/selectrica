---
name: code-review
description: Review a change for design and type safety across callers, rule compliance, bugs, regressions and security. Use before opening a PR or when a change needs scrutiny beyond /code-rules-check.
---

# Code Review

A thorough review of the current branch, run locally. It performs `/code-rules-check` at review depth — fanned
out across rule groups — and adds what a compliance check cannot see: logic gaps, regressions, security,
safety, and soundness.

## When to Use This Skill

- Before opening a PR
- After a large, risky, or long-running implementation
- Reviewing someone else's branch locally
- When `/code-rules-check` is clean but the change still warrants scrutiny

For the routine "does this follow the rules?" pass after finishing a piece of work, use `/code-rules-check`
alone — it is a fraction of the cost and is the gate in the development workflow.

## Review Checklist

Please review this code change and provide feedback on:

### 1. Security Concerns

Review for security vulnerabilities:
- Exposed secrets or credentials
- A token or credential kept outside secure storage, written to a log, or sent to a host other than the configured Multica server
- A type escape (`any`, `as`, `@ts-expect-error`, a non-null `!`) that hides an unchecked value
- For code on a trust boundary (an HTTP response, a deep link, persisted state), check it against the boundary rules that `/code-rules` selects

### 2. Design and Type Safety

Start the compliance pass in §6 once. Independently challenge the design across the boundaries between
review groups. Pick a changed contract and trace a real caller through its success and failure paths.
What does that caller assume, where is the assumption established, and can it expire before use?

- For changed types, compare what a caller can construct with what the implementation handles. Follow
  inferred types through wrappers and defaults. Look for an illegal call that passes today's signature
  and a legal call that a proposed fix would accidentally exclude. For a negative type test, verify
  the adjacent valid call and check that the expected error comes from the intended argument. A
  misspelled name can also satisfy an error expectation.
- For stateful work, trace an interruption, late result or failed refresh where relevant. Check the
  lifetime of the owner, what remains visible offline and what happens to pending input.
- For an extension, challenge the peer comparison from §6. Would the same caller need a different
  setup, cleanup or recovery path? Trace the difference to a requirement or show the extra work it
  imposes. Check that the proposed alignment preserves genuine differences in ownership or behavior.

Use the evidence to challenge the compliance results, including passes. Report a design risk outside
the written rules only with a concrete failure or maintenance consequence. A hypothetical feature
alone is insufficient.

### 3. Potential Bugs

Look for common programming errors such as:
- Off-by-one errors
- Incorrect conditionals
- Use of wrong variable when multiple variables of same type are in scope
- `min` vs `max`, `first` vs `last`, flipped ordering
- A floating promise or an Effect that is built but never run
- A `switch` over a union that silently ignores a new member

### 4. Unchecked Failures

Identify failure paths that cannot be locally proven to be unreachable:
- A thrown exception, a `throw` inside an Effect, or a call to a library that throws, outside the error channel that `principle-least-surprise` requires (see `/code-rules`)
- A non-null `!` or an index into an array or record whose element may be absent
- A failure on external data; decoding it is owned by the boundary rules that `/code-rules` selects

### 5. Backwards Compatibility

Verify backwards compatibility is maintained:
- A removed or renamed public item, or a changed signature, without the version bump it needs
- A change to the persisted state or the deep links an installed app already relies on, without a migration
- An assumption about the Multica API that an older server does not meet
- A raised Expo SDK or minimum OS version, or a new native dependency that needs a new build

### 6. Code Rules Compliance

Run `/code-rules-check` at review depth. Request one reviewer per group in parallel regardless of diff
size when available. Apply the same procedure inline for any remaining groups. That skill owns selection,
checklists, exceptions and coverage reporting.

Reconcile the group reports with the caller traces from §2. Resolve disagreements against the actual
declaration, caller and governing rule. Report unresolved evidence gaps explicitly. Present each defect
once, with its supporting rules, and include the consolidated coverage in the final review.

### 7. Testing

Evaluate test coverage and quality:
- Reduced test coverage without justification
- Tests that don't actually test the intended behavior
- Tests with race conditions or non-deterministic behavior
- Integration tests that should be unit tests (or vice versa)
- Changes to existing tests that weaken assertions
- Changes to tests that are actually a symptom of breaking changes to user-visible behaviour

### 8. Performance

Check for performance issues:
- A re-render or a request repeated on every keystroke or scroll, which a phone pays for in battery and data
- Work on the JS thread that blocks a gesture or an animation
- Inefficient algorithms or data structures

### 9. Documentation

Ensure documentation is up-to-date:
- TSDoc on every exported item the change adds or alters
- The README and the feature docs reflect current behavior
- A change that departs from an accepted decision record in `docs/arch/` comes with the record that supersedes it

### 10. Dead Code

Find dead code that is not caught by warnings:
- Overriding values that should be read first
- Silently dead code due to `export`
- `console.log`, `debugger` or a `TODO` stub left in production code

### 11. Inconsistencies

Look for inconsistencies between comments and code:
- Documentation that doesn't match implementation
- Misleading variable names or comments
- Outdated comments after refactoring

### 12. Documentation Validation

When reviewing PRs, validate documentation alignment:

#### Format Validation

- **Architecture documents** (`docs/arch/*.md`): Invoke `/docs-rules-check` to validate format compliance
- **Feat docs** (`docs/feat/*.md`): Invoke `/docs-rules-check` to validate format compliance
- **Code rules** (`docs/code/*.md`): Invoke `/docs-rules-check` to validate format compliance

#### Implementation Alignment

- **Feature docs**: Invoke `/feat-validate` to verify feature documentation aligns with actual code implementation
- Check whether code changes require feature doc updates (new features, changed behavior)
- Check whether feature doc changes reflect actual implementation state

**Process:**
1. Check if PR modifies files in `docs/arch/`, `docs/feat/` or `docs/code/`
2. If architecture or feature docs changed: Run `/docs-rules-check` skill for format validation
3. If code rules changed: Run `/docs-rules-check` for format validation
4. If PR changes feature-related code OR feature docs: Run `/feat-validate` to verify alignment
5. Report any format violations or implementation mismatches in the review

## Notes

### Focus on Actionable Feedback

- Provide specific, actionable feedback on actual lines of code
- Avoid general comments without code references
- Reference specific file paths and line numbers
- Suggest concrete improvements

### Rule Compliance is Critical

Rule violations should be treated seriously as they:
- Reduce codebase consistency
- Make maintenance harder
- May introduce security vulnerabilities (in security-sensitive modules)
- Conflict with established architectural decisions

Always run the pattern violation review (section 6) as part of every code review.

### Review Priority

Sections are ordered by priority — review from top to bottom:
1. **Security concerns** (§1, highest priority)
2. **Design and type safety** (§2)
3. **Potential bugs** and **unchecked failures** (§3–4)
4. **Backwards compatibility** (§5)
5. **Code rule violations** (§6)
6. **Testing** (§7)
7. **Performance** (§8)
8. **Documentation**, **dead code**, and **inconsistencies** (§9–11)

## Next Steps

After completing the code review:
1. Provide clear, prioritized feedback
2. Distinguish between blocking issues (bugs, security) and suggestions (style, performance)
3. Reference specific patterns from `docs/code/` when flagging violations
4. Suggest using `/code-format`, `/code-check`, and `/code-test` skills to validate fixes
