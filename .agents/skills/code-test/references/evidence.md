# Verification Evidence

A record says which acceptance criterion a check proved, at which revision, and carries the proof with it. It
outlives the worktree: the files are flat and hold no machine path, so they travel as issue attachments.
`scripts/evidence.ts` is the format's definition; this page says how to use it.

A record without problems is only a candidate. The review never compares its revision with yours: whether the
evidence still covers a later revision is what [Compare](#compare-with-a-later-revision) decides.

## Export

Commit first: a run on a changed tree is recorded as `dirty` and can never be reused. Run the check through its
recipe, then describe what it proves in an entries file under `.android-target/run/`:

```json
[
  {
    "criterion": "AC-1",
    "owner": "Builder",
    "level": "L1",
    "dependencies": ["src/client/call.ts", "src/client/workspaces.ts"],
    "scenario": { "path": "src/client/workspaces.test.ts" },
    "summary": ".expo/test-results.json"
  },
  {
    "criterion": "AC-2",
    "owner": "Tester",
    "level": "L3",
    "justification": "only a device shows the native keyboard over the form",
    "dependencies": ["src/app/sign-in", "src/design"],
    "scenario": { "path": "test/device/self-hosted.test.ts", "test": "the app against a self-hosted server sign-in: signs in with a pasted token" },
    "summary": ".expo/android-self-hosted-results.json",
    "files": [".android-target/run/self-hosted/<run>/<step>.png"]
  },
  {
    "criterion": "AC-3",
    "owner": "Tester",
    "level": "L3",
    "justification": "only a device shows whether the Android number pad opens for the sign-in code",
    "dependencies": ["src/app/sign-in"],
    "scenario": { "path": "test/device/self-hosted.test.ts" },
    "result": "unrun",
    "reason": "no emulator slot was free"
  }
]
```

```bash
nix develop -c just evidence export .android-target/run/entries.json .android-target/run/evidence
```

| Field | Meaning |
|---|---|
| `criterion` | The ID of the acceptance check in the issue |
| `owner` | The role that owns the check: `Builder`, `Tester`, `Verifier` or `Coverage Reviewer`. Never a person |
| `level` | `L0` to `L4`. `L3` and `L4` need a `justification`: what no lower level can show |
| `dependencies` | The files and directories that can change the result: production code, shared modules, fixtures, configuration |
| `scenario` | The test or journey file and, for one test, its full name. Without `test`, every test in the file must pass |
| `environment` | Optional facts the runner does not record, such as the server version. They only describe: no rule reads them |
| `summary` | The runner's own result. See the next table |
| `files` | Optional extra proof, such as a screenshot |
| `result`, `reason` | Only without a `summary`: `blocked` or `unrun`, and why |

| Run | `summary` |
|---|---|
| `just test` | `.expo/test-results.json` |
| `just test-mobile` | `.expo/test-mobile-results.json` |
| `just test-device` | `.expo/android-self-hosted-results.json` |
| `just android-loop` (`--profile` for `L4`) | `.android-target/loop/latest.json`, with `test/android/<flow>.yaml` as the scenario. For `catalogue`, list its other flows as dependencies |

The result, revision, time, duration, build and `target` (`host`, `emulator` or `device`) come from the summary,
never from the entry. Each recipe replaces
its results on the next run, so export before running it again. The command writes `evidence.json`, one
`-proof.json` per run with only the names, results and durations of its checks, and a copy of each file. It adds
the scenario's version, which is its Git blob at the revision.

It refuses to write when it finds an absolute path, a token or credential, an email address, a private network
address, or this machine's or user's name. Of an image it checks only the file name, not the content or metadata:
look at each screenshot before you attach it. Then attach every file in the directory to the issue comment, one
`--attachment` each.

## Results

| Result | Meaning |
|---|---|
| `passed` | Every selected check ran and passed |
| `failed` | The app gave the wrong answer |
| `blocked` | The run stopped before the app answered: setup, build, target or device failed, a selected test was skipped, or the run broke outside its tests, as in a hook |
| `unrun` | Nobody ran it. The verification plan calls this `outstanding` |

## Review

Download the attachments of one export into an empty directory, fetch the revisions they name, and run this in your
own checkout:

```bash
nix develop -c just evidence review <directory>
```

It prints each record as `reusable` or `NOT REUSABLE` with every reason, and exits 0 only when all are reusable, 1
when one is not, and 2 when it refuses the whole export. It refuses an unknown format version and private data.
A record is not reusable when:

- its result is not `passed`, or its tree was `dirty`;
- a field is missing, unknown or malformed;
- it is `L3` or `L4` and did not run on a device, or is lower and did;
- a proof file is absent, or is not the file that was recorded, or disagrees with the record;
- the revision, the scenario version or a dependency is not in your checkout.

When another test or file failed in the same run, an error outside the tests can go unnoticed: run the scenario's file
alone for a clean record.

The digests catch a lost, swapped or edited file. They do not prove who ran the check: the issue comment does.

## Compare with a later revision

Before repeating checks on a new head, ask which of them the change can affect:

```bash
nix develop -c just evidence compare <directory> [<candidate>] [--recheck <criterion>=<reason>]...
```

The candidate is `HEAD` unless you name another commit, and the worktree must be clean. For each record it compares the
files of the revision the check ran at with the candidate's, so what a rebase brought in counts too. It prints `keep` or
`recheck` with every reason, the changed files behind it and the command that repeats the check, and writes the same to
`comparison-<candidate>.json` in the directory. It exits 0 when every record is kept, 1 when one needs a recheck and 2
when it refuses the input. It changes no record.

A record is kept only when none of these holds:

| Reason | When |
|---|---|
| `not-reusable` | The review finds a problem: the result is not `passed`, a field or a revision is missing, the tree was dirty |
| `unknown-candidate` | The candidate is not in this checkout |
| `scenario-changed` | The scenario file differs or is gone |
| `dependency-changed` | A declared dependency, or a file under one, differs |
| `import-changed` | The scenario, a dependency or a setup file reaches a changed file through imports or other quoted paths, at either revision |
| `uncertain-dependency` | A changed file is not TypeScript and no code names it; an import cannot be followed, such as one under an unknown alias; or, on a device, a changed file of the app is not reached from the declared dependencies |
| `shared-input-changed` | The packages, the configuration, the toolchain, the `justfile`, a setup file or the runner changed |
| `reviewer-request` | You gave `--recheck` |

- **Use `--recheck` for what Git cannot show**: the acceptance wording changed since the check, a review raised a credible
  concern about the criterion, or the issue asks for the check on every revision. A record holds the criterion's ID, not
  its wording, so nothing else notices.
- **Any change to the app's code rechecks every device record.** A device scenario imports no screen, so nothing shows
  that its record declares all the ones it goes through. Its dependencies only make the reason more precise. A change to
  tests or documents alone keeps it.
- **Recheck changed host tests and tests importing a changed helper.** Compare lists the affected
  logic and mobile commands separately. A test-only repair needs no mutation evidence.
- **`keep` covers the named criterion only.** Cite it at its original revision. Complete missing tier checks,
  independent review and QA on the candidate. A recheck runs at the
  record's own level: an `L3` record is rechecked on a device, by its scenario alone when it has an ID.

A recheck gets a new record beside the old one. When the owner of a kept record agrees, carry it forward.

## In a verdict

A gate's verdict ends with the checks behind it, so that a check run again can be told from evidence carried forward.
The rows are about the head and base that the verdict names:

```markdown
| Check | Level | Execution | Result | Reason |
|---|---|---|---|---|
| Retry keeps the draft | L2 | ran | passed | first |
| Sign-in on a device | L3 | ran | passed | required: every device return |
| Session survives a restart | L1 | carried | passed | 3e8cc5a746de0cbe2c2d9b5e55fa0730db4f09ab: only a document changed since |
```

- **Check** is the criterion exactly as the verification plan words it. List each once.
- **Execution** is `ran` when you executed it for this verdict on this head and base, and `carried` when you rely on an
  earlier pass. A CI job you only read is neither: leave it out.
- **Result** is `passed`, `failed` or `blocked`. Leave out a check that nobody ran.
- **Reason** of a check that `ran` starts with one word, and may go on after a colon:

| Word | When |
|---|---|
| `first` | No earlier verdict on this pull request lists a run of it. Builder's own runs do not count |
| `required` | The issue, a tier or a gate asks for it on this revision, as with a due device run |
| `changed` | The code, the scenario, the build or the environment changed since the last run, or that run did not pass |
| `challenge` | You doubted the earlier result. Say why |
| `none` | An earlier verdict lists a pass on this head and base that still held, and nothing asked for another run |

- **Reason** of a check that is `carried` names the full revision it was tested at, and why it still holds.
- A verdict that ran and carried nothing ends with the line `Checks: none`.

`/delivery-report` reads this table. It counts a row it cannot read as unclear.

## Carry forward

When you have decided that a record still covers a later revision, add that decision to it:

```bash
nix develop -c just evidence carry <directory> AC-1 <full revision> Tester "only a test file changed since"
```

It refuses a record that is not reusable. It appends to `carried` and leaves the revision, time, owner and proof of
the original run as they were, so a later reader still compares against the revision that was tested. Attach the
whole directory again.
