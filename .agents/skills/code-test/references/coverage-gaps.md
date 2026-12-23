# Proving a coverage gap

A surviving mutant is a question, not a finding. It can be equivalent code, a missing assertion or a run that never
judged the fault. This procedure answers it for production code under `src/`, on the host. Mutation results stay
report-only: only a fault a user would notice, shown to pass the existing tests, is a gap that needs a repair.

## 1. Write down the claim

Choose a survivor whose fault a user would notice, and record before running anything:

| Field | Example |
|---|---|
| Revision | `99663f2` |
| Expected behaviour | With the number pad open, the sign-in page scrolls to the line about a refused code |
| Production path | `src/app/form-page.tsx`, `keepInView`, used by the sign-in pages |
| Minimal fault | Delete the `reveal()` call in `keepInView` (reported as `form-page.tsx:30 CallExpression ;`) |
| Host test | `just test-mobile test/mobile/sign-in.test.tsx`, then all of `just test-mobile` |

If no user-visible result can be named, stop: it is not a gap. Use the smallest fault that breaks that one behaviour.

## 2. Work in a disposable worktree

Never put the fault in your checkout, where an interrupted run would leave it. From the repository root:

```bash
run="$PWD/.android-target/run"; mkdir -p "$run"
git worktree add --detach "$run/gap" <revision>
cd "$run/gap" && nix develop -c just install
```

The directory is ignored by Git. Run every step below inside it, and keep one log per run:
`nix develop -c just test-mobile <file> > "$run/gap-<step>.log" 2>&1; echo $?`. Use `just test` for a `logic` test.

## 3. Four runs

1. **Clean pass.** Run the host test on the untouched revision. If it fails, stop: nothing after it means anything.
2. **Fault missed.** Edit the fault in, save it with `git diff > "$run/gap-fault.patch"`, and run the same command.
   If it passes, run the whole affected project too, because another file may already catch the fault.
3. **Fault caught.** Take the fault out with `git apply -R "$run/gap-fault.patch"`. Bring in the repaired test:
   `git checkout --detach <repair>` when it is committed, or copy the changed test files. Put the fault back with
   `git apply "$run/gap-fault.patch"` and run the repaired test. It must fail **on the assertion about the claim**. An
   import error, a timeout or another assertion does not count.
4. **Restored pass.** Take the fault out again. `git diff --exit-code -- src ':!*.test.ts'` must print nothing. Run the
   repaired test once more: it passes.

Then remove the worktree. Without `--force`, Git refuses while a tracked file is changed or a new file is left, so
success also shows that the fault is gone. If it refuses, read `git -C "$run/gap" status` first; copied test files are
expected there, a change under `src/` is not.

```bash
cd "$run/../.." && git worktree remove "$run/gap"
git status --short    # only the changes you mean to commit
```

## 4. Classify each run

Read the summary line and the first failure, not only the exit status: several of these exit 1.

| Outcome | What the run shows | Record as |
|---|---|---|
| Caught | The assertion about the claim failed | Covered |
| Missed | Tests that execute the faulted line ran and passed, and a user would notice the fault | Gap: repair the test |
| Equivalent | Tests passed, and no input can tell the fault from the original | Equivalent, with the reason; no test |
| Timeout | `Test timed out`, or Stryker's `Timeout`; no assertion judged the fault | Inconclusive |
| No test ran | `no test ran`, `No test files found`, only skipped tests, or Stryker's `NoCoverage` | Inconclusive |
| Broken harness | An import, setup or install error | Inconclusive |

None of these is a functional failure: the product at that revision is unchanged, and the fault is yours. Only a clean
run that fails its assertion says something about the app. An inconclusive run is neither a gap nor a pass.

- **Equivalent** needs an argument about the code, since passing tests look the same as a gap. Name the guard or the
  caller that makes the difference unreachable. If you cannot, treat it as unresolved, not as equivalent.
- **Timeout**: check that the clean run finishes well inside the limit, then make one narrower probe in the worktree
  that asserts before the wait. Classify by that assertion, or leave the timeout inconclusive and say so.
- **No test ran**: correct the file or the `-t` name and repeat. For `NoCoverage`, no test reaches the line: write down
  a claim as in step 1 before calling it a gap.

## 5. After a test-only repair

A repair that changes no production code needs a small recheck. Confirm it first; this must print nothing:

```bash
git diff --stat <tested revision> <repair> -- . ':!test' ':!*.test.ts'
```

- Run again: the changed tests, every test that imports a changed helper under `test/`, and the fault (runs 3 and 4).
- Keep: the functional and device evidence that `just evidence compare` keeps, as
  [references/evidence.md](references/evidence.md#compare-with-a-later-revision) describes. Cite the revision it was taken at. Do not repeat a device journey because a test was added.
- Still required: format, type-check, lint and every other check `AGENTS.md` asks for before a push.

If the command prints a file, the repair is not test-only: `just evidence compare` says which evidence the change can
affect.

## 6. The platform-only exception

Use a device only when no host test can observe the behaviour. State what the host replaces, then what is left.

Example: whether the real number pad covers the error line. The test renderer lays nothing out, so
`test/mobile/number-pad.test.tsx` supplies the height of the pad and the position of the line. It proves that the page
scrolls by the right amount *for those numbers*. It cannot prove the numbers Android reports, so it still passes if the
real pad is taller than the app is told.

Limit the device run to that remainder:

- One scenario: open the code page, paste `hello`, and check that "That isn't a 6-digit code." ends above the pad. The
  refused code, the second sign-in page and the scroll arithmetic stay on the host.
- One file with one step in `test/device/`, run alone with `just android-self-hosted test/device/<file>`, as
  `/android-test` describes. Its `tap` helper closes the keyboard first, so take the reading while the pad is open.
- One device and one orientation, unless the claim is about another.
- No fault on the device by default. Inject one only if it is in native behaviour and the check itself is in doubt; it
  needs a build of its own in the disposable worktree.

Read the result as `/android-test` describes for this suite. A `device failure`, or a run that never started, is
inconclusive, as in step 4.

## Worked example

The sign-in pages at `99663f2`, repaired by the test-only commit `130a048`:

| Run | Revision | Command | Result |
|---|---|---|---|
| Clean pass | `99663f2` | `just test-mobile test/mobile/sign-in.test.tsx` | 66 passed |
| Fault missed | `99663f2` + fault | the same, then `just test-mobile` | 66 passed, then 252 passed |
| Fault caught | `130a048` + fault | `just test-mobile test/mobile/number-pad.test.tsx` | 4 failed, 6 passed: `expected [] to deeply equal [ 48 ]` |
| Restored pass | `130a048` | `just test-mobile`, since seven files import the changed `signed-in.ts` | 262 passed |

The outcomes that are not gaps, each seen on production code:

- **Equivalent**, `99663f2`: `code-entry.ts:12 Regex /^[0-9]/` drops the `$` from `isDigit`. All 25 tests of
  `src/design/code-entry.test.ts` pass. Its only caller has already returned for an empty text and for more than one
  character, so the end anchor can never matter.
- **Timeout**, `130a048`: without `Effect.timeout(parameters.waitLimit)` in `src/client/call.ts`, "ends a read whose
  reply body never finishes" ends with `Test timed out in 5000ms`; clean, it takes milliseconds. The test waits for the
  read before it asserts. A probe asserting that the read had ended failed with `expected undefined to be defined`, so
  the fault is caught.
- **No test ran**, `130a048`: `just test-mobile test/mobile/number-pad.test.tsx -t 'scrolls to the refused line'` exits
  1 with `10 skipped` and `test-mobile: no test ran`. The name was wrong; it says nothing about the app.
