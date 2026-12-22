---
name: code-rules-check
description: Check a changeset against docs/code/ and accepted decisions. Apply principle checklists, probe type and design contracts across callers and report findings and coverage. Use after implementation, before committing or when reviewing compliance. Use code-review for a broader bug and security review
compatibility: Reads files only. Requires a git checkout and the code rules kept as Markdown documents in docs/code/ with name and description frontmatter
allowed-tools: Bash(git diff *) Bash(git status *) Bash(git merge-base *) Bash(grep *) Read
---

# Code Rules Check

Check design and implementation against the repository's written rules. This is a read-only pass.
Use `/code-review` for risks beyond those rules.

If `docs/code/` does not exist, say so and stop: the repository has no code rules to check against.

## 1. The changeset

```bash
git status --short                                    # read untracked files separately
git diff HEAD                                         # uncommitted work, the default
git diff "$(git merge-base HEAD main)"...HEAD         # a whole branch
```

Given explicit paths or commits, check those instead. For a PR replace `main` above with the current
base ref of that PR. State the scope and comparison base. Include deletions and read new files that
the diff omits. Route documents to
`/docs-rules-check` and skills to `/skills-check` even in mixed changes. Reuse their results when
already available. If no code remains, report that and stop here.

## 2. The code rules that govern it

```bash
grep -m 3 -E '^(description|type|scope):' docs/code/*.md
grep -r -m 2 -E '^(description|status):' --include='adr-*.md' docs/arch/   # where the repository keeps decision records
```

An architecture decision record in `docs/arch/` whose `status` is `accepted` governs code as a code rule
does, and its checklist is checked the same way; one in any other status does not bind code.

Select by what the diff **contains**, not by what the task was about. Walk the hunks and, for each construct
in them — a signature, a Schema, an import, a TSDoc comment, a test, a log line — find the code rules
whose trigger clause names it. Read each match with its existing hyphen-prefix ancestors, broadest first,
as in `/code-rules`. A more specific rule resolves overlap. Keep independent checks even when they
apply to the same line. Revisit selection when following a caller reveals another contract.

**Always read every `principle-*` checklist before judging the change.** Discover them from the catalog.
For each principle with an applicable item, read its rule, examples and Pragmatism Caveat before deciding
pass or fail. A description alone cannot establish compliance. Account for an inapplicable principle by
naming the construct absent from the change.

## 3. The check

Walk every applicable checklist item against the affected code. Use the conventions themselves if a
document lacks a checklist. For each changed contract, try to disprove the claim the rule makes.

1. **Trace the change.** Read the enclosing declaration, its producers and affected consumers, including
   unchanged callers and tests. Follow a changed value to the operation that relies on it. Compare the
   previous contract when judging a regression. Cite the changed line that introduces or exposes the
   violation. Leave unrelated pre-existing defects out of a diff review.
2. **Compare peers.** For a new or changed member of a family, find a peer by responsibility and
   lifetime, even outside the diff. Compare where callers find the same capability, then trace one
   shared outcome through both implementations. Check the other half of a changed pair when present.
   Record the peer and the first meaningful difference or matching behavior. If no comparable peer
   exists, say so. A nearby implementation alone cannot override a written rule.
3. **Try a counterexample.** Start with a valid call or value. Change one argument or field at a time
   without a cast. For a transition, try updating a valid value as well as constructing a fresh one.
   Trace the event through to what a reader observes. For a
   design decision, take one variation evidenced by the change or its peers and identify the exact
   declarations another such change would touch. Apply the rule's checklist to those sites.
4. **Check the opposite case.** Find the type, guard, test or documented exception that might defeat the
   counterexample. Verify that a proposed fix preserves a legitimate neighboring case. Distinguish an
   inference from a compiler or test result. Cite existing evidence or mark a needed check unverified.

Group the principles together for cross-file reasoning. Group other matches by shared base rule or
concern. Work inline for small changes. For more than about four groups or several modules, fan out if
available. A deep review requests fan-out at any size. Give each reviewer the scope, group documents,
applicable decisions and this procedure. Each reviewer handles only the assigned group without
further delegation. The principles reviewer covers the full principle catalog once. The lead combines
the reports, checks cross-group interactions and finishes missing checks inline where possible.

## 4. Report

Lead with violations in severity order. Give the changed path and line, rule name, concrete counterexample
or trace, consequence and smallest correction. Merge duplicate findings and retain all supporting rules.

> `src/feed/read.ts:42` — **ts-generics**. `load<number>()` promises a number with no decoder.
> The empty branch returns undefined, so the caller can call `toFixed` on a missing value. Give the
> empty operation a void result and require a decoder for a payload.

Close with compact coverage. Name the rules and accepted decisions under **Passed**, **Failed**,
**Not applicable** or **Unverified**. Group shared evidence and omit empty categories. Account for
every principle and every selected rule. Give a location or checked example for passes, the reason
for exclusions, and the missing evidence for unverified items. Record accepted exceptions with their
rationale and location. A failure and a separate gap under one rule both belong in the report.

For each changed type contract, record the valid and invalid examples together. Name the argument
or field responsible for rejection and label the evidence as inferred or compiler-verified. A type
test that fails for an unrelated typo proves nothing about that field. If the intended rejection
cannot be established, mark it unverified. If the invalid call is accepted, report the violation.

For example, a group reviewing a new saved-item lookup might return this coverage.

> **Passed** — `ts-effect-branded-identifiers`. The two ID types remain distinct from decode to key
> construction in `saved.ts:18–31`. The owner check at line 42 discards late results.
> **Unverified** — `ts-effect-result-contracts`. The fallback delegates to a missing generated reader.
> Its return type is needed to check the empty case.

Only call the check clean when all applicable items passed and none remain unverified. Report any
missing evidence after inline review. Flag a missing rule separately as a gap in the corpus.

- **Every finding cites the code rule that states the convention.** A finding with no code rule behind it is a
  style opinion — drop it.
- Quote the checklist item when the violation is not self-evident.
- Do not report what the repository's linter or formatter already enforces. A code rule naming a lint rule
  does not mean the lint rule is enabled: check the linter's configuration before assuming it caught something.
- A convention that seems wrong, or contradicts another code rule, is a finding against the code rules, not the code.
