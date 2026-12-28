# Weekly QA assessment of test coverage on main

Only Coverage Reviewer uses this procedure, once during the scheduled Multica assessment.
Keep the results in the weekly report. They never gate a delivery or require a mutation recheck.

## Select one scope

Use the assessment's pinned main commit in a clean checkout. Use the audit base, normally the
previous weekly main revision, and record both full commit IDs. Check that the base is an ancestor.
If there is no reliable base, use the pinned commit for both arguments and select a small set of
production files with `--also` from the audit scope. Explain the selection.

After the ordinary checks pass, run once. Replace the placeholders with full commit IDs.

```bash
nix develop -c just test-mutation-changed <base> <pinned-main>
```

This selects changed production TypeScript files under `src/` at their current paths. Deleted
files, tests and test helpers are excluded. For changes to tests or shared helpers, append
`--also src/path/to/file.ts` for each relevant production file to the same command. If the
weekly range is too large, use the pinned commit twice with a risk-based selection as above.
Record what was omitted. Do not follow with a full run, per-PR runs or manual fault injection.

## Check the report

Under `.expo/mutation/changed/<merge-base>..<head>/` (12 characters per revision), check
`run.json` against the pinned revision and scope. Record selected and excluded paths, duration,
and the executed and reused counts. Use `report.json` for individual mutants and covering tests.
The HTML report is for browsing.

- Exit 0 with `tested` means the run produced results. Inspect each status.
- Exit 1 (`failed`), exit 2 (invalid invocation), an interrupted run or a mismatched report
  leaves the assessment inconclusive. Record the reason.
- Exit 3 (`no applicable targets` or `no testable mutants`) provides no coverage evidence.

## Decide what the tests detect

Summarize counts by file and status. Prioritize user-visible outcomes and caller contracts at
risk, especially error recovery, lost input and stale data. A score alone cannot establish
coverage quality. Compare counts across weeks only for comparable scopes and test environments.

| Status | Interpretation |
|---|---|
| Killed | The suite detected this change. Check which test failed and why before crediting a specific assertion. |
| Survived | Inspect the changed expression, its callers and the tests that ran. A weak assertion may let a wrong result pass. |
| NoCoverage | Look for a missing scenario. No test reached the change during this run. |
| Timeout, ignored, tool or setup error | Record separately as unresolved. No assertion established the result. |

For each likely gap, trace a reachable input through the pinned code. Name the expected
observable result and how the reported change would alter it. Check existing logic, screen
and relevant device tests for that exact result. Run the focused ordinary test on unchanged
code to verify the scenario and assertions when available. A passing test that never checks
the result can still miss it. A skipped or empty run proves nothing.

For example, a test may check that a retry finishes yet never check that saved input remains.
If a survivor removes restoration, trace whether another path restores the input. If it does
for every reachable case, explain why the change is equivalent. If the input can disappear and
no test checks it, report the missing assertion. Leave uncertain cases unresolved.

Report a confirmed gap only with the revision, source location, reachable scenario, expected
and altered outcomes, and the tests or assertions that miss the difference. Suggest the smallest
ordinary regression test that would observe it. Distinguish missing host coverage from behavior
already checked on Android. A gap alone does not establish a product bug.
