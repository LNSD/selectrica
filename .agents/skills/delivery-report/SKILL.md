---
name: delivery-report
description: Measure what merged pull requests cost to deliver and which defects were found before and after the merge, from Multica runs, GitHub and the Android runner's log. Use when asked about delivery time, agent time, tokens, emulator minutes or repeated checks per merge, or to compare merges before and after a change of prompts or tooling.
compatibility: Requires node on PATH, a signed-in multica CLI and gh, and for emulator figures the host that ran the emulators.
allowed-tools: Bash(just delivery-collect:*) Bash(just delivery-report:*)
---

# Delivery report

Two commands: one collects a snapshot, the other reports on it. Neither changes anything on Multica or GitHub.

```bash
just delivery-collect --since 2026-12-22T21:10:00Z --until 2026-12-23T05:45:00Z --as-of 2026-12-23T18:30:00Z
just delivery-report reports/delivery/snapshot.json --json reports/delivery/report.json
```

- `--since` and `--until` choose merges by merge time. Without `--until` it is `--as-of`, and without that, now.
- `--as-of` hides everything that happened later. Pass it to get the same snapshot again. Multica keeps no history of
  token totals, labels and descriptions, so those are as they are now: the tokens without a price can still grow.
- `--out` names the snapshot. `reports/` is ignored by git.
- `--follow-up-hours 24,168` sets the windows for defects after a merge.

**Collect at least twice a day while a cohort is being measured.** The Android runner keeps about a day of events.
Each collection adds them to an archive in `~/.local/state/selectrica/delivery-report/`, and a period that no
collection caught stays missing for good.

A reply in a form it does not know, or a failed request to GitHub, stops the collection and writes no snapshot. Run it
again once the cause is gone. A run whose messages cannot be read is named on stderr and counted as missing.

## Which Merges Count

A merge counts when an issue is linked to its pull request and Tester ran on that issue. The report names every
merge it leaves out, and why. A run of an issue with several pull requests belongs to the next one to merge.

`rollouts.json` dates each change of prompts or tooling, with its evidence. A merge belongs to a cohort only when its
whole life, from the first run or the opening of the pull request to the merge, fell under it. One that a rollout
interrupted is shown apart. Add the next rollout there before reading a comparison across it. An entry with
`"cohort": false` is a date to know, and divides nothing.

## What Each Figure Means

| Figure | Meaning |
|---|---|
| Elapsed | Clock time to the merge, whoever was working |
| No agent running | Clock time in which no run of the issue was active. It is waiting, never work or testing. It includes the run queue |
| Agent time, summed | Every run in full, wrap-up after the merge included. Two runs at once count twice |
| Agent time, counted once | Clock time in which at least one run was active |
| Tool calls, counted once | Time in tool calls, where parallel calls of one run count once |
| Run queue | From a run's creation to its start. "While no other run was active" is the part that held the issue up |
| Emulator slots | How long the runner held a slot for the issue. Missing, with a lower bound, when the log does not cover the merge or an Android command left no lease |

- **Device requirement** comes from the check tables on the issue. It is a text match, so read the row before
  arguing from one merge.
- **Change scope** comes from the changed files: any screen, design or asset file makes it `screens`. A merge whose
  only production files are `package.json`, the lockfile, `app.json` or `index.ts` is `app setup and dependencies`.
- **Tokens without a price** are reported as an unknown cost, never as zero.
- **Repeats** of a verdict or plan row are judged from revisions. `Justified` is an upper bound, and `Unclear` means that
  revisions alone cannot tell.
- **Avoidable** counts checks, not verdicts, from the table each verdict ends with (`/code-test`, `references/evidence.md`).
  It takes two runs that passed at the same level on the same head and base, the second with the reason `none`. Any other
  reason, a changed result or an incomplete row is never avoidable. It is missing for a merge whose verdicts list no
  checks, and a lower bound for the rest, because a check whose name changed between verdicts is not matched.
- **Bug reports to confirm** are bugs reported after the merge that name it. Read each one before calling it an
  escaped regression.

## Reading a Comparison

- Compare cohorts within one device requirement and one change scope. The mix of work changes from day to day.
- Merges that stood still together share one cause. The report lists them under Outliers.
- Medians whose 95% ranges overlap do not show a difference.
- Fewer defects found is no improvement by itself. Compare what came back after the merge over the same window, and
  only for merges old enough to have had the whole window.

## Sharing It

The report holds pull request numbers, roles, times and counts. Its JSON adds the wording of verification plan
criteria, so read those before sharing it. The snapshot also holds run IDs and revisions, and the archive holds
paths of this host: share neither.
