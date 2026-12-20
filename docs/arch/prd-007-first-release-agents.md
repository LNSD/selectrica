---
name: "prd-007-first-release-agents"
description: "The first release of selectrica: a person connects to Multica Cloud or a self-hosted server, signs in, chooses a workspace and checks on its agents, reads a dated copy when offline, and keeps their place across upgrades, while the maintainer ships the release by a rehearsed, recoverable process."
type: "prd"
status: "draft"
---

# First Release: Connect and Check on Agents

## Problem

A member of a Multica workspace who is away from their desk has no way to see whether their agents are working,
idle, failed or offline without a laptop. They have a phone, a few spare seconds and a connection that drops.
selectrica exists for that moment, and its first release is the smallest version that serves it from start to
finish: reach the server, sign in, pick a workspace, see the agents, and still see something useful when the
connection is gone.

Each step of that journey is specified by a feature document of its own, and several of them wait on this one.
Without a release-level document, each feature would decide on its own what the release includes, which of the
merged connection requirements count, and how the release is proven on a phone. This document fixes the scope,
the journey, the exclusions and the release-level acceptance once. It names the one document that owns each
detail, in the table under Requirements, and does not restate that document's requirements.

## Goals

- A person goes from a fresh install to the status of their workspace's agents, on Multica Cloud or on a
  self-hosted server, in one uninterrupted journey.
- A person who opens the app without a connection sees the agents last loaded, with the time they were loaded,
  and the screen is brought up to date by hand, on return to the app and when the app starts.
- A failed refresh never takes away what the person could already read.
- An upgrade, over the air or by a new build, leaves the person signed in, on the same server and workspace,
  with what they had typed.
- The maintainer can rehearse the release without publishing, verify what was published, and recover from a
  release that stopped part way without publishing anything twice.

## Non-Goals

- **Live updates.** As FR-002 and FR-003 state, no screen of this release keeps a live connection or shows
  its state. Agent status comes from the copy on the phone, refreshed by hand, on return to the app and when the
  app starts; live updates arrive with the first feature that needs them, because the client is built up as
  features need it.
- **Re-reading what the server supports on every return to the app.** The app learns it when it starts and when
  the server changes; learning it again on a return to the foreground arrives with live updates.
- **Agent activity, task details and chat.** This release answers "is my agent working?" only; the detail of
  what an agent is doing is a larger feature with screens of its own.
- **Acting on agents or issues from the phone.** Nothing in this release changes data on the server, except
  withdrawing the credential at sign-out (FR-043), so no action needs to queue or be refused offline. That
  withdrawal is never queued: if it is not confirmed, FR-044 applies.
- **More than one server at a time.** One server is active; a saved list of servers and a switcher come later,
  because one server already serves the first journey.
- **Editor drafts.** No screen of this release has an editor; the only text a person types is the server
  address, the email and the sign-in code.
- **Promotion beyond the store's internal testing track.** The automated release stops at that track; wider
  distribution is the maintainer's decision outside the automated release.
- **Amending prd-003 or adr-004.** This document limits what the release is accepted against and how its
  excluded parts are read. It changes no requirement or decision of either.

## User Stories

### US-1: Reach my agents from a fresh install (P1)

As a member of a Multica workspace, I want to get from installing the app to my agents' status in one sitting,
so that the app is useful the first time I open it.

**Independent test:** On a fresh install, connect to Multica Cloud with a test account that has one workspace
with agents, then repeat against a self-hosted server whose release is inside the supported range.

```gherkin
Scenario: A Cloud member with one workspace
  Given a fresh install
  And a Multica Cloud account with one workspace that has three agents
  When the member chooses Multica Cloud and signs in
  Then the app shows the three agents of that workspace
  And each agent shows in words whether it is working, idle, failed or offline, or its own state (FR-030)
```

```gherkin
Scenario: A member of a self-hosted server
  Given a fresh install
  And a self-hosted server inside the supported range with a workspace that has agents
  When the member enters the server's address and signs in
  Then the app shows the agents of that workspace
  And the phone has contacted no other Multica server
```

```gherkin
Scenario: A workspace with no agents
  Given a member whose chosen workspace has no agents
  When the agents screen loads
  Then the screen says the workspace has no agents
  And it does not say that anything failed
```

```gherkin
Scenario: An account with no workspace
  Given a member whose account has no workspace on the server
  When the member signs in
  Then the app says the account has no workspace on this server
  And it offers a way forward instead of an empty screen
```

### US-2: Read my agents offline and bring them up to date (P1)

As a member with an unreliable connection, I want the app to show what it last loaded, with when it loaded it,
and to refresh when I ask, when I come back to it and when I open it, so that I am never left with an empty
screen or misled by old data.

**Independent test:** Load a workspace's agents, turn the network off, close and reopen the app, then turn the
network on, change an agent's status on the server, and refresh by hand, by returning to the app and by
reopening it.

```gherkin
Scenario: Reopening the app offline
  Given a member who loaded their workspace's agents at 09:10
  And the phone has no connection
  When the member opens the app at 09:40
  Then the app shows the agents it loaded at 09:10
  And it says in words that they were loaded at 09:10
```

```gherkin
Scenario: Refreshing by hand after the connection returns
  Given a member reading a dated copy of their agents
  And the connection has returned
  And an agent has changed from idle to working on the server
  When the member refreshes the screen
  Then the agent shows as working
  And the time shown is the time of this refresh
```

```gherkin
Scenario: Returning to the app
  Given a member who left the app showing their agents
  And an agent has changed status on the server since then
  When the member returns to the app after longer than the time away the design sets
  Then the screen loads again without being asked
  And the agents shown stay on screen until the new reply replaces them
```

```gherkin
Scenario: Opening the app with a connection
  Given a member who loaded their agents yesterday and closed the app
  And an agent has changed status on the server since then
  When the member opens the app with a connection
  Then the app shows yesterday's agents with their load time at once
  And it loads the agents again without being asked
```

```gherkin
Scenario: The first open has no connection and no copy
  Given a member who signed in but whose agents were never loaded
  And the phone has no connection
  When the member opens the agents screen
  Then the screen says the server cannot be reached and offers to try again
  And it does not say the workspace has no agents
```

### US-3: Keep what I can read when the network drops mid-refresh (P1)

As a member on a train, I want a refresh that fails to leave my screen as it was, so that a dropped connection
costs me only the update.

**Independent test:** With agents loaded in an earlier run of the app, reopen it, start a refresh and cut the
network before the reply, then restore it and refresh again.

```gherkin
Scenario: The connection drops during a refresh
  Given a member reading agents the app loaded before it was last closed
  When the member refreshes and the phone loses its connection before the reply
  Then the agents already shown stay readable with their load time
  And the screen says beside them that the server cannot be reached, and offers to try again
```

```gherkin
Scenario: Recovering after the drop
  Given a member whose last refresh failed because the connection dropped
  When the connection returns and the member tries again
  Then the screen shows the agents from the new reply
  And the failure message is gone
```

### US-4: Switch workspace without mixing them up (P2)

As a member of several workspaces, I want to switch between them and never see one workspace's agents under
another's name, so that I can trust what the screen tells me.

**Independent test:** With two workspaces whose agents differ, load the workspace list and workspace A's agents,
go offline, and switch to workspace B.

```gherkin
Scenario: Switching workspace offline
  Given a member who loaded the workspace list and workspace A's agents, but never workspace B's
  And the phone has no connection
  When the member switches to workspace B from the dated workspace list
  Then no agent of workspace A is shown
  And the screen says the server cannot be reached and offers to try again
```

### US-5: Sign out or change server from settings (P2)

As a member, I want to sign out or move to another server from one place in settings, without losing my place
by accident, so that I can hand over the phone or follow my team to a new server.

**Independent test:** From settings, start signing out and cancel, sign out, sign in again, then try a server
that cannot be reached, and finally change to a second server.

```gherkin
Scenario: Signing out
  Given a signed-in member with agents loaded
  When the member asks to sign out from settings and confirms
  Then the app asks the member to sign in
  And the app still names the same server
  And no agent or workspace loaded before signing out is shown
```

```gherkin
Scenario: Cancelling sign-out
  Given a signed-in member
  When the member asks to sign out and does not confirm
  Then the member is still signed in, on the same workspace
```

```gherkin
Scenario: A server change that fails
  Given a member signed in to server A with agents loaded
  When the member tries to change to server B and B cannot be reached
  Then the member is still signed in to server A, on the same workspace
  And A's agents can still be read and refreshed
```

```gherkin
Scenario: A server change cancelled at sign-in
  Given a member signed in to server A with agents loaded
  When the member changes to server B, reaches B's sign-in screen and cancels
  Then the member is still signed in to server A, on the same workspace
  And A's agents can still be read and refreshed
```

```gherkin
Scenario: Changing server
  Given a member signed in to server A with agents loaded
  When the member changes to server B and signs in there
  Then nothing loaded from server A is shown
```

### US-6: Keep my place when the app is upgraded (P1)

As a member, I want an upgrade to leave me where I was, so that an update never costs me a sign-in or what I
typed.

**Independent test:** On a signed-in installed build with a workspace chosen, upgrade over the air, then install
the next build over it from the same delivery path, checking the state after each; repeat on a build that is not
yet signed in, with text typed on the first screen and on the sign-in screen.

```gherkin
Scenario: An update over the air
  Given a member signed in to a server, with a workspace chosen
  When an update over the air is applied to the installed app
  Then the member is still signed in
  And the app is on the same server and the same workspace
```

```gherkin
Scenario: A new build installed over the old one
  Given a member signed in to a server, with a workspace chosen
  When the next build from the same delivery path is installed over the installed app
  Then the member is still signed in
  And the app is on the same server and the same workspace
```

```gherkin
Scenario: An address typed on the first screen
  Given a person on the first screen who has typed a server address and not submitted it
  When the app is upgraded by either path, ended by the phone or swiped away, and opened again
  Then the first screen shows the address they typed
```

```gherkin
Scenario: An email typed on the sign-in screen
  Given a person on the sign-in screen who has typed an email, whether or not they asked for a code
  When the app is upgraded by either path, ended by the phone or swiped away, and opened again
  Then the sign-in screen shows the email they typed
```

### US-7: Receive a compatible update when a release is tagged (P2)

As a member, I want a compatible release to reach my installed app without reinstalling, and to be told when a
release needs a new install, so that I stay current without effort.

**Independent test:** With a build installed, read its release in the app, tag a compatible release, and later
one that needs a new install.

```gherkin
Scenario: A build that has received no update
  Given a build installed from the store that has received no update
  When the member opens the place where the release is shown
  Then it shows the build's release and says that it runs the release it was installed with
```

```gherkin
Scenario: A compatible release is tagged
  Given an installed build
  When the maintainer tags a compatible release on the main branch
  Then within the bound the app updates document sets, the installed app runs that release
  And the release and update it runs can be read in the app
```

```gherkin
Scenario: A merge or a pre-release tag
  Given an installed build
  When a change is merged to the main branch, or a pre-release tag is pushed
  Then the installed app receives nothing new
```

```gherkin
Scenario: A release that needs a new install
  Given an installed build that cannot run the new release
  When that release is published
  Then the app shows a notice whose action opens the release page
```

### US-8: Ship the release without surprises (P2)

As the maintainer, I want to rehearse the release, verify what it published, and resume one that stopped part
way, so that a release never publishes the wrong thing or publishes it twice.

**Independent test:** Rehearse the release, run it, then rerun a release that was interrupted after its tag was
created.

```gherkin
Scenario: A rehearsal
  Given the revision selected for the first release
  When the maintainer rehearses the release
  Then no tag, release, update or store upload is created
  And the maintainer sees what a real release would publish
```

```gherkin
Scenario: Verifying a release
  Given a completed release
  When the maintainer checks it
  Then the revision, the tag and the outcome of each delivery can be read
  And an installed phone shows the same release
```

```gherkin
Scenario: Resuming after a partial failure
  Given a release that stopped after its tag was created and before every delivery finished
  When the maintainer runs it again
  Then the missing deliveries complete
  And there is still one tag, one release and one update for it, and at most one store release
```

## Requirements

Each requirement ends with its basis. An **owner decision** was settled by the product owner, in their own words
or by merging the document that states it. A **product request** was asked for by the product owner or follows
from the project's stated goal for the phone experience, and is not yet accepted. A **reported fact** is
behaviour of the Multica server read from its published source at one fixed version. A **proposal** is added by
this document and awaits the owner. Nothing here is accepted until the owner approves this document. FR-004 was
withdrawn while drafting, and its number is not reused.

**Who owns each detail.** Each step of the journey behaves as the document named for it below requires. This
document fixes only what the last column states; everything else is the owning document's.

| Step | Owning document | What this document fixes |
|---|---|---|
| First screen: Cloud or a self-hosted address | Requirements for the first screen | Cloud members must sign in; self-hosted opens one screen with one address field, with progress and recovery on it *(owner decision)*; shows the field FR-052 keeps |
| Sign in, sign in again, sign out | Requirements for sign-in and session recovery | FR-010, FR-040, FR-041, FR-043, FR-044; shows the field FR-052 keeps |
| Choose and switch workspace, the dated workspace list, an account with no workspace | Requirements for workspace selection and switching | FR-031, FR-032, FR-033 |
| Agents, their status, the dated copy, refresh on start and on return | Requirements for the agents screen and offline recovery | FR-020 to FR-026, FR-030, NFR-004 |
| Settings entry, the about screen, the release shown in the app, server change, diagnostics | Requirements for server changes and connection diagnostics | FR-045, FR-046, FR-047 |
| One active server, replacing it safely, text typed during a change | Requirements for one active environment and safe server replacement | FR-048 |
| Screens' shared look and accessibility | Requirements for the shared design system | FR-080, NFR-001, NFR-002, NFR-005 |
| Updates over the air, the upgrade notice | Requirements for app updates | FR-060 to FR-062 |
| Release preparation and delivery, upgrades that keep the state on the phone | Requirements for automated releases | FR-050 to FR-053, FR-070 to FR-075 |
| Requests, failures, manual refresh | [prd-003](prd-003-server-connection.md), [adr-004](adr-004-multica-client.md) | FR-002 |

FR-001, FR-003 and NFR-003 appear in no row and are owned by this document, as is FR-002, which the last row
lists because it states how prd-003 applies to this release.

**Scope of the release**

- **FR-001:** THE SYSTEM SHALL let a person go from a fresh install to the status of the agents of a workspace
  they chose, through connecting to a server, signing in and choosing a workspace. *(Basis: product request.)*
- **FR-002:** THE SYSTEM SHALL meet every requirement of [prd-003](prd-003-server-connection.md) for this
  release, except FR-042 to FR-053, FR-065 to FR-068, FR-076, FR-077 and FR-082, and the part of FR-063 that
  learns again what the server supports on a return to the foreground, none of which is part of its acceptance.
  While the app stays open, an agent's status therefore changes on screen only on a refresh, a start, or a return
  after the time away the design sets. With them excluded, prd-003 is read as follows for this release.
  *(Basis: owner decision for refresh only, by hand, on return and on start; proposal for excluding the
  re-read on a return to the foreground and for the reading list that follows from it.)*
  - FR-078 applies at all times, since no live-connection state exists.
  - NFR-003 and its SC-007 leave out the change of live-connection state.
  - SC-011 opens "with no live connection" in place of "with live updates stopped".
  - FR-081 does not apply. With no re-read on a return to the foreground, a run re-reads a server it learned
    from before only after a change away from it and back; what is kept from the earlier server in that case is
    the server replacement document's.
  - FR-006 does not apply to a screen that shows a dated copy loaded in an earlier run of the app; FR-024 states
    what such a screen shows when a request fails.
- **FR-003:** THE SYSTEM SHALL keep no live connection to the server and show no live-update state on any screen
  of this release. *(Basis: owner decision, as FR-002.)*

**Signing in**

- **FR-010:** THE SYSTEM SHALL let a person sign in to the chosen server in two ways: with a code the server
  emails them, or by pasting a personal access token. *(Basis: owner decision.)*

**The agents and their dated copy**

- **FR-020:** THE SYSTEM SHALL show, in words, on every screen that shows workspace or agent data loaded from the
  server, the time of the last successful load of that data. The diagnostics view and the about screen are not
  covered: they show their own times or none. The form of the time is the agents screen document's. *(Basis:
  product request.)*
- **FR-021:** WHEN the app is opened without a connection, for a workspace whose agents it has loaded before,
  THE SYSTEM SHALL show the agents it last loaded for that workspace, with the time of FR-020. *(Basis: product
  request.)*
- **FR-022:** IF the app cannot learn what the server supports when it starts, THEN THE SYSTEM SHALL still show
  the dated copy of FR-021, with the failure prd-003 FR-032 requires shown beside it, not in its place.
  *(Basis: proposal.)*
- **FR-023:** WHEN the app returns to the foreground after longer than the time away the design sets, with a
  workspace open, THE SYSTEM SHALL load the visible screen again without being asked, and keep what is on screen
  until the reply replaces it. *(Basis: product request; the time away is left to the design.)*
- **FR-024:** IF a refresh fails on a screen that shows a dated copy, whether loaded in this run of the app or
  an earlier one, THEN THE SYSTEM SHALL keep the copy readable with its time, and show the failure and its next
  step beside it as prd-003 FR-062 does; prd-003 FR-006 does not apply to such a screen. *(Basis: product
  request.)*
- **FR-025:** WHEN a refresh succeeds after a failed one, THE SYSTEM SHALL show the new data and remove the
  failure. *(Basis: proposal.)*
- **FR-026:** WHEN the app starts with a connection and a workspace chosen, THE SYSTEM SHALL show the dated copy
  of that workspace's agents, if one exists, and load them again without being asked. *(Basis: product
  request.)*
- **FR-030:** THE SYSTEM SHALL tell, in words, for each agent of the chosen workspace, whether it is working,
  idle, failed or offline; an agent the server reports in error is shown as failed. An agent whose status is a
  server value the app knows and that is none of the four, at the server version read only blocked, is shown in
  words as its own state, never folded into one of the four. A value the app does not know is shown as prd-003
  FR-034 states, with a neutral label. The rest of the mapping is the agents screen document's. *(Basis:
  proposal; reported fact: the server records five agent statuses, idle, working, blocked, error and offline, and
  its later versions up to the one read have not changed that set.)*

**Workspaces**

- **FR-031:** WHEN the person switches workspace, THE SYSTEM SHALL show no data of the previous workspace on any
  screen of the newly chosen one. *(Basis: proposal.)*
- **FR-032:** WHILE the phone has no connection, THE SYSTEM SHALL let the person switch workspace from the
  workspace list it last loaded, with the time of FR-020. *(Basis: proposal.)*
- **FR-033:** IF the signed-in account has no workspace on the server, THEN THE SYSTEM SHALL say so, and offer to
  load the list again, to sign out and to change server. *(Basis: proposal.)*

**Settings, signing out and the about screen**

- **FR-040:** WHEN the person signs out, THE SYSTEM SHALL remove from the phone the credential, the agents data it
  kept and the last-used workspace, and keep the server address. *(Basis: owner decision. Reported facts: the
  session token from signing in by code cannot be withdrawn on the server, whose sign-out clears only a browser's
  cookies and which checks such a token by its signature and expiry alone; a personal access token, by contrast,
  can be withdrawn, and is refused afterwards. Which credential the phone keeps after signing in by code is the
  design's.)*
- **FR-043:** WHERE the server can withdraw the credential the phone holds, THE SYSTEM SHALL also withdraw it on
  the server when the person signs out. This covers a personal access token the person pasted (FR-010). Design
  note: if the design keeps a token after signing in by code, that token is covered too. *(Basis: proposal;
  reported fact: a personal access token can be withdrawn, and is refused afterwards.)*
- **FR-044:** IF the withdrawal of FR-043 is not confirmed, because the server cannot be reached, takes too long,
  answers with an unknown outcome or refuses it, THEN THE SYSTEM SHALL still complete the sign-out on the phone,
  and tell the person that the credential may still be valid on the server until it expires or is withdrawn, and
  that they can withdraw it from another client where they are signed in. A refusal because the credential is no
  longer valid counts as confirmed, and the person is not told it may still be valid. *(Basis: proposal.)*
- **FR-041:** WHEN the person asks to sign out, THE SYSTEM SHALL ask them to confirm before signing out.
  *(Basis: proposal: signing out cannot be undone, and signing in again costs a new code, or a new
  token.)*
- **FR-045:** THE SYSTEM SHALL offer, from one settings entry, the about screen, the diagnostics view, signing
  out and changing server. *(Basis: proposal.)*
- **FR-046:** THE SYSTEM SHALL state on the about screen that selectrica is an independent client, not affiliated
  with Multica. *(Basis: owner decision.)*
- **FR-047:** THE SYSTEM SHALL show on the about screen the installed release version and the identifier of the
  update it runs, or, before any update has been applied, that it runs the release it was installed with. The
  diagnostics view keeps what prd-003 requires of it, unchanged. *(Basis: owner decision for the about screen;
  product request for what is shown; proposal for the state before any update.)*
- **FR-048:** IF a change of server fails or is cancelled before the person has signed in to the new server,
  THEN THE SYSTEM SHALL keep the person signed in to the previous server, on the same workspace, with its data
  readable and refreshable. The change completes only when the person has signed in to the new server, and
  prd-003 FR-071 applies from that moment. *(Basis: proposal.)*

**Upgrades keep the state on the phone**

- **FR-050:** WHEN an update over the air is applied to an installed app with a person signed in, THE SYSTEM SHALL
  keep the person signed in, on the same server and the same workspace. *(Basis: owner decision.)*
- **FR-051:** WHEN a new build is installed over an installed app from the same delivery path, with a person
  signed in, THE SYSTEM SHALL keep the person signed in, on the same server and the same workspace.
  *(Basis: owner decision; proposal for limiting it to the same delivery path, since the phone installs one build
  over another only when their signing matches.)*
- **FR-052:** WHEN the app is upgraded by either path of FR-050 and FR-051, THE SYSTEM SHALL keep a server address
  typed on the first screen and not submitted, and an email typed on the sign-in screen, whether or not a code
  was asked for it, and show each on its screen again. A sign-in code need not be kept; whether the sign-in screen
  offers to enter the code already sent is the sign-in document's. *(Basis: owner decision that unsent text is
  kept; proposal for the screens and fields it covers.)*
- **FR-053:** WHEN the phone ends the app, or the person closes it by swiping it away, THE SYSTEM SHALL keep the
  text FR-052 names, and show it on its screen again when the app is opened. *(Basis: proposal: installing a new
  build ends the running app, so FR-052 already needs the text kept across an end.)*

**Updates over the air**

- **FR-060:** THE SYSTEM SHALL publish an update over the air only for a semantic-version tag on a commit of the
  main branch, and never for a merge or a pre-release tag. *(Basis: owner decision.)*
- **FR-061:** WHEN a compatible release is published, THE SYSTEM SHALL have every installed build that can
  run it switch to it without a new install, within the bound the app updates document sets for checking and
  applying an update. *(Basis: product request.)*
- **FR-062:** IF an installed build cannot run a published release because it needs a new install, THEN THE
  SYSTEM SHALL show a notice whose action opens the release page. *(Basis: owner decision.)*

**Releasing**

- **FR-070:** THE SYSTEM SHALL let the maintainer rehearse the release of a selected revision, showing what it
  would publish, without creating a tag, a release, an update or a store upload. *(Basis: product request.)*
- **FR-071:** WHEN a release completes, THE SYSTEM SHALL let the maintainer read its revision, its tag, and the
  outcome of each delivery: the update over the air and, where one was made, the store upload. *(Basis: product
  request.)*
- **FR-072:** IF a release stops after part of its publication, THEN THE SYSTEM SHALL let the maintainer run it
  again so that it completes the rest, leaving one tag, one release and one update for that release, and at most
  one store release. *(Basis: product request.)*
- **FR-073:** THE SYSTEM SHALL deliver every build it uploads to the store to the store's internal testing track
  without a manual upload, and SHALL promote none beyond that track. *(Basis: owner decision.)*
- **FR-074:** IF a release check, a version check or a store upload fails, THEN THE SYSTEM SHALL stop before
  publishing anything that depends on it, and tell the maintainer which step failed and what to do next.
  *(Basis: product request.)*
- **FR-075:** THE SYSTEM SHALL upload a build to the store for the first release, which no phone has installed
  yet, and for a later release
  [NEEDS CLARIFICATION: G09, left to the release decision record: does every later release upload a build, or
  only one that needs a new install? No recommendation: uploading every release keeps the store build current at
  the cost of a store release each time; uploading only on a new install leaves the store build behind the updates
  over the air.].
  *(Basis: owner decision that the automated release publishes to the store; proposal that the first release
  uploads, since there is no installed build to update.)*

**Design system**

- **FR-080:** THE SYSTEM SHALL build every screen of this release from the shared design system. *(Basis: product
  request.)*

**Qualities**

- **NFR-001:** THE SYSTEM SHALL let a person complete the journey of FR-001, read each agent's status and the
  time of FR-020, and refresh a screen by hand, with the phone's screen reader on. *(Basis: proposal.)*
- **NFR-002:** THE SYSTEM SHALL give every touch target of the journey at least the phone platform's minimum
  size. *(Basis: proposal, extending prd-003 NFR-005 to every control.)*
- **NFR-003:** THE SYSTEM SHALL meet every requirement of this document against Multica Cloud and against a
  self-hosted server of a release inside the supported range the owner set. *(Basis: owner decision for the
  range; proposal for verifying against one self-hosted release.)*
- **NFR-004:** WHEN the app is opened with a dated copy on the phone, THE SYSTEM SHALL show it without waiting for
  the server. *(Basis: product request.)*
- **NFR-005:** THE SYSTEM SHALL show every agent status word and the time of FR-020 in full at the phone's largest
  text size. *(Basis: proposal.)*

## Edge Cases

- **Signing in without mail on a self-hosted server.** The pasted token is a second kind of credential, made by a
  person already signed in elsewhere, so it adds no first way in (FR-010). A member of a self-hosted server with no
  mail set up, who does not run that server, needs its operator's help to sign in: the operator sets up mail,
  passes the code on by hand within its 10 minutes, or sets up another way to sign in elsewhere, such as Google,
  from which they can make a token to paste. This is a known limit. *(Reported facts: such a server prints the
  code to its standard output, and the code expires after 10 minutes; the server offers Google sign-in once its
  operator sets it up; a personal access token is created only by a person who is already signed in, and the
  command-line client gets its own token that way, after signing in through a browser.)*
- **A pasted token bound to one workspace.** The workspace list shows only that workspace, and never a workspace
  the token cannot read (FR-031, FR-032). How it is shown is the workspace selection document's.
- **A move from a locally installed build to the store's build.** The phone installs one over the other only if
  their signing matches, which the release decision record settles. Until it does, such a move counts as a first
  install, not as an upgrade under FR-051.
- **Uninstalling and installing again.** The phone does not keep the stored credential across an uninstall, so
  this is a first install, not an upgrade.
- **Text typed during a server change.** A signed-in person who has typed a new server's address and not
  submitted it is in the middle of a server change; what an upgrade or an end does to that text is the server
  replacement document's, not FR-052's.
- **A server older or newer than the supported range.** The app still runs under the capability rules of
  prd-003, unverified; it never refuses a server by its version (prd-003 FR-031).
- **A server value for an agent status the app does not know.** The agent is shown with a neutral label
  (prd-003 FR-034), and the screen does not fail.
- **The team upgrades its server while the app is open.** With FR-063's return-to-the-foreground part excluded,
  a newly declared feature becomes available the next time the app starts.
- **The copy belongs to a workspace that was removed while the phone was offline.** The dated copy shows until a
  refresh succeeds; what happens then is the workspace selection document's.
- **A refresh is asked for during a stated wait after too many requests.** It is not sent, as prd-003 FR-083
  states.

## Key Entities

- **Journey:** the path from a fresh install to the status of a workspace's agents: connect, sign in, choose a
  workspace, see the agents.
- **Dated copy:** what the app last loaded from the server and keeps on the phone, shown with the time of its last
  successful load.
- **Refresh:** loading a screen again, by hand (prd-003 FR-078), on return to the app (FR-023) or when the app
  starts (FR-026).
- **Agent status:** working, idle, failed or offline, as the person reads it, or a state of its own for a server
  value outside these four (FR-030).
- **Upgrade:** an update over the air, or a new build installed over the old one from the same delivery path, the
  limit FR-051 proposes. A reinstall after an uninstall is not one.
- **Release:** one tagged version of selectrica, its update over the air and, where one is uploaded, its store
  build.
- **Rehearsal:** a run of the release that shows what it would publish and publishes nothing.
- **The system:** the app on the phone, and, for FR-060 to FR-075, the process that publishes it.

## Success Criteria

- **SC-001:** On a fresh install, a tester reaches the agents of a chosen workspace with no help outside the app
  other than reading the sign-in code, once against Multica Cloud and once against a self-hosted server inside the
  supported range.
- **SC-002:** With agents loaded and the network then turned off, reopening the app shows the same agents and the
  time they were loaded, in words; after the network returns, a refresh by hand, a return to the app after longer
  than the time away the design sets, and a fresh start of the app each replace them and update that time.
- **SC-003:** During a whole pass of the journey, the phone opens no live connection to the server, and no screen
  shows a live-update state.
- **SC-004:** In each of two upgrade checks, one over the air and one by a new build from the same delivery path,
  a signed-in tester with a workspace chosen finds the same session, server and workspace after the upgrade.
- **SC-005:** After a rehearsal, the number of tags, releases, updates and store releases is the same as before it.
- **SC-006:** A release interrupted after each of its publication steps in turn and then run again ends with
  exactly one tag, one release and one update for that version, and at most one store release.
- **SC-007:** On a build that has received no update, the app shows its release and says it runs the release it
  was installed with; after a compatible release is tagged, the installed build runs it without a new install
  within the bound the app updates document sets, and the release and update identifier the app shows (FR-047)
  match the published ones.
- **SC-008:** A merge to the main branch and a pre-release tag each publish nothing.
- **SC-009:** In a pass with the phone's screen reader on, the tester completes the journey, hears each agent's
  status word and the time of the dated copy, and refreshes the agents screen by hand.
- **SC-010:** Offline, switching from a loaded workspace to one never loaded, from the dated workspace list, shows
  no agent of the previous workspace (FR-031, FR-032).
- **SC-011:** After asking to sign out and cancelling, the tester is still signed in; after confirming, the app
  asks to sign in and names the same server, and no agents data or last-used workspace from before is kept.
- **SC-012:** prd-003's SC-001 to SC-004, SC-006 to SC-008, SC-011 and SC-013 pass for the screens of this
  release, read as FR-002 states and without SC-013's clauses on FR-081 and FR-082; its SC-005, SC-009, SC-010
  and SC-012 are not part of this release's acceptance.
- **SC-013:** In each of the two upgrade paths, a server address typed on the first screen and not submitted, and
  an email typed on the sign-in screen, with or without a code asked, are shown on their screens again after the
  upgrade.
- **SC-014:** After the phone ends the app, and after the tester swipes it away, the text of SC-013 is shown on
  its screen again when the app is opened.
- **SC-015:** The about screen, reached from settings, states that selectrica is an independent client, not
  affiliated with Multica.
- **SC-016:** On an installed build that cannot run a newly published release, the app shows the notice, and its
  action opens that release's page.
- **SC-017:** After a release, the revision, tag and delivery outcomes the maintainer reads match the tag on the
  main branch, the published update and, where one was uploaded, the build on the store's internal testing track,
  which is promoted no further.
- **SC-018:** With agents loaded in an earlier run, reopening the app with the server unreachable and refreshing
  keeps the agents and their time on screen with the failure beside them; a later successful refresh shows the new
  agents and no failure.
- **SC-019:** A start offline, with a dated copy on the phone and nothing learned about what the server
  supports, shows the copy with the failure beside it.
- **SC-020:** A change to a second server that cannot be reached, and one cancelled on the second server's sign-in
  screen, each leave the tester signed in to the first server, on the same workspace, able to refresh its agents.
- **SC-021:** An account with no workspace on the server sees that it has none, with the three ways forward of
  FR-033.
- **SC-022:** A release whose check, version check or store upload is made to fail publishes nothing that depends
  on it, names the failed step, and tells the maintainer what to do next.
- **SC-023:** Every touch target of the journey measures at least the platform minimum, and at the largest text
  size every agent status word and load time shows in full.
- **SC-024:** After the first release, its build is on the store's internal testing track, and installing it from
  there on a phone with no earlier build gives the release that was tagged.
- **SC-025:** An agent the server reports as blocked, live or in a recorded server reply, is shown in words as its
  own state, not as working, idle, failed or offline; an agent reported in error is shown as failed, and a status
  the app does not know gets the neutral label of prd-003 FR-034.
- **SC-026:** Signing out with a credential the server can withdraw withdraws it, so the server refuses it
  afterwards; signing out with the server unreachable, and with the withdrawal request timing out, each complete on
  the phone and say the credential may still be valid on the server and where to withdraw it; signing out while
  the server refuses the credential as no longer valid completes on the phone and does not say it may still be
  valid.
- **SC-027:** On a fresh install, a tester signs in once with an emailed code and once by pasting a personal
  access token made in another client where they are signed in, and each time reaches the agents of a chosen
  workspace.

## Assumptions

- prd-003 and adr-004 are accepted: the owner merged both, although their status lines have not yet been updated.
  This document uses them as they stand and amends neither.
- Before the first release, the maintainer sets up what only they can: the project for updates over the air and
  its access token, the store developer account, and the app's permanent package name. The release cannot be
  published until they exist.
- A test account and a self-hosted server inside the supported range are available for the device checks of
  SC-001 to SC-004, SC-007, SC-013 and SC-014; none has been supplied yet. SC-025 needs an agent reported as
  blocked, which a recorded server reply may supply instead, since when the server sets that status has not been
  read. SC-026 and SC-027 need a personal access token, which the tester makes in another client where they are
  signed in.
- Whether a release waits for the project's test checks before publishing is an open decision of the automated
  releases document, and this document takes its answer.
- FR-045, FR-080 and the Edge Case "A pasted token bound to one workspace" are checked by the success criteria of
  their owning documents, which count for this release.
- No user has tried these screens. That a dated copy is what a person needs offline, and that the four status
  words answer "is my agent working?", are untested.

## Open Questions

- **FR-075:** G09, for the release decision record. Does every later release upload a build to the store, or only
  one that needs a new install?

## References

- [AGENTS.md](../../AGENTS.md#the-goal-the-experience-on-a-phone) - Source: The goal for the experience on a
  phone that this release serves
- [prd-003](prd-003-server-connection.md) - Source: The behaviour every screen inherits when it reaches the server;
  this document limits which of its requirements this release is accepted against
- [adr-004](adr-004-multica-client.md) - Source: How the client reaches the server, including the time limits the
  screens of this release meet
- The requirements for the first screen - Leads to: Connecting to Cloud or a self-hosted server
- The requirements for app updates - Leads to: When the app checks for, applies and announces an update
- The requirements for sign-in and session recovery - Leads to: Signing in, signing in again and signing out
- The requirements for workspace selection and switching - Leads to: Choosing and switching a workspace, offline
  included
- The requirements for the agents screen and offline recovery - Leads to: Agent status, the dated copy and
  refresh on start and on return
- The requirements for server changes and connection diagnostics - Leads to: The settings entry, the about screen,
  changing server and the diagnostics view
- The requirements for one active environment and safe server replacement - Leads to: What is shown and kept when
  the server changes
- The requirements for the shared design system - Leads to: The look and accessibility every screen shares
- The requirements for automated releases, and the decision record that answers them - Leads to: Rehearsal,
  publication, store delivery, recovery and how an upgrade keeps the state on the phone
