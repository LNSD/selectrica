---
name: "adr-018-agent-detail-copy"
description: "Keep an agent's details, instructions included, in the dated copy on the phone, read from the agent list or from the agent itself, beside the copies of its tasks, its runtimes, its week and its owner's name. Load when changing what the agents copy stores, or which fields of an agent entry the app reads."
type: "adr"
status: "proposed"
---

# What the Phone Keeps for the Agent Detail

> [!NOTE]
> Proposed to supersede in part [adr-004](adr-004-multica-client.md): in decision 31 and its consequence on the size
> of the reply, the statements that the client does not read an agent's instructions and skills. The rest of adr-004
> stays as it is.

## Context

Opening an agent from the list shows its description, model, thinking level, access, created date, skills and
instructions, at once and without a signal. The list reply carries all of them but one: since Multica v0.17.3 it leaves
the instructions out, and only the reply for a single agent has them. The detail does need the phone to keep more than it does today: the app now stores only an agent's name
and state in the dated copy that [adr-014](adr-014-phone-storage.md) decision 15 asks for.

Instructions are the consequential part. They can be long, they can describe internal work, and someone may have
pasted a secret into them. The owner decided on 2026-12-22 that the first detail shows them and that the phone keeps
them. Everything else here is proposed. This record decides storage and the contract. The layout and words of the
screen belong to its build.

## Decision

### What is kept

1. **The details, instructions included, join the agents copy of their workspace, in one record.** The list and the
   detail then have one save, so they cannot disagree, and replacing the copy removes the instructions
   of an agent that has left. Instructions that a server from Multica v0.17.3 gives only for a single agent join the same
   record when that agent's page has read them, with the time of that read beside them. A list that does not carry them
   leaves those of every agent it still names as they are, with their time. The date the page shows is then the older of
   the two. The copy stays in app storage, outside backup, and the protected store stays for the
   credential alone (adr-014 decision 1).

   Instructions in a record of their own would shield the list from long text and make the copy quicker to open. But
   an interrupted or failed second save would leave them older than the list, or leave behind those of an agent that
   is gone. Decision 4 protects the list instead.

2. **Only what the detail shows is kept.** Everything else in the entry is dropped before storage, except the ID of the
   agent's runtime and what tells which agents use a skill, which adr-014 decision 15 keeps.

   | Detail | Read from the entry | Kept on the phone |
   |---|---|---|
   | Description | `description` | The text |
   | Avatar | `avatar_url` | The emoji form only. An address may be signed by the server (adr-004 decision 31), so whether it is stored, and the picture with it, is a separate decision. Without either the detail shows the placeholder |
   | Created | `created_at` | The time as sent. The detail no longer shows it |
   | Model | `model` | The value as sent |
   | Thinking | `thinking_level` | The value as sent |
   | Access | `permission_mode`, and `target_type` of each `invocation_targets` item | The mode, and which kinds of target it has: workspace, member or team. **No target ID**, so no other member's user ID |
   | Skills | `id`, `name`, `enabled` and `restricted` of each `skills` item | All four, in the order sent, for disabled skills too. **No description**: the detail takes it from the skills copy (adr-014 decision 15), by ID |
   | Instructions | `instructions`, of the list or of the single agent (decision 8) | The whole text, within decision 4, and when it was read if that was not with the list |
   | Owner | `owner_id` | The user ID, to find the name in the members copy (adr-014 decision 15) or to say "You". Never shown |
   | At once | `max_concurrent_tasks` | The number as sent |

   The detail lists a disabled skill after the others and says that it is turned off, as the page of the skill does.
   A skill that is restricted, or that the skills list lacks, is shown with the reason and opens nothing. It is said to be
   gone only by a list that can tell: one that was read whole, is not older than the agents, and is matched by ID.
   Otherwise the detail shows the name alone.
   The older `visibility` field is not read: it says `private` for an agent shared with named people.

3. **Not given and not set stay different.** A value the server did not give this reader is absent from the copy. A
   value it gave as empty is kept as empty, so an empty `model` or `thinking_level` means that none was chosen.
   - An entry whose `created_at` is `""` is a guest's reduced entry. Of the details, only its avatar can be kept, and
     its blanks are never read as "not set".
   - A new field that is missing or has an unexpected form counts as not given. It never makes the agent
     unreadable. An unfamiliar mode or kind of target is kept as sent and shown as unknown (adr-004 decision 16).
   - A skill that cannot be read is skipped, and the others are kept. A skill with no `enabled` counts as enabled, and
     one with no `restricted` as open to the reader.
   - If `invocation_targets` is missing, or any item in it cannot be read, access is kept as unknown. Skipping the
     item could make an agent look less widely shared than it is.

4. **Instructions never cost the list.** If the list and its instructions cannot be stored and read back, the list is
   stored without any instructions. The copy records that they were left out, so the detail says they are not saved
   on this phone. Text is never cut short. If that save fails too, the earlier copy stays whole with its own date,
   the failure is logged, and the next load tries again. Whether the instructions fit is decided before the earlier
   copy is replaced, by the size in Open Points.

5. **The text goes nowhere else.** Instructions never enter a log, a trace, diagnostics or its copied text. They come
   only from a reply to a request, for the list or for the one agent: a live message may ask for a reload and never supplies them.

### When it is removed

6. **The details leave with the copy they are in**, under the rules adr-014 already has.

   | What happens | Instructions on the phone |
   |---|---|
   | The workspace's agent list loads and is saved | Replaced by those it carries. Where it carries none, those the phone holds stay (decision 1). An agent no longer listed is gone, and a guest's reduced entry replaces the full one |
   | A complete workspace list no longer has the workspace | Removed (adr-014 decision 10) |
   | Sign-out, or another account signs in | Removed (decisions 11 and 13) |
   | The server is forgotten or replaced | Removed (decision 9) |
   | The sign-in is refused, a request is refused access, or there is no connection | **Kept and readable**, with the date (decision 12) |

   **One rule is added.** A copy set aside as unreadable (adr-014 decision 17) can hold instructions too, and today
   it stays when a new list is saved. That save now removes it. The other removals above already do.

   A list that arrives after its sign-in or account has gone is not saved (adr-014 decision 14).

7. **Losing access to an agent does not reach a phone that is offline.** Its details stay readable, with their date
   and no time limit, until that workspace's list next loads and is saved. The same holds on a connected phone for a
   workspace that is not open, because only the open workspace's list is loaded. The owner has yet to confirm this
   (Open Points).

### The contract

8. **An agent's own facts come from its entry of `GET /api/agents`, and its instructions from `GET /api/agents/{id}` where
   that entry has none.** Since Multica v0.17.3 no entry has them. The app then asks for the one agent when its page opens,
   and again while it is open when that agent changes. It never asks for every agent ahead of time: the server took the
   text out of the list to keep that reply small, and a request for each agent would undo it. Where the list carries
   them, up to v0.17.2, nothing more is asked. The app tells the two apart by the field alone, never by the server's version.
   Until an agent's page has read them, it says that they are not on this phone yet, and when they will be. What it is working on comes from the tasks copy, and
   its computer and tool from the runtimes copy, its week from the week copy and its owner's name from the members copy,
   all of [adr-014](adr-014-phone-storage.md) decision 15. The lists keep them current. **Its recent runs are
   read when its page opens too** (adr-004 decision 35), and they are not kept. Each part shows without the others: a failed
   read of the tasks, the week or the runs never blanks the rest, and the page waits for none of them. These fields join the table of adr-004
   decision 31, where `description`, `avatar_url` and `created_at` already are. The request for one agent is the only one
   added, with no query, header or capability token of its own.

   | Field | Type | Present by, unconfirmed (adr-004 decision 29) |
   |---|---|---|
   | `instructions` | string | Multica v0.1.9 |
   | `owner_id` | string or null | Multica v0.1.8 |
   | `max_concurrent_tasks` | number | Multica v0.1.8 |
   | `skills[].id` | string | Multica v0.1.8 |
   | `skills[].name` | string | Multica v0.1.8 |
   | `skills[].enabled` | boolean | Multica v0.4.0 |
   | `skills[].restricted` | boolean | Multica v0.17.0 |
   | `model` | string | Multica v0.2.8 |
   | `thinking_level` | string | Multica v0.3.4 |
   | `permission_mode` | string, open: `private`, `public_to` | Multica v0.3.36 |
   | `invocation_targets[].target_type` | string, open: `workspace`, `member`, `team` | Multica v0.3.36 |

   All but one are at or before the lower bound of [adr-006](adr-006-multica-compatibility.md), v0.15.0. The two
   differences between the bounds are `instructions`, which the list leaves out since v0.17.3, and `skills[].restricted`,
   new in v0.17.0. A restricted skill still carries its name, so
   the app keeps the mark with it and no screen tells it apart yet.

9. **A plain member gets every field in full, for any agent in their list**, instructions of agents they do not own
   included. Access decides which agents are listed, not which fields they carry: another member's private agent is
   absent. An owner or admin sees every agent. A guest gets the name and avatar, with the other details blank.

### Copies from other versions

10. **The stored format stays at version 1, and each new field is optional.** A copy saved by an earlier build opens
    offline with its rows, date and states. Its details are absent, so an agent opens with its name and status until
    the next load. An earlier build, after a rollback, reads a new copy and ignores the added fields. Its next load
    saves a copy without them. This holds only while the version stays at 1 and the existing fields keep their names
    and types.

    The skills changed their form within version 1, from names to entries. The names an earlier build saved still open,
    each as an enabled skill with no ID. The other way, a build that knows only names cannot read a copy with entries:
    it sets the copy aside and has no agents until its next load. Only going back to an older build meets this.

## Evidence

- **Reported, upstream bounds** (decisions 8 and 9): read in `multica-ai/multica` at `2e230d5` (v0.15.0) and `1d0a818`
  (v0.17.0), not run. Under `server/internal/handler/`: the reply type and what the list hides (`agent.go`), who sees
  an agent (`agent_access.go`), the guest's entry (`guest.go`), restricted skills (`skill_access.go`) and the legacy
  field (`agent_permission.go`). First releases are the first tag whose reply type has the field.
- **Observed, both bounds** (decision 8): v0.15.0 lists an agent with its instructions, and v0.19.2 lists it without the
  field. Both give them in the reply for that agent, to its owner and to a plain member, and refuse a guest (OUT-135 to
  OUT-138).
- **Why long instructions threaten the list** (decision 4): no length limit on them was found upstream. On Android,
  AsyncStorage 2.2.0 caps the whole store at 6 MB by default (`android/config.gradle`) and reads a value through a
  database cursor, whose window Android sets to 2048 KB (`config_cursorWindowSize` in
  `aosp-mirror/platform_frameworks_base` at `1cdfff5`). A copy above about 2 MB could therefore be saved and then fail
  to open, and the workspace would open offline with no agents. Inferred from source, not seen on a device.
- **Observed** (decision 10): with `effect` 4.2.1, a copy without the new fields decodes under a schema that has them
  as optional, and a copy with them decodes under today's schema with the additions dropped.

## Consequences

- An agent opens instantly, and all but its recent runs reads on a train, with one exception: on a server from Multica
  v0.17.3, its instructions do so only once its page has been opened online.
- On such a server the page's date can be older than its list: that of the last time its instructions were read.
- **Anyone who can open an unlocked phone's app can read the instructions**, even after the sign-in is refused, until
  someone signs out on that phone. Nothing done on the server clears an offline phone. The alternative was to leave
  instructions out, and the detail would then lose its most informative part.
- The detail can say that an agent is shared with some members, not with whom. Showing names would need another
  request, and a new decision to keep the IDs.
- In a workspace with very long instructions, no agent has them offline, and the detail says why.
- Every load rewrites all the instructions of the workspace, and every start reads them. Once live events reload the
  list, a burst of them can cause about one such write a second.
- A change to what the detail shows changes the table in decision 2 first.

## Checks

- Open an agent offline after a restart: every detail is there, with the date of the list.
- Sign out, lose the workspace, forget the server, and sign out while a list is loading: after each, no
  instruction text, issue title, count of runs or member's name is left in app storage, set-aside copies included.
- On a server whose list has no instructions, open an agent online, load the list again and restart offline: its
  instructions are there, dated by when they were read. An agent never opened says that its own are not there yet.
- Remove an agent while the phone is offline: its details still open. Reconnect and load the list: they are gone.
- Turn a member into a guest and load the list: only the name and an emoji avatar remain of the details, and
  nothing reads as "not set".
- Open a copy saved by the build before this one, offline: the rows show, and an agent opens with name and status.
  Then open a new copy with that earlier build: the rows show.
- Load a workspace whose instructions are too long to keep, restart offline on Android: every agent is listed, and
  its detail says the instructions are not saved on this phone.
- With an earlier copy already saved, load a list that is too long to keep and make the save without instructions
  fail too: the earlier copy still opens, with its own date.
- Load a list over a set-aside copy: the set-aside copy is gone.
- Load an entry with one unreadable skill and one unreadable target: the other skills show, and access is unknown.
- Search the logs, traces and copied diagnostics of these runs for the instruction text: none is found.
- Open an agent, then another before the first one's runs arrive: the second shows its own runs only.
- Read runs with a trigger text and an error: neither is in app storage or in a log.
- Inspect the stored copy: it holds no target ID, avatar address or skill description.

## Open Points

For the owner to confirm:

- **No time limit after access is lost** (decision 7). The other choice is an age limit after which an offline phone
  drops the instructions. That would be a new rule beside adr-014 decision 15, and would also take them from someone
  who still has access and is only offline for long.

For evidence to settle:

- **The size at which instructions are left out** (decision 4). The build sets it on an Android device. It must stay
  below what one read returns, about 2 MB, and leave room in the 6 MB store for the copies of other workspaces and
  for every other save, a new sign-in's record included.
- **What members and guests receive, seen on a running server.** Decision 9 rests on source. The exchanges adr-004
  decision 30 already owes for an owner, a guest and a member (OUT-035, OUT-037 and OUT-038) settle it once they hold
  these fields, at both bounds.

## References

- [prd-007](prd-007-first-release-agents.md) - Source: reading agents offline from a dated copy
- [adr-014](adr-014-phone-storage.md) - Extends: what the agents copy holds, and one added removal rule, for set-aside copies
- [adr-004](adr-004-multica-client.md) - Supersedes in part: decision 31, on the entry fields the client reads
- [adr-006](adr-006-multica-compatibility.md) - Source: the supported range and the use of upstream source
