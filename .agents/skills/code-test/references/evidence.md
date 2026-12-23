# Verification Evidence

A record says which acceptance criterion a check proved, at which revision, and carries the proof with it. It
outlives the worktree: the files are flat and hold no machine path, so they travel as issue attachments.
`scripts/evidence.ts` is the format's definition; this page says how to use it.

A record without problems is only a candidate. The review never compares its revision with yours: whether the
evidence still covers a later revision is a separate decision.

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
    "justification": "TalkBack speaks only on a device",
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
| `just android-self-hosted` | `.expo/android-self-hosted-results.json` |
| `just android-loop` (`--profile` for `L4`) | `.android-target/loop/latest.json`, with `test/android/<flow>.yaml` as the scenario |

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

## Carry forward

When you have decided that a record still covers a later revision, add that decision to it:

```bash
nix develop -c just evidence carry <directory> AC-1 <full revision> Tester "only a test file changed since"
```

It refuses a record that is not reusable. It appends to `carried` and leaves the revision, time, owner and proof of
the original run as they were, so a later reader still compares against the revision that was tested. Attach the
whole directory again.
