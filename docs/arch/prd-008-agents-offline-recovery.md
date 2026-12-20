---
name: "prd-008-agents-offline-recovery"
description: "The agents screen of the first release: a member sees which agents of the chosen workspace are working, idle, failed or offline, knows how old what they read is, and keeps it readable and their place in it when the connection fails, on return to the app and after a workspace switch."
type: "prd"
status: "draft"
---

# Agents Screen and Offline Recovery

## Problem

The first release of selectrica answers one question for a member away from their desk: is my agent working?
The release document fixes that the answer comes from a dated copy kept on the phone, brought up to date by hand,
on return to the app and when the app starts, and it leaves the agents screen to say how. Without this document,
the screen's builder would decide alone which agents are listed, how a server status becomes one of the words
the member reads, what the screen says when the list is empty, how the age of the copy is written, and what
happens to the member's place when a refresh fails.

Each of those is where a phone user is misled or stranded. A member on a train who refreshes and loses the
connection should keep what they could read, with its age plain, and recover with one tap. A member who sees an
empty list should not be told the workspace has no agents when the server only returned the agents visible to
them; the wording for it waits on the owner's answer to Q16. An agent whose machine has stopped should not read as idle. These answers are fixed once, before the
screen is designed.

## Goals

- A member sees, for each agent of the chosen workspace they can see, its name and one status word, in under a
  glance.
- A member always knows how old the agents on screen are, in words they read without arithmetic.
- A failed refresh, a return to the app or a workspace switch never costs the member what they could already
  read, nor their place in the list.
- No screen ever shows one workspace's agents under another workspace's name.
- The screen is usable with the phone's screen reader and at the largest text size.

## Non-Goals

- **Live updates.** Status changes on screen only on a refresh by hand, on return to the app and when the app
  starts, as the release document's FR-002 and FR-003 fix; live updates arrive with the first feature that needs
  them.
- **Agent activity, task details and chat, including opening an agent's issue from its row.** This release
  answers "is my agent working?" only; what an agent is doing is a larger feature with screens of its own.
- **Acting on an agent.** Nothing on this screen changes data on the server, so no action needs to queue or be
  refused offline.
- **Showing an agent's description, owner or kind.** Each adds a line to every row and answers a question other
  than "is my agent working?"; a detail screen is the place for them, and it comes with agent activity.
- **Showing a failed task as a failed agent.** At the server version read, a failed task leaves its agent idle,
  and the server itself never sets an agent in error, so the screen can only show what the server reports.
- **Showing an unstable machine as a state of its own.** The server already reports such a machine as offline,
  and a member who can see the machine never receives the word; with refresh only, a state that lasts five
  minutes is usually out of date when read.
- **Choosing and switching workspace, the dated workspace list and losing access to a workspace.** They are the
  workspace selection document's; this document states only what the agents screen shows across a switch.
- **What is kept when the server changes.** It is the server replacement document's.
- **The way from a failure on this screen to connection help and back.** It is the connection help document's;
  this document states only the failure and its next step on the screen.

## User Stories

### US-1: See which of my agents are working (P1)

As a member of a Multica workspace, I want to see each agent I can see with one status word, so that I know
at a glance which agents are working and which need me.

**Independent test:** With a connection, open the agents screen of a workspace whose agents include one working,
one idle, one whose machine is stopped, one with no machine and one the server reports as blocked.

```gherkin
Scenario: Agents in different states
  Given a workspace where Ada is working, Bo is idle, Cy's machine is offline and Di has no machine
  When the member opens the agents screen
  Then Ada shows as working, Bo as idle, Cy as offline and Di as offline
  And each status is a word, not a colour or an icon alone
```

```gherkin
Scenario: An agent the server reports as blocked
  Given an agent the server reports as blocked, whose machine is online
  When the agents screen loads
  Then the agent shows as blocked, not as working, idle, failed or offline
```

```gherkin
Scenario: A blocked agent whose machine is offline
  Given an agent the server reports as blocked, whose machine is offline
  When the agents screen loads
  Then the agent shows as blocked
```

```gherkin
Scenario: An agent with no status
  Given an agent whose reply carries no status and no machine, as every agent a guest receives does
  When the agents screen loads
  Then the agent shows with a neutral label, not as offline
  And the other agents show as usual
```

```gherkin
Scenario: An agent created while its machine was offline
  Given an agent the server still reports offline because it was created while its machine was offline
  And its machine is now online and the agent has run no task
  When the agents screen loads
  Then the agent shows as idle
```

```gherkin
Scenario: The member sees only some agents
  Given a workspace with five agents, two of them visible to the member
  When the agents screen loads
  Then the screen lists the two agents
  And nothing on the screen says these are all the workspace's agents
```

```gherkin
Scenario: No agents visible to the member
  Given a workspace where no agent is visible to the member
  When the agents screen loads
  Then the screen says there are no agents available to the member
  And it does not say that anything failed
```

### US-2: Know how old what I read is (P1)

As a member with an unreliable connection, I want the age of the agents on screen written in plain words, with
the clock time they were loaded, so that I never mistake an old status for a current one.

**Independent test:** Load the agents, then read the time shown after 30 seconds, after 2 hours, and after the
phone's clock has passed 24 hours since the load.

```gherkin
Scenario: A recent load
  Given the agents were loaded at 09:10
  When the member looks at the agents screen at 11:15 the same day
  Then it says the agents were updated 2 hours ago, at 09:10
```

```gherkin
Scenario: A load older than a day
  Given the agents were loaded at 09:41 on 18 December, more than 24 hours ago
  When the member looks at the agents screen
  Then it says the agents were updated on 18 December at 09:41
```

```gherkin
Scenario: The screen stays open
  Given the agents screen shows agents updated less than a minute ago, at 09:10
  When the member leaves the screen open for 3 minutes without refreshing
  Then it says the agents were updated 3 minutes ago, at 09:10
```

### US-3: Recover from a failed refresh without losing my place (P1)

As a member on a train, I want a refresh that fails to leave the screen as it was, with its age and one way to
try again, so that a dropped connection costs me only the update.

**Independent test:** Load a workspace with 30 agents, scroll to the middle of the list, leave the app for
longer than the time away, cut the network and return, then restore the network and try again from the failure;
also refresh from the top of the list with the network cut.

```gherkin
Scenario: A load on return fails
  Given a member scrolled to the agent Mo in a list loaded at 09:41
  When the member returns to the app after longer than the time away and the server cannot be reached
  Then the agents loaded at 09:41 stay readable with their time
  And the screen says beside them that the server cannot be reached and that the agents shown are kept
  And it offers to try again without the member scrolling
  And Mo is still where the member left it
```

```gherkin
Scenario: A refresh by hand fails
  Given a member at the top of a list loaded at 09:41
  When the member refreshes and the server cannot be reached
  Then the agents loaded at 09:41 stay readable with their time, from the top of the list
  And the screen says beside them that the server cannot be reached and offers to try again
```

```gherkin
Scenario: The server takes too long
  Given a member reading agents loaded at 09:41
  When the member refreshes and the server does not answer within the wait limit
  Then the screen says the server took too long and offers to try again
  And it does not ask the member to sign in
```

```gherkin
Scenario: Trying again succeeds
  Given a member whose last load failed, scrolled to the agent Mo
  When the connection returns and the member tries again from the failure
  Then the screen shows the agents from the new reply with the time of this load
  And the failure message is gone
  And Mo is still where the member left it
```

```gherkin
Scenario: The machine states cannot be loaded
  Given a member refreshing the agents screen
  And Bo, whose machine stopped 3 hours ago, was last loaded as offline
  When the agents load with Bo idle and the states of their machines do not
  Then Bo shows with the neutral label, not as idle
  And the time shown is the time of this load
  And the screen says beside the agents that the machine states could not be loaded and offers to try again
```

### US-4: Come back to the app (P1)

As a member who checks the app between other things, I want it to bring the agents up to date when I return
after a while, and not otherwise, so that what I see is current without my asking and without needless reloads.

**Independent test:** With the time away set to T, leave the app on the agents screen, change an agent's status
on the server, and return after half of T, then after twice T; then stay on another screen of the app for twice
T and go back to the agents screen.

```gherkin
Scenario: A return after the time away
  Given a member who left the app on the agents screen
  And an agent has changed from idle to working on the server
  When the member returns after longer than the time away
  Then the screen loads again without being asked
  And the agents shown stay on screen until the new reply replaces them
  And the agent then shows as working
```

```gherkin
Scenario: A quick return
  Given a member who left the app on the agents screen
  When the member returns before the time away has passed since the last load
  Then the screen does not load again by itself
  And the time shown still counts from the last load
```

```gherkin
Scenario: Back from another screen of the app
  Given a member who loaded the agents and then stayed in settings for longer than the time away
  When the member goes back to the agents screen
  Then the screen loads again without being asked
  And the agents shown stay on screen until the new reply replaces them
```

### US-5: Open the screen with nothing loaded yet (P2)

As a member opening a workspace's agents for the first time, I want to see that the screen is loading, then the
agents, an empty state or a failure I can act on, so that I am never left with a blank screen or misled.

**Independent test:** Sign in and open the agents screen of a workspace never loaded, once with a connection,
once with the network off, and once against a workspace with no agents visible to the member.

```gherkin
Scenario: The first load succeeds
  Given a member opening a workspace's agents for the first time
  When the agents screen opens with a connection
  Then it shows that it is loading
  And it then shows the agents with the time of this load
```

```gherkin
Scenario: The first load fails
  Given a member opening a workspace's agents for the first time
  And the phone has no connection
  When the agents screen opens
  Then it says the server cannot be reached and offers to try again
  And it does not say there are no agents
```

```gherkin
Scenario: An empty list read offline
  Given a member whose last load of a workspace returned no agents at 09:41
  And the phone has no connection
  When the member opens the app at 11:50 the same day
  Then the screen says there are no agents available to the member, updated 2 hours ago, at 09:41
```

### US-6: Switch workspace without mixing them up (P2)

As a member of several workspaces, I want each workspace to show only its own agents, offline included, so that
I can trust what the screen tells me.

**Independent test:** Load the agents of workspaces A and B, go offline and switch between them; go online and
switch again; switch while a load of A is still running; then sign out and check before and after signing in.

```gherkin
Scenario: Switching offline to a workspace loaded before
  Given a member who loaded workspace B's agents at 08:15 and workspace A's at 09:41
  And the phone has no connection
  When the member switches from workspace A to workspace B at 09:50 the same day
  Then the screen shows workspace B's agents, updated 1 hour ago, at 08:15
  And no agent of workspace A is shown
```

```gherkin
Scenario: Switching with a connection
  Given a member who loaded workspace B's agents three days ago
  When the member switches to workspace B with a connection
  Then the screen shows B's agents from three days ago with their time
  And it loads B's agents again without being asked
```

```gherkin
Scenario: A reply arriving after the switch
  Given a member whose refresh of workspace A's agents is still running
  When the member switches to workspace B and the reply for A then arrives
  Then the screen shows no agent of workspace A
  And when the member later switches back to A offline, A shows the copy and time it had before that refresh
```

```gherkin
Scenario: Signing out removes every copy
  Given a member who loaded the agents of workspaces A and B
  When the member signs out
  Then no agent of workspace A or B is shown before the member signs in again
  And after the member signs in and the connection is cut before any agents load, no agent of A or B is shown
```

## Requirements

Each requirement ends with its basis. An **owner decision** was settled by the product owner, in their own words
or by merging the document that states it. A **product request** was asked for by the product owner or follows
from the project's stated goal for the phone experience, and is not yet accepted. A **reported fact** is
behaviour of the Multica server read from its published source at one fixed version. A **proposal** is added by
this document and awaits the owner. Nothing here is accepted until the owner approves this document.

**What this document builds on.** The release document, [prd-007](prd-007-first-release-agents.md), assigns its
FR-020 to FR-026, FR-030 and NFR-004 to this screen, and this document meets them without restating them, with
one exception it proposes: FR-046 holds back the loads of prd-007 FR-023 and FR-026 while a stated wait after
too many requests lasts, which the owner accepts or rejects. Requirements below that build on one name it. Each of
those keeps the basis prd-007 gives it. That basis records where a requirement came from: prd-007 states that its
proposals await the owner's approval of the document, and the owner's merge of prd-007 is that approval, so its
requirements, those it labels proposal included, are accepted. The same holds for this document: its proposals
are accepted when the owner merges it. The behaviour every screen inherits
when it reaches the server is [prd-003](prd-003-server-connection.md)'s, read for this release as prd-007 FR-002
states.

**The list**

- **FR-001:** WHEN the agents screen loads for the chosen workspace, THE SYSTEM SHALL list every agent the server
  returns for the member in that workspace, and no archived agent. *(Basis: product request, from prd-007 FR-001
  and FR-030, the status of the agents of the chosen workspace; proposal for leaving out archived agents; reported
  facts: the server returns all such agents in one reply, unpaged, and leaves archived agents out unless asked for
  them.)*
- **FR-002:** THE SYSTEM SHALL show each agent with its name and its picture, or, for an agent with no picture, a
  placeholder made from its name. *(Basis: proposal; reported fact: an agent's picture may be absent.)*
- **FR-003:** IF two agents of the list share a name, THEN THE SYSTEM SHALL show each as a row of its own, with its
  own status word, and never merge them. Their pictures are the only thing that tells them apart on this screen,
  which this document accepts, since such names are rare. *(Basis: proposal; reported fact: the server refuses a
  name that an active agent of the workspace already has, when an agent is created, renamed or restored, so equal
  names most likely arise only from names that differ in case alone, if the server tells those apart; the rule
  that enforces it was not read.)*
- **FR-004:** THE SYSTEM SHALL order the list by agent name, in the phone's alphabetical order and without regard
  to case, and agents whose names compare equal by the agent's identity on the server, so that the same set of
  agents always shows in the same order, whatever order the server returns them in. *(Basis: proposal.)*

**The status word**

- **FR-010:** THE SYSTEM SHALL give each agent the status word of the first row of this table whose condition
  holds, completing the mapping prd-007 FR-030 leaves to this document. *(Basis: proposal; reported facts: on its
  own, the server only sets an agent working while one of its tasks is dispatched or running and idle otherwise;
  error and blocked are only ever a value a client sent, and offline is the value a new agent is stored with, or
  one a client sent; a stopped machine changes the machine's state,
  not the agent's; the server reports a machine offline once it has been silent for 150 seconds, and computes
  unstable for an offline machine last seen under five minutes ago, sending it only to a member who cannot see
  that machine.)*

  | Order | Condition | Status word |
  |---|---|---|
  | 1 | The server reports the agent in error | failed |
  | 2 | The server reports the agent blocked | blocked |
  | 3 | The reply carries no status for the agent | the neutral label of prd-003 FR-034 |
  | 4 | The agent has no machine, or the server reports its machine offline or unstable | offline |
  | 5 | The agent has a machine whose state the app could not read in this load | the neutral label of prd-003 FR-034 |
  | 6 | The server reports the agent working | working |
  | 7 | The server reports the agent idle | idle |
  | 8 | The server reports the agent offline while its machine is online | idle |
  | 9 | Any other value, which the app does not know | the neutral label of prd-003 FR-034 |

  Row 3 comes before row 4 because a reply that carries no status also carries no machine, so without it an
  agent whose status the member cannot be told would read as offline. Row 5 comes before rows 6 and 7 so that
  an agent whose machine may have stopped never reads as working or idle on a status alone. Row 8 maps a value
  the app knows: the server stores offline for a new agent and replaces it only when it next works out the
  agent's status from its tasks, which it does at creation only if the machine is online then, so at the server
  version read, offline with an online machine most likely means that no task has changed the agent since, which
  is idle; a client may also have sent offline, and the rule shows that agent as idle too. *(Reported facts for row 3:
  a guest's reply carries no status and marks every agent as having no machine, while a member's reply for an
  agent with no machine carries its status; for row 8: a new agent is stored offline, and is set idle at
  creation only if its machine is online.)*

- **FR-011:** WHEN the agents screen loads, whether for the first time, by hand, on return to the app, on entering
  the screen under FR-040, after a workspace switch under FR-050 or at a start, THE SYSTEM SHALL load the state of
  the agents' machines with the agents. *(Basis: proposal: rows 4 and 5 of FR-010 need it, and a member who can
  see a machine receives its state only with the machines, not with the agents.)*
- **FR-012:** IF the agents load and the state of their machines does not, THEN THE SYSTEM SHALL show the new
  agents with the words of FR-010, where row 5 gives the neutral label to every agent whose machine state the
  load missed, reuse no machine state from an earlier load, and show beside the agents that the machine states
  could not be loaded, with their next step, as prd-003 FR-062 does. *(Basis: proposal: an earlier machine state
  would carry a time of its own that the screen does not show.)*

**An empty or partial list**

- **FR-015:** WHEN the agents load with no agent, THE SYSTEM SHALL say that there are no agents available to the
  member, distinct from every failure message, as prd-003 FR-005 requires
  [NEEDS CLARIFICATION: Q16, for the owner: is "no agents available to you" the wording, in place of the release
  document's scenario that says the workspace has no agents? The server returns only the agents visible to the
  member, so for a member who is not an owner or admin, or for a guest, "the workspace has no agents" may be
  false.]. *(Basis: proposal; reported fact: owners and admins see every agent, a regular member sees only the
  agents they own or that are shared with them, and a guest sees only the agents of the projects it can reach.)*
- **FR-016:** THE SYSTEM SHALL NOT say, on the agents screen, that the list holds every agent of the workspace,
  and SHALL word the screen the same for every role. *(Basis: proposal; reported fact as FR-015.)*
- **FR-017:** IF the agents of a workspace have never loaded on the phone and a load fails, THEN THE SYSTEM SHALL
  show the failure and its next step in place of the loading state, as prd-003 FR-006 does, and SHALL NOT show
  the empty state of FR-015. *(Basis: product request, from prd-007's scenario for a first open with no
  connection.)*

**The time of the last load**

- **FR-020:** WHEN fewer than 24 hours have passed since the last successful load, THE SYSTEM SHALL write the
  time of prd-007 FR-020 as the age of the load, in minutes under an hour and in hours from an hour, followed by
  the clock time of the load, such as "updated 30 minutes ago, at 09:10", and, for a load on the previous calendar
  day, "yesterday" before the clock time, such as "updated 8 hours ago, yesterday at 23:30"; under a minute, the
  age SHALL say less than a minute. The age is the whole number of minutes or hours that have passed, rounded down, so that 119
  minutes reads as 1 hour and no age is written before it is reached. *(Basis: proposal: the age answers how old
  the agents are without arithmetic, and the clock time is a fixed point the member can check against the
  phone's clock, which also keeps prd-007's scenario for reopening the app offline true as written.)*
- **FR-021:** WHEN 24 hours or more have passed since the last successful load, THE SYSTEM SHALL write the time
  of prd-007 FR-020 as the date and time of the load, such as "updated on 18 December at 09:41", with the year
  when it differs from the current one. *(Basis: proposal.)*
- **FR-022:** THE SYSTEM SHALL measure and write the time of FR-020 and FR-021 by the phone's clock, in the
  phone's current time zone and in its 12- or 24-hour setting, and IF the load is later than the phone's current time, THEN THE SYSTEM SHALL write it as in
  FR-021. *(Basis: proposal; reported fact: the server's reply carries no time of the read.)*
- **FR-023:** WHILE the agents screen is shown, THE SYSTEM SHALL keep the age of FR-020 current to the minute,
  without loading again; the clock time of the load does not change, except under FR-022. *(Basis: proposal.)*
- **FR-024:** WHEN a load of a workspace's agents succeeds, including one whose machine states alone fail under
  FR-012, THE SYSTEM SHALL show the time of this load, and a load whose agents fail SHALL leave the earlier time.
  Under FR-012 the time is that of this load because every word on screen then comes from this load, the
  neutral labels of row 5 included. *(Basis: proposal.)*

**The dated copy**

- **FR-030:** THE SYSTEM SHALL keep on the phone one dated copy of the agents for each workspace the member has
  loaded them for, and replace a workspace's copy with each successful load of its agents
  [NEEDS CLARIFICATION: Q17, for the owner: is the copy kept for each workspace until sign-out, as proposed, or
  only for the last workspace used? With only the last, an offline switch to another workspace always shows that
  the server cannot be reached, never that workspace's earlier agents.]. *(Basis: proposal.)*
- **FR-031:** THE SYSTEM SHALL show a dated copy however old it is, with its time, and remove none for its age.
  *(Basis: proposal: the time already tells the age, and an expiry would add a second way to open offline with
  nothing to read.)*
- **FR-032:** WHEN the member signs out, THE SYSTEM SHALL remove the dated copy of every workspace. *(Basis:
  owner decision, as prd-007 FR-040.)*
- **FR-033:** WHEN the agents of a workspace load with no agent, THE SYSTEM SHALL replace that workspace's copy
  with an empty one, so that the screen shows the empty state of FR-015 with its time when opened offline.
  *(Basis: proposal.)*

**Refresh, return and recovery**

- **FR-040:** WHEN the app returns to the foreground on the agents screen, or the member enters the agents screen
  from another screen of the app, and the last successful load of the shown workspace's agents is older than the
  time away, THE SYSTEM SHALL load the screen again without being asked, and keep what is on screen until the
  reply replaces it. A load is older than the time away when more than that time has passed since its own time
  by the phone's clock; IF the phone's clock is set back so that the load looks later than now, THEN THE SYSTEM
  SHALL count it as older than the time away, as FR-046 counts such a wait as passed. The time away is a parameter that the decision record for this screen sets, and this
  document proposes 5 minutes; prd-007 FR-002 and FR-023 leave it to "the design", which this document reads as
  that decision record. Since the last load is at least as old as the time spent away, this meets prd-007
  FR-023, and it also covers a return to the screen after a long stay elsewhere in the app and a load stopped by
  leaving the screen. *(Basis: proposal: the screen shows status, which goes out of date within minutes, and a
  reload keeps the old content until replaced.)*
- **FR-041:** WHEN the app returns to the foreground on the agents screen, or the member enters it, and the last
  successful load of the shown workspace's agents is not older than the time away, THE SYSTEM SHALL NOT load the
  screen again by itself. *(Basis: proposal.)*
- **FR-042:** WHILE a load of one workspace's agents is running, whatever started it, a start of the app included,
  THE SYSTEM SHALL start no second load of that workspace's agents, whether asked by hand or under FR-040, SHALL keep showing the running load's
  loading or refreshing state (prd-003 FR-004, FR-079), and SHALL let the running load end. A load of another
  workspace is not held back by it. *(Basis: proposal.)*
- **FR-043:** WHEN a load of the agents screen ends, in success or in failure, THE SYSTEM SHALL keep the member's
  place in the list: the agent at the top of the view stays there if it is still in the list, and otherwise the
  agent that now follows it in the order of FR-004 takes its place, or the end of the list if none does. This
  covers every load: one started by the refresh action, which the member starts from the top of the list, keeps
  the top; one started by trying again, under FR-040 or at a start, keeps the place the member scrolled to.
  *(Basis: proposal; prd-003 FR-084 does not apply, since the list is not loaded in parts.)*
- **FR-044:** IF a load fails while the screen shows agents, THEN THE SYSTEM SHALL say, beside them, what failed,
  that the agents shown are kept from the time shown, and the next step prd-003 FR-056 gives for that failure.
  *(Basis: product request: an error says whether the user's data is safe.)*
- **FR-045:** WHILE a failure is shown beside the agents, THE SYSTEM SHALL keep in view, at every position the
  member scrolls the list to, a short label naming the failure, the short age of the shown agents and its next
  step, such as "Not refreshed · updated 2 hours ago · Try again", and SHALL make the full message
  of FR-044 reachable from that label with one tap; when the failures of FR-012 and FR-044 show together, one
  label covers both: it names the failure of FR-044, since that one leaves every word on screen at its earlier
  time, says that one more problem is shown, and opens both full messages with one tap. At the phone's largest
  text size, the label and its next step show in full and take no more than a quarter of the screen's height, so
  that the list they protect stays readable. The short age is the age of FR-020 alone under 24 hours, and the
  date of FR-021 from 24 hours, kept current as FR-023 keeps the age; the full two-part time of FR-020 stays in
  the full message of FR-044, and the screen reader reads the label in full words as NFR-002 states. *(Basis:
  proposal: the age matters most while a load has failed, and the label is the one thing in view at every scroll
  position; prd-003 NFR-005 asks for the one tap; the quarter is this document's proposal.)*
- **FR-046:** WHILE a stated wait after a refusal for too many requests has not passed, THE SYSTEM SHALL send no
  load under FR-040, and SHALL show again when the member can try again, as prd-003 FR-083 does for a refresh by
  hand. A return to the app or an entry to the screen after the wait has passed loads under FR-040: it is a load
  the member's return or entry starts, not trying again by itself under prd-003 FR-069, which forbids only a load
  sent because the wait ended. The wait holds back every load of the agents screen while it lasts, whatever
  workspace the load is for and whatever starts it: a load under FR-040, the load of a workspace switch under
  FR-050 and the load at a start under prd-007 FR-026 included. Such a load is not sent; the screen shows the
  workspace's dated copy, if one exists, with when the member can try again, or, with no copy, the failure for too
  many requests in place of the loading state, with when the member can try again; and nothing is sent by itself
  when the wait ends. The end of the wait is kept across a restart of the app, and is measured by the phone's
  clock; IF the phone's clock is set back so that the refusal looks later than now, THEN THE SYSTEM SHALL count
  the wait as passed, as FR-022 treats a load that looks later than now. The same end of wait governs prd-003
  FR-083's hold on a refresh by hand, so that the two never count separate waits. Holding back the load on a return and
  the load at a start is an exception to prd-007 FR-023 and FR-026, which load without being asked; holding back
  the load on an entry to the screen and the load of a switch is not, since both are this document's own
  triggers [NEEDS CLARIFICATION: Q21, for the owner: is this exception to prd-007 FR-023 and FR-026 accepted? A
  "no" removes only the holds on the load on a return and the load at a start, which are then sent during the wait
  and are expected to be refused again; the holds on an entry and a switch stay.].
  *(Basis: proposal that changes requirements prd-007 assigns to this screen: the refusal is for too many requests
  from the member, and does not say that it is limited to one workspace, so a load for another workspace would meet
  the same refusal. It builds on [adr-004](adr-004-multica-client.md) decision 12, under which the failure carries
  the time the wait ends and the screen that met the refusal holds that time for prd-003 FR-083 and FR-069. Three
  rules here go beyond that decision and are proposals: the end of the wait kept across a restart, the hold on
  every load of the agents screen for every workspace, and a clock set back counting the wait as passed. The
  decision record that carries them, the one for this screen or an amendment to adr-004, has to reconcile them
  with decision 12, so that the same wait is not measured one way on this screen and another way elsewhere.)*

**Workspaces**

- **FR-050:** WHEN the member switches workspace, THE SYSTEM SHALL show the newly chosen workspace's dated copy
  with its time if one exists, and otherwise the loading state or, offline, the failure of FR-017, and SHALL load
  that workspace's agents again without being asked, whatever the age of its copy. *(Basis: proposal, following
  FR-030: a switch is a new look at a workspace, as a start is under prd-007 FR-026.)*
- **FR-051:** IF a reply arrives for a workspace other than the one now chosen, THEN THE SYSTEM SHALL discard it:
  show it on no screen and keep it as no copy, so that the workspace it was asked for keeps the copy and time it
  had. *(Basis: proposal, so that prd-007 FR-031 holds while a load is running across a switch, matching prd-003
  FR-008 for a load the member left.)*

**Qualities**

- **NFR-001:** THE SYSTEM SHALL have the phone's screen reader read each agent as one item, giving its name and
  its status word. *(Basis: proposal.)*
- **NFR-002:** THE SYSTEM SHALL have the phone's screen reader read the whole time of FR-020 and FR-021 in full
  words, both the age and the clock time under 24 hours, such as "updated 2 hours ago, at 09:10", with no
  abbreviation. *(Basis: proposal, refining prd-007 NFR-001, which prd-007 gives to the shared design system
  document.)*
- **NFR-003:** WHEN a load replaces the agents on screen, or a load after a failure succeeds, THE SYSTEM SHALL
  keep the screen reader's focus where it was, or, if the focused agent is gone, move it to the agent that took
  its place under FR-043, and have the screen reader announce the new time.
  *(Basis: proposal.)*
- **NFR-004:** THE SYSTEM SHALL show, at the phone's largest text size, each agent's name in full, wrapped if it
  needs to be, beside its status word and the time, which prd-007 NFR-005 requires in full: under 24 hours, both
  the age and the clock time, wrapped if they need to be. *(Basis: proposal, refining prd-007 NFR-005, which
  prd-007 gives to the shared design system document.)*
- **NFR-005:** WHEN the app is opened with a dated copy on the phone and the server never answers, THE SYSTEM
  SHALL show the copy, which is how this document checks prd-007 NFR-004. *(Basis: product request.)*

## Edge Cases

- **A task fails.** The agent shows as idle, because the server sets it idle (FR-010); the screen never reads a
  failed task as a failed agent.
- **A machine stops while its agent works.** The server marks a machine offline once it has been silent for 150
  seconds, and checks for such machines every 30 seconds, so for up to 180 seconds it may still report the machine
  as live and a refresh in that window shows the agent as working; after it, the machine reads offline and the
  agent shows as offline. The server then fails the agent's running tasks and sets the agent idle, which FR-010 still shows
  as offline while the machine is offline.
- **A member who cannot see a machine.** The server sends that machine's state with the agent, so row 4 of
  FR-010 still applies to the member. A guest asking for the machines gets a successful, empty answer, not a
  refusal, so the machines load does not fail for a guest and no failure of FR-012 shows (reported fact, at the
  newest release of the supported range only; Assumptions states the limit).
- **A guest.** The server returns a guest's agents with their names and pictures, no status, and every agent
  marked as having no machine, so every agent a guest sees shows with the neutral label (FR-010, row 3), never
  as offline. This was read from the source and has not been observed; Assumptions states the limit.
- **An agent created while its machine was offline.** The server keeps it offline until its status is next worked
  out from its tasks, so it shows as offline while the machine is offline and as idle once the machine is online
  (FR-010, row 8).
- **An agent archived after the copy was kept.** It shows in the copy until the next successful load, which
  leaves it out (FR-001).
- **One agent cannot be read.** The others show, and the screen says one could not be shown (prd-003 FR-035).
- **The workspace is no longer available to the member.** A load is answered "not found" (prd-003 FR-021), and
  the copy stays readable beside that failure (prd-007 FR-024); what happens to the copy then is the workspace
  selection document's.
- **The server refuses the member's credential.** The member is asked to sign in again (prd-003 FR-016); a
  timeout or an unreachable server never asks it (prd-003 FR-007, FR-015).
- **A refresh is asked for during a stated wait after too many requests.** It is not sent (prd-003 FR-083).
- **A return or an entry during a stated wait.** No load is sent, and the screen shows again when the member can
  try again; a return or entry after the wait loads as usual (FR-046). A workspace switch or a start during the
  wait sends no load either, for any workspace (FR-046). Nothing loads at the moment the wait ends
  (prd-003 FR-069).
- **The member leaves the screen during a load.** The load stops and shows nothing afterwards (prd-003 FR-008);
  on coming back, FR-040 loads again if the last successful load is older than the time away.
- **The phone's clock is set back after a load.** The load looks later than now, so its date and time are shown
  (FR-022), never a negative age.
- **What the server supports is unknown at start.** The copy shows with that failure beside it (prd-007
  FR-022).

## Key Entities

- **Agent:** a Multica agent of the chosen workspace that the server shows to the member, with a name, a picture
  and a status.
- **Machine:** the computer that runs an agent's work, which the server calls a runtime; it is online or
  offline, and an agent may have none. An agent has no machine, for FR-010, only when a reply that carries the
  agent's status says it has none; a reply with no status says nothing about its machine.
- **Status word:** what the member reads for an agent: working, idle, failed, offline, blocked or the neutral
  label (FR-010).
- **Dated copy:** the agents last loaded for one workspace, kept on the phone with the time of that load
  (FR-030).
- **Load:** reading a workspace's agents and their machines' state from the server, for the first time, by hand,
  on trying again, on return to the app or on entering the screen (FR-040), after a workspace switch (FR-050) or
  at a start.
- **Time away:** the age of the last successful load beyond which a return to the app, or entering the agents
  screen, loads it again (FR-040); written T in the success criteria.
- **Place in the list:** the agent at the top of the member's view (FR-043).

## Success Criteria

- **SC-001:** Against a recorded server reply with agents in each row of FR-010, every agent shows the word the
  table gives it, and a run of the screen against Multica Cloud shows working and idle agents as such.
- **SC-002:** With the machine of an idle agent stopped, a refresh more than 180 seconds later shows the agent as
  offline; an agent of a member's reply that has a status and no machine shows as offline.
- **SC-003:** A reply with an agent that has no status and no machine, as a guest's reply gives it, and one with a
  status the app does not know, shows each with the neutral label, not as offline, and every other agent as usual.
- **SC-004:** For a member who sees no agent, the screen shows the empty state and no failure; for one who sees
  some but not all, nothing on screen claims the list is complete.
- **SC-005:** For a load at 09:10, the time shown reads "updated less than a minute ago, at 09:10" right after the
  load, "updated 3 minutes ago, at 09:10" after 3 minutes with the screen left open and no refresh, "updated 1
  hour ago, at 09:10" after 119 minutes, "updated 2 hours ago, at 09:10" after 2 hours, and the date and time of
  the load once 24 hours have passed by the phone's clock; while the age advances with the screen open, the clock
  time stays 09:10.
- **SC-006:** With 30 agents loaded and the view scrolled to the middle, a load on return after more than T that
  fails, and then trying again from the failure with the connection back, each leave the same agent at the top of
  the view; the failed load keeps the agents and their time, says what failed and that the agents shown are kept,
  and shows its try-again step without scrolling, and the label, with the short age of the shown agents, and its
  try-again step stay in view after scrolling to the end of the list and back to the top; the successful one removes the failure and shows the time
  of that load. A refresh by hand from the top of the list that fails keeps the agents from the top.
- **SC-007:** Against a server that accepts requests and never answers, a refresh ends in the message that the
  server took too long, the agents stay with their time, and the member is not asked to sign in.
- **SC-008:** With the machine states made to fail while the agents load, an agent with a machine whose status is
  idle or working shows the neutral label, an agent reported in error or blocked keeps its word, the time shown is
  that of this load, and the failure of FR-012 shows beside the agents.
- **SC-009:** With the time away set to T, a return to the app T/2 after the last load sends no request; a return
  2T after it loads the screen again, keeps the old agents on screen until the reply, and then shows the change
  made on the server, with the time of that load; going back to the agents screen after 2T on another screen of
  the app loads it the same way.
- **SC-010:** A first open with no connection says the server cannot be reached and offers to try again, and
  never shows the empty state.
- **SC-011:** Offline, a switch from workspace A to a workspace B loaded earlier shows B's agents with B's time,
  and a switch to a workspace never loaded shows no agent of A; online, a switch to B shows B's copy and sends a
  load of B's agents at once, whatever the copy's age.
- **SC-012:** A switch from A to B while A's refresh is running shows no agent of A, before or after A's reply
  arrives, and a later offline switch back to A shows the copy and time A had before that refresh.
- **SC-013:** After signing out with the agents of two workspaces loaded, no agent of either workspace is shown
  before signing in again, nor after signing in with the connection cut before any agents load.
- **SC-014:** Opening the app with a dated copy against a server that never answers shows the copy and its time.
- **SC-015:** In a pass with the phone's screen reader on, each agent is read as its name and status word in one
  item, the time is read in full words, its age and its clock time both under 24 hours, and after a refresh the
  focus stays where it was and the new time is announced.
- **SC-016:** At the phone's largest text size, every agent's name, status word and the time show in full; with
  the failures of FR-012 and FR-044 shown together, one label names the failure of FR-044, the short age of the
  shown agents and that one more problem is shown, stays in view in full with its try-again step, takes no more than a quarter of the screen's
  height, and opens both full messages with one tap. The screen sizes this is checked on are the ones the design
  of the agents screen names; until it names them, the part of this criterion on the label is pending.
- **SC-017:** Against a recorded reply that holds an archived agent beside active ones, as the server returns
  when asked for archived agents too, the screen lists only the active agents.
- **SC-018:** An agent with a picture shows it, and an agent with no picture shows a placeholder made from its
  name, on the same row as its name and status word.
- **SC-019:** A recorded reply with two agents of the same name, with different identities and statuses, shows
  two rows, each with its own status word, and the screen reader reads them as two items.
- **SC-020:** A recorded reply listing agents named bo, Ada, cy and ada, and the same reply in reverse order, both
  show the agents in one and the same order, with Ada and ada next to each other.
- **SC-021:** With the phone's clock set back two hours after a load, the time is shown as the date and time of
  the load, not as an age.
- **SC-022:** After a load that returns no agent, reopening the app offline shows the empty state with the time
  of that load, not a failure.
- **SC-023:** With the server holding a load of workspace A open, a refresh by hand, and a return while the load is
  running with the last successful load older than T, each send no second request for A's agents and the
  refreshing state stays on screen, while a switch to workspace B sends B's request at once; a refresh by hand
  while the load at a start of the app is running sends no second request either. After a refusal that
  states a 60-second wait, a return 20 seconds later sends no request and shows when the member can try again; no
  request is sent when the wait ends; a return 90 seconds after the refusal, with the last successful load older
  than T, loads the screen. After a refusal on workspace A that states a 60-second wait, a switch to workspace B
  10 seconds later sends no request for B, shows B's dated copy, if one exists, with when the member can try
  again, and sends nothing when the wait ends; a switch during the wait to a workspace never loaded shows the
  failure for too many requests with when the member can try again, not the loading state; a start of the app
  during the wait sends no request either.
- **SC-024:** With the view scrolled so that a given agent is at its top, and that agent removed on the server, a
  successful load puts the agent that followed it at the top of the view, and the screen reader's focus, if it
  was on the removed agent, moves to that agent; when the removed agent was the last in the list, the view shows
  the end of the list.
- **SC-025:** With a copy loaded 30 days earlier by the phone's clock, opening the app offline shows that copy
  with the date and time of its load.
- **SC-026:** A load on 18 December of last year, viewed this year, shows its year; a load at 23:30 viewed at
  08:00 the next day reads "updated 8 hours ago, yesterday at 23:30"; after a load at 09:10, moving the phone's
  time zone one hour east shows the clock time as 10:10; with the phone set to the 12-hour clock, the clock time
  reads in that form.
- **SC-027:** Against a recorded or stub server that answers the first request after a successful load with a
  refusal stating a 60-second wait and accepts every request after it, with the phone's clock then set back two
  hours, an entry to the agents screen from another screen of the app, with that successful load made just before
  the refusal, loads it, and, once that load ends, a refresh by hand is sent. Such a server keeps the check on the
  phone's clock rule, since a real server would refuse a load inside its own wait.

## Assumptions

- The server behaviour these requirements meet was read from the server's published source at the newest release
  of the supported range. The status rules were found under the same names in its two earlier releases, whose
  content was not compared, and have not been observed against a running server beyond working and idle agents.
- The time of FR-020 is longer with the clock time added. The pinned failure label of FR-045 carries only the
  short age, so the full time is not bound by the quarter-screen limit, but whether the label with the short age
  stays within that limit, and how the full time fits with the list, at the largest text size, has not been
  checked; the design of the agents screen checks both. If it cannot fit, the fallback is to show
  the age alone and have the owner record that the clock time in prd-007's scenario for reopening the app offline
  is only an example.
- When the server reports an agent in error or blocked has not been found: the server never sets either itself.
  SC-001 can therefore be met with a recorded reply instead of a live agent.
- A guest learns no agent's status from this screen: the server shares none with a guest, so every row a guest
  sees carries the neutral label, and FR-016 keeps the screen from giving a reason that only applies to one role.
  This document accepts that limit for the first release. It rests on the server's published source and has not
  been observed with a guest account.
- A guest's request for the machines is answered with success and no machine at the newest release of the
  supported range, the only release read; the two earlier releases were not checked, and a server that refused
  it would show a guest the failure of FR-012 on every load. The guest case is to be checked against a server at
  each end of the supported range, with a guest account, once one is available.
- Whether the server works out an agent's status again when its machine comes back online was not read; if it
  does not, row 8 of FR-010 is what keeps such an agent from reading offline while its machine is online.
- Neither the agents nor the machines depend on a feature the server declares. If one does, prd-003 FR-028
  applies to the screen.
- A test account, a self-hosted server inside the supported range with a stoppable machine, and a guest account
  are needed for SC-002, SC-004 and the guest edge case; none has been supplied yet.
- No user has tried this screen. That the status words answer "is my agent working?", that a member reads an age
  correctly, and that a list of the agents visible to them is not mistaken for the whole workspace, are untested.

## Open Questions

- **FR-015:** Q16, for the owner. Is the empty state worded "no agents available to you", in place of the release
  document's "the workspace has no agents"? Depending on it: FR-016, SC-004, the US-1 scenarios "The member sees
  only some agents" and "No agents visible to the member", US-5 "An empty list read offline", and the Problem.
- **FR-030:** Q17, for the owner. Is the dated copy kept for each workspace until sign-out, or only for the last
  workspace used? Depending on it: FR-050, FR-051, US-6 "Switching offline to a workspace loaded before" and "A
  reply arriving after the switch", the offline half of SC-011 and the switch-back half of SC-012.
- **FR-046:** Q21, for the owner. Is the exception to prd-007 FR-023 and FR-026 during a stated wait after too many
  requests accepted? A "no" removes only the holds on the load on a return and the load at a start; the holds on
  an entry to the screen and on a switch stay, as this document's own triggers. Depending on it: SC-023's clause
  on a return 20 seconds after the refusal and its clause on a start during the wait, and the parts of the edge
  case "A return or an entry during a stated wait" on a return and a start.

## References

- [AGENTS.md](../../AGENTS.md#the-goal-the-experience-on-a-phone) - Source: The goal for the experience on a
  phone, which this screen applies to agent status and offline reading
- [prd-007](prd-007-first-release-agents.md) - Source: The release scope, and the requirements it assigns to this
  screen
- [prd-003](prd-003-server-connection.md) - Source: What every screen shows while it waits on the server and when
  a request fails
- [adr-004](adr-004-multica-client.md) - Source: The wait limit and the announcement delay the screen's loads meet
- The decision record for the agents screen, not yet written - Leads to: The time away and how the dated copies
  are kept
- The design of the agents screen, not yet made - Leads to: The screen's layout, its wording, the form of its
  failure messages and the screen sizes it is checked on
- The requirements for workspace selection and switching - Leads to: Switching workspace, the dated workspace
  list and losing access to a workspace
- The requirements for one active environment and safe server replacement - Leads to: What is kept when the
  server changes
- The requirements for the shared design system - Source: prd-007 NFR-001 and NFR-005, which it owns and which
  NFR-002 and NFR-004 refine for the time and the status words
- The requirements for reaching connection help from the agents screen - Leads to: The way from a failure on this
  screen to connection help and back
