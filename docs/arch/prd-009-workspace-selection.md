---
name: "prd-009-workspace-selection"
description: "Workspace selection and switching for the first release: a signed-in person with no, one or several workspaces reaches the agents of the right one, reopens the app on the workspace they last chose, switches without losing their place, and is told plainly, and taken back to Agents, when a workspace is no longer available to them."
type: "prd"
status: "draft"
---

# Workspace Selection and Switching

## Problem

A Multica account can belong to no workspace, to one, or to several, and the agents a person wants to check
always belong to one of them. On a phone, the person opening the app wants to land on the workspace they care
about without being asked again each time, to move to another workspace in a tap or two, and to trust that the
agents on screen belong to the workspace named above them. Access to a workspace can also end while the phone
is in a pocket: an admin removes the person, or the person leaves from another client. The app learns of it only
the next time it reaches the server, and must then say so in plain words instead of showing an error the person
cannot act on or a copy of a workspace they can no longer reach.

prd-007 fixes the release around this step. It states that an account with no workspace is told so and offered
a way forward, that a switch never mixes two workspaces' data, that a switch works offline from the dated list,
that the last-used workspace is kept on the phone across upgrades and removed at sign-out, and that what happens
when a workspace was removed while the phone was offline is this document's. This document fixes the rest of the
step: which workspace opens, how the list looks and behaves, what is remembered, and what the person sees when
access ends.

## Goals

- A person with one workspace reaches its agents after signing in without being asked to choose.
- A person with several workspaces chooses one once, and every later opening of the app starts on it.
- A person moves from the agents of one workspace to those of another in two taps, online or offline.
- A person who lost access to the workspace they were reading is told which workspace it was, in words, and is
  back on the agents of a workspace they can reach, or on a clear next step when none is left.
- A failed or offline load never takes a workspace away from the person; only the server's answer that the
  workspace is no longer theirs does.

## Non-Goals

- **Creating a workspace.** Creating one changes data on the server, which prd-007's non-goal "Acting on agents
  or issues from the phone" rules out for this release. The screen for an account with no workspace may say in
  words that a workspace is created or joined in another Multica client, and offers no action for it.
- **Pending invitations, and accepting or declining them.** Accepting or declining changes data on the server, so
  neither is offered. This release shows no invitations at all, not even as a read-only list pointing to another
  client: a list the person cannot act on is half a feature. A workspace the person joins in another client appears
  in the list the next time the app loads it, like any other workspace. *(Basis: proposal.)*
- **Share links.** Joining a workspace through a share link changes data on the server, so the app neither opens
  nor accepts one.
- **Behaviour specific to guests.** This release has no behaviour of its own for a person who is a guest in a
  workspace, and is not accepted against a guest account. The list shows the workspaces the server returns, as
  FR-010 states. *(Basis: proposal.)*
- **Pinning.** The app does not set or clear pins. The list keeps the order the server sends (FR-010).
- **Leaving a workspace from the phone.** Leaving changes data on the server. A person who leaves from another
  client meets this document's lost access on their next load.
- **Notifications.** The release has none, so there is nothing to show per workspace or across workspaces.
- **The live notice of removal.** The app is not told of a removal as it happens. Removal is found only on a load,
  as this document states, since prd-007 FR-003 keeps no live connection in this release.

## User Stories

### US-1: Land on my only workspace (P1)

As a member of exactly one workspace, I want the app to open it as soon as I sign in, so that I reach my agents
without a choice that has only one answer.

**Independent test:** Sign in with an account that belongs to one workspace, then reopen the app.

```gherkin
Scenario: Signing in with one workspace
  Given an account that belongs to the workspace "Atlas" only
  When the person signs in
  Then the app shows the agents of "Atlas"
  And the screen names "Atlas" as the workspace shown
  And the person was never asked to choose a workspace
```

```gherkin
Scenario: A pasted token bound to one workspace
  Given an account in the workspaces "Atlas" and "Borealis"
  And a personal access token that can read "Atlas" only
  When the person signs in by pasting that token
  Then the app shows the agents of "Atlas"
  And "Borealis" appears nowhere in the app
```

```gherkin
Scenario: Reopening offline after the app chose for the person
  Given a person whose only workspace "Atlas" the app opened after sign-in, with its agents loaded at 09:10
  And the phone has no connection
  When the person closes the app and opens it again
  Then the app shows the agents of "Atlas" loaded at 09:10, with that time
```

### US-2: Choose among several workspaces once (P1)

As a member of several workspaces, I want to choose which one to open the first time, and then be taken straight
to it, so that the app never guesses for me and never asks me twice.

**Independent test:** Sign in with an account in three workspaces, choose the second, then close and reopen the
app, once online and once offline.

```gherkin
Scenario: The first choice after signing in
  Given an account in the workspaces "Atlas", "Borealis" and "Cirrus", in that order from the server
  When the person signs in
  Then the app lists "Atlas", "Borealis" and "Cirrus" in that order
  And it shows no agents until the person chooses
```

```gherkin
Scenario: Choosing a workspace
  Given the workspace list after signing in
  When the person chooses "Borealis"
  Then the app shows the agents of "Borealis"
  And the screen names "Borealis" as the workspace shown
```

```gherkin
Scenario: Counterexample: the app does not pick for the person
  Given an account in several workspaces and no workspace chosen yet
  When the person signs in
  Then no workspace's agents are shown before the person chooses one
```

```gherkin
Scenario: Closing the app before choosing
  Given a person who signed in, saw the list of "Atlas", "Borealis" and "Cirrus" at 09:00 and closed the app
  When the person opens the app again, once with a connection and once without
  Then the app shows the list loaded at 09:00, with that time, and no workspace's agents
  And with a connection it loads the list again without being asked
  And the person can choose a workspace from the list in both cases
```

```gherkin
Scenario: Going back from the list with nothing chosen
  Given a person on the workspace list who has not chosen a workspace
  When the person uses the phone's back action
  Then the app closes as it does from its first screen
  And no workspace's agents are shown
```

```gherkin
Scenario: Two workspaces with the same name
  Given an account in two workspaces both named "Atlas", with the slugs "atlas" and "atlas-labs"
  When the person opens the workspace list
  Then each "Atlas" shows its slug beside its name
  And after choosing one, the agents screen shows the same slug beside the name
```

### US-3: Be told my account has no workspace (P1)

As a person whose account belongs to no workspace on this server, I want to be told so, and what I can do, so
that I am not left on an empty screen wondering whether the app failed.

**Independent test:** Sign in with an account that belongs to no workspace, once with a connection and once
after losing it.

```gherkin
Scenario: No workspace on the server
  Given an account that belongs to no workspace on the server
  When the person signs in
  Then the app says the account has no workspace on this server
  And it says that a workspace is created or joined in another Multica client
  And it offers to load the list again, to sign out and to change server
  And it does not say that anything failed
```

```gherkin
Scenario: A workspace appears later
  Given a person shown that their account has no workspace
  And the person has since joined "Atlas" in another client
  When the person loads the list again
  Then the app shows the agents of "Atlas"
```

```gherkin
Scenario: Counterexample: a failed load is not an empty account
  Given a person who has just signed in
  And the phone loses its connection before the workspace list loads
  When the load fails
  Then the app says the server cannot be reached and offers to try again
  And it does not say the account has no workspace
```

```gherkin
Scenario: A start offline with no list kept
  Given a person whose first load of the workspace list after sign-in failed, and who closed the app
  And the phone has no connection
  When the person opens the app again
  Then the app says the server cannot be reached, offers to try again and offers the settings entry
  And it does not say the account has no workspace
```

### US-4: Reopen the app on the workspace I chose (P1)

As a member of several workspaces, I want the app to open on the workspace I last chose, even offline, so that
opening the app costs me no taps.

**Independent test:** Choose "Borealis", close the app, reopen it offline, then reopen it online.

```gherkin
Scenario: Reopening offline
  Given a person who chose "Borealis" and loaded its agents at 09:10
  And the phone has no connection
  When the person opens the app at 09:40
  Then the app shows the agents of "Borealis" loaded at 09:10, with that time
  And it does not ask the person to choose a workspace
```

```gherkin
Scenario: Reopening online
  Given a person who chose "Borealis"
  When the person opens the app with a connection
  Then the app shows the agents of "Borealis" at once
  And it loads the workspace list again without being asked
```

```gherkin
Scenario: Signing out forgets the choice
  Given a person who chose "Borealis" and signed out
  When the person signs in again with the same account
  Then the app treats the person as having chosen no workspace
```

### US-5: Switch workspace and get back to Agents (P2)

As a member of several workspaces, I want to switch from one workspace's agents to another's in two taps, and to
back out without changing anything, so that moving between teams is as quick as glancing at either.

**Independent test:** From the agents of "Atlas", open the workspace list, back out, then open it again and
choose "Borealis"; repeat the switch offline.

```gherkin
Scenario: Switching workspace
  Given a person reading the agents of "Atlas"
  When the person opens the workspace list and chooses "Borealis"
  Then the app shows the agents of "Borealis"
  And the screen names "Borealis" as the workspace shown
  And the next opening of the app starts on "Borealis"
```

```gherkin
Scenario: Backing out of the list
  Given a person reading the agents of "Atlas"
  When the person opens the workspace list and leaves it without choosing
  Then the app shows the agents of "Atlas" as they were
```

```gherkin
Scenario: Choosing the workspace already shown
  Given a person reading the agents of "Atlas"
  When the person opens the workspace list and chooses "Atlas"
  Then the app shows the agents of "Atlas" as they were
```

```gherkin
Scenario: The list shows where the person is
  Given a person reading the agents of "Atlas"
  When the person opens the workspace list
  Then "Atlas" is marked, in words, as the workspace shown
  And the list says in words when it was loaded
```

```gherkin
Scenario: Switching offline from the dated list
  Given a person who loaded the workspace list at 08:00
  And the phone has no connection
  When the person opens the list and chooses "Borealis"
  Then the app shows the agents of "Borealis", or says the server cannot be reached if they were never loaded
  And the next opening of the app starts on "Borealis"
```

### US-6: Learn that I lost access to a workspace (P2)

As a member who was removed from a workspace, or who left it from another client, I want the app to tell me which
workspace I can no longer reach and take me back to the agents of one I can, so that I am never stuck on a
workspace that is gone.

**Independent test:** In an account with the workspaces "Atlas" and "Borealis", choose "Borealis", have an admin
remove the account from it, then refresh, reopen the app, and return to it after the time away, each from a fresh
setup; repeat with "Borealis" as the only workspace, and with three workspaces.

```gherkin
Scenario: The chosen workspace is gone on refresh, one workspace remains
  Given a person reading the agents of "Borealis", who also belongs to "Atlas"
  And the person has since been removed from "Borealis"
  When the person refreshes the agents screen
  Then the app says that "Borealis" is no longer available to them
  And it shows the agents of "Atlas"
  And "Borealis" is no longer in the workspace list
```

```gherkin
Scenario: The chosen workspace is gone on start, several remain
  Given a person who chose "Borealis" and also belongs to "Atlas" and "Cirrus"
  And the person has since left "Borealis" from another client
  When the person opens the app with a connection
  Then the app says that "Borealis" is no longer available to them
  And it lists "Atlas" and "Cirrus" for the person to choose
  And choosing one shows its agents
```

```gherkin
Scenario: The only workspace is gone
  Given a person whose only workspace was "Borealis"
  And the person has since been removed from it
  When the app next loads from the server
  Then the app says that "Borealis" is no longer available to them
  And it says the account has no workspace on this server, with the three ways forward
```

```gherkin
Scenario: Offline, nothing is taken away
  Given a person who was removed from "Borealis" while the phone was offline
  When the person opens the app with no connection
  Then the app shows the dated agents of "Borealis" with their time
  And it does not say that "Borealis" is unavailable
```

```gherkin
Scenario: Another workspace is gone
  Given a person reading the agents of "Atlas", who also belonged to "Borealis"
  And the person has since been removed from "Borealis"
  When the workspace list loads again
  Then "Borealis" is no longer in the list
  And the agents of "Atlas" stay on screen without any notice
```

```gherkin
Scenario: Counterexample: a refused credential is not lost access
  Given a person reading the agents of "Borealis"
  And the server now refuses the person's credential
  When the person refreshes
  Then the app asks the person to sign in again
  And it does not say that "Borealis" is unavailable
```

```gherkin
Scenario: Not found, but the workspace is still listed
  Given a person reading the agents of "Borealis"
  And the agents load is answered "not found" while the workspace list still contains "Borealis"
  When the person refreshes
  Then the agents of "Borealis" stay readable with their time
  And the screen says that "Borealis" was not found, although it is still in their list, and offers to try again
  And it does not say that "Borealis" is no longer available
```

```gherkin
Scenario: Not found, and the list cannot be checked
  Given a person reading the agents of "Borealis"
  And the agents load is answered "not found"
  When the connection drops before the workspace list loads again
  Then the agents of "Borealis" stay readable with their time
  And the screen says the server cannot be reached and offers to try again
  And it does not say that "Borealis" is no longer available
```

```gherkin
Scenario: Signing in again as another account
  Given a person reading the agents of "Borealis" as account A
  And the server refuses the credential, and the person signs in again as account B
  When sign-in completes
  Then nothing loaded for account A is shown
  And the app continues as after a first sign-in of account B
```

## Requirements

Each requirement ends with its basis, in prd-007's terms. An **owner decision** was settled by the product owner,
in their own words or by merging the document that states it. A **product request** was asked for by the product
owner or follows from the project's stated goal for the phone experience, and is not yet accepted. A **reported
fact** is behaviour of the Multica server read from its published source at commit
`be5fae261f61658f8b14e95e3c49c6b7b00f2d0c`. A **documented fact** is behaviour stated in Multica's public
documentation, which carries no version, as read on 2026-12-20; each one names its page and section, all of them
on the page "Workspaces" (multica.ai/docs/workspaces). A **proposal** is added by this document and awaits the
owner. Nothing here is accepted until the owner approves this document.

prd-007 FR-031, FR-032 and FR-033 apply as they stand, and this document does not restate them. The agents
screen's own behaviour across a switch is the agents screen document's.

**Which workspace opens**

- **FR-001:** WHEN sign-in completes and no workspace is chosen, THE SYSTEM SHALL load the list of the account's
  workspaces from the server. *(Basis: product request.)*
- **FR-002:** WHEN the workspace list loads with exactly one workspace and no workspace is chosen, THE SYSTEM SHALL
  choose that workspace and show its agents, without asking the person. *(Basis: proposal.)*
- **FR-003:** WHEN the workspace list loads with more than one workspace and no workspace is chosen, THE SYSTEM
  SHALL show the list and wait for the person to choose, showing no workspace's agents until they do. *(Basis:
  proposal; reported fact: the workspace endpoints expose no default or last-used workspace for an account.)*
- **FR-004:** WHEN the app starts with a workspace chosen, THE SYSTEM SHALL open the agents screen of that
  workspace without first waiting for the workspace list. *(Basis: product request.)*
- **FR-005:** WHILE no workspace is chosen and the workspace list holds at least one workspace, THE SYSTEM SHALL
  offer, beside the list, the settings entry of prd-007 FR-045. *(Basis: proposal: with nothing chosen there is no
  agents screen to reach settings from, and signing out or changing server must stay possible.)*
- **FR-006:** WHEN the app starts, or returns to the foreground after longer than the time away the design sets,
  while the person is signed in and no workspace is chosen, THE SYSTEM SHALL show what the last successful load of
  the workspace list returned, with the time of prd-007 FR-020: the list, or the screen of prd-007 FR-033 when it
  returned no workspace. With a connection, it SHALL also load the list again without being asked, and apply
  FR-002, FR-003 or prd-007 FR-033 to the reply. When no list is kept, it SHALL show the failure screen of FR-016,
  with its offer to try again and the settings entry, online or offline; with a connection, the load runs first,
  with the waiting state of prd-003 FR-004, and that screen shows if the load fails. *(Basis: proposal.)*
- **FR-007:** WHILE no workspace is chosen, THE SYSTEM SHALL let the person choose a workspace from the list it
  shows, whether that list was just loaded or is the dated list of FR-014, online or offline. *(Basis: proposal,
  extending prd-007 FR-032 to the first choice.)*
- **FR-008:** WHILE no workspace is chosen, THE SYSTEM SHALL treat the workspace list, the screen of prd-007
  FR-033 and the failure screen of FR-016 as the app's top screen, so that the phone's back action closes the app
  as it does from the first screen and shows no workspace's data. *(Basis: proposal.)*

**The workspace list**

- **FR-010:** THE SYSTEM SHALL show in the workspace list every workspace the server returns for the account, each
  by its name, in the order the server returns them. *(Basis: proposal; reported fact: a credential bound to one
  workspace receives only that workspace.)*
- **FR-011:** WHILE a workspace is chosen, THE SYSTEM SHALL mark it in the workspace list, in words, as the
  workspace shown. *(Basis: proposal.)*
- **FR-012:** THE SYSTEM SHALL let the person open the workspace list from the agents screen with one tap.
  *(Basis: product request.)*
- **FR-013:** THE SYSTEM SHALL name, on the agents screen, the workspace whose agents it shows. *(Basis: product
  request.)*
- **FR-014:** THE SYSTEM SHALL keep on the phone the workspace list it last loaded, dated with the time of
  prd-007 FR-020, until sign-out, a change of server or a successful load replaces it. *(Basis: proposal; needed by
  prd-007 FR-032, which switches offline from that list.)*
- **FR-015:** WHEN a load of the workspace list succeeds, THE SYSTEM SHALL show the names it returned, including a
  name changed on the server since the last load, in the list and on the agents screen. *(Basis: proposal.)*
- **FR-016:** IF no workspace list is kept on the phone since sign-in and a load of it fails, or cannot be sent for
  want of a connection, THEN THE SYSTEM SHALL
  show the failure and its next step as prd-003 FR-006 does, offer the settings entry of prd-007 FR-045 beside it,
  and not say that the account has no workspace. *(Basis: proposal.)*
- **FR-017:** WHERE the account has no workspace on the server, THE SYSTEM SHALL say, besides what prd-007 FR-033
  requires, that a workspace is created or joined in another Multica client, and offer no action to create or
  join one. *(Basis: owner decision that this release changes no data on the server, as prd-007's non-goal
  "Acting on agents or issues from the phone"; proposal for the wording.)*
- **FR-018:** THE SYSTEM SHALL tie the chosen workspace, the entries of the dated workspace list and every dated
  copy to the identifier the server gives the workspace, never to its name. A workspace with a new name is the same
  workspace; a workspace with an old name and a new identifier is a different one. *(Basis: proposal; reported
  fact: each workspace in the list carries an identifier, a name and a slug.)*
- **FR-019:** WHERE two workspaces in the list have the same name, THE SYSTEM SHALL show each one's slug beside its
  name, in the list, on the agents screen and in the notice of FR-044. Two names are the same when they match with
  letter case and spaces at either end ignored. For the notice of FR-044, the list that decides is the one the
  person last saw before the loss, which still held the lost workspace. *(Basis: proposal; reported facts: each
  workspace in the list carries a slug; names are not unique at any scope, neither on the server nor in one
  account's list, and may differ only in letter case; the server trims a name and accepts any name that is not
  empty, and any member allowed to update a workspace may rename it at any time; a slug is unique across the whole
  server, in lower case, and never changes after the workspace is created, so it always tells two equal names apart.)*

**Choosing and switching**

- **FR-020:** WHEN the person chooses a workspace in the list, THE SYSTEM SHALL show the agents screen of that
  workspace. *(Basis: product request.)*
- **FR-021:** WHEN the person chooses a workspace, or the app chooses one for them under FR-002 or FR-045, THE
  SYSTEM SHALL remember it on the phone at once, online or offline, so that the next start of the app opens it
  under FR-004. *(Basis: product request; owner decision that the last-used workspace is kept on the phone, as
  prd-007 FR-040, FR-050 and FR-051; proposal for remembering a choice the app made.)*
- **FR-022:** THE SYSTEM SHALL keep the chosen workspace on the phone only, and SHALL NOT send it to the server to
  be stored. *(Basis: owner decision, as prd-007 FR-040 and its non-goal "Acting on agents or issues from the
  phone"; documented fact, "Workspaces", section "Switch and leave": switching workspace changes only what the
  person is viewing.)*
- **FR-023:** WHEN the person leaves the workspace list without choosing, while a workspace is chosen, THE SYSTEM
  SHALL return to the agents screen of that workspace as it was. *(Basis: proposal.)*
- **FR-024:** WHEN the person chooses, in the list, the workspace already chosen, THE SYSTEM SHALL return to its
  agents screen as it was, without loading it again. *(Basis: proposal.)*

**Keeping the list current**

- **FR-030:** WHEN the app starts with a connection and a workspace chosen, THE SYSTEM SHALL load the workspace list
  again without being asked, alongside the agents load of prd-007 FR-026. *(Basis: proposal: a start is one of
  the moments when lost access must be found.)*
- **FR-031:** WHEN the app returns to the foreground after longer than the time away the design sets, with a
  workspace chosen, THE SYSTEM SHALL load the workspace list again without being asked, alongside the load of
  prd-007 FR-023. *(Basis: proposal, as FR-030.)*
- **FR-032:** WHEN the person asks the workspace list to load again, THE SYSTEM SHALL load it as prd-003 FR-078
  states. *(Basis: product request.)*

**Lost access**

- **FR-040:** THE SYSTEM SHALL conclude that a workspace is no longer available to the person only from a
  successful load of the workspace list that does not contain it. A failed load, a load that did not finish, a
  refusal of the credential and a failed load of anything else never take a workspace away. *(Basis: proposal;
  product request that a failed refresh never takes away what the person could already read, as prd-007.)*
- **FR-041:** IF a load scoped to the chosen workspace is answered "not found", or is refused because the credential
  cannot read that workspace, THEN THE SYSTEM SHALL load the workspace list again before telling the person
  anything about the workspace, and apply FR-040 to its result. *(Basis: proposal; reported facts: every request
  scoped to a workspace is answered "not found" once the person's membership has ended, whether they were removed or
  left, and the same answer is given for a workspace that does not exist; a credential bound to one workspace is
  refused on any other.)*
- **FR-042:** IF the workspace list loaded under FR-041 still contains the chosen workspace, THEN THE SYSTEM SHALL
  keep the workspace chosen and its dated copy readable, and show beside the copy, as prd-007 FR-024 places it,
  that the workspace was not found although it is still in the person's list, with an offer to try again, for
  example "'Borealis' was not found, although it is still in your list. Try again." This satisfies prd-003 FR-021,
  and SHALL NOT say that the workspace is not, or no longer, available, so that it never reads as the notice of
  FR-044. *(Basis: proposal: the person must tell a failure worth retrying from the loss of FR-044.)*
- **FR-043:** WHEN a successful load of the workspace list no longer contains a workspace, THE SYSTEM SHALL remove
  that workspace from the list and remove from the phone every dated copy kept for it. *(Basis: proposal.)*
- **FR-044:** WHEN a successful load of the workspace list no longer contains the chosen workspace, THE SYSTEM
  SHALL stop remembering it as chosen, and tell the person, in words and naming it, that the workspace is no longer
  available to them with the sign-in now in use. *(Basis: proposal; reported fact: the server answers the same way
  whether the person was removed, left, or the workspace no longer exists, and a credential bound to another
  workspace does not receive it, so the wording does not say which.)*
- **FR-045:** WHEN FR-044 applies and exactly one workspace remains in the list, THE SYSTEM SHALL choose it and
  show its agents, with the notice of FR-044 on that screen. *(Basis: proposal, as FR-002.)*
- **FR-046:** WHEN FR-044 applies and more than one workspace remains in the list, THE SYSTEM SHALL show the list
  with the notice of FR-044, wait for the person to choose, and then show the agents of the workspace chosen.
  *(Basis: proposal, as FR-003.)*
- **FR-047:** WHEN FR-044 applies and no workspace remains in the list, THE SYSTEM SHALL show the notice of FR-044
  together with the screen for an account with no workspace, as prd-007 FR-033 and FR-017 above state. *(Basis:
  proposal.)*
- **FR-048:** WHEN a successful load of the workspace list no longer contains a workspace that is not the chosen
  one, THE SYSTEM SHALL leave the screen the person is reading unchanged and show no notice. *(Basis: proposal: a
  workspace the person is not reading needs no interruption, and its absence from the list is visible.)*
- **FR-049:** WHEN the person dismisses the notice of FR-044, or leaves the screen it is shown on, THE SYSTEM SHALL
  NOT show it again for that loss. *(Basis: proposal.)*
- **FR-050:** IF the load of the workspace list made under FR-041 fails, THEN THE SYSTEM SHALL keep the workspace
  chosen and its dated copy readable, show beside the copy the failure of that list load with its next step, as
  prd-003 FR-056 states for its kind, and SHALL NOT say that the workspace is not, or no longer, available. *(Basis:
  proposal, as FR-040.)*
- **FR-051:** IF the person signs in again under prd-003 FR-016 to an account whose user identifier on the server
  differs from that of the account signed in before, THEN THE SYSTEM SHALL remove from the phone the chosen
  workspace, the dated workspace list and every dated copy of the previous account, and continue as after a first
  sign-in under FR-001. Accounts are compared by that identifier only, never by email address or name: the same
  identifier is the same account, and a new identifier for the same email address is another account. *(Basis:
  proposal: one account's workspaces must never be shown to another. Reported facts: the server's signed-in account
  request returns the account's identifier for a session or a personal access token, including a token bound to
  one workspace; the server assigns that identifier and never changes it; an account that is deleted and then
  signed in to again with the same email address is a new account, with a new identifier and no workspace.)*
- **FR-052:** IF, after a sign-in, the request for the user identifier of the account signed in fails, does not
  finish within its time limit, cannot be sent for want of a connection, or is answered with a problem on the
  server's side or a temporary inability to check the account, while the phone holds a chosen workspace, a dated
  workspace list or dated copies from before that sign-in, THEN THE SYSTEM SHALL hold them: show none of them, keep
  them on the phone, and continue as after a first sign-in under FR-001. The hold is silent: prd-003 FR-018's
  message for a server temporarily unable to check the account is shown only if the list load of FR-001 also fails
  that way, and otherwise the requests of FR-053 are made without telling the person. A refusal is not a reason to
  hold. A 401 asks the person to sign in again under prd-003 FR-016, except that a deleted account is told under
  prd-003 FR-017. A 403 is told under prd-003 FR-019. *(Basis:
  proposal: holding keeps an unconfirmed account from reading the previous account's data, without discarding that
  data on a failed request; the alternative, treating every such sign-in as another account, is simpler and loses
  the data at once. Reported facts: the signed-in account request is refused as unauthenticated for a missing,
  invalid, expired or revoked credential, a deleted account or a user that no longer exists; refused as forbidden
  for a disabled account, an account not admitted by the server, or a token whose scopes exclude this request;
  answered with a server problem when the account cannot be loaded; and answered as temporarily unavailable when
  the server cannot check the account.)*
- **FR-053:** WHEN a sign-in completes, THE SYSTEM SHALL request the user identifier of the account signed in and
  keep it on the phone. Until it is learned, THE SYSTEM SHALL request it again at each start of the app, at each
  return under FR-031, and after the next request to the server that succeeds. *(Basis: proposal: FR-051 can
  compare accounts only if the identifier of the account signed in before was kept.)*
- **FR-054:** WHEN the identifier requested under FR-053 is learned while data is held under FR-052, THE SYSTEM
  SHALL compare it with the identifier of the account signed in before: if they differ, FR-051 applies; if they
  match, the held data is shown again, and the chosen workspace is restored unless the person has chosen one since.
  WHEN a sign-in completes while the identifier of the account signed in before is unknown, THE SYSTEM SHALL remove
  that account's chosen workspace, dated workspace list and dated copies at once, as another account's, since its
  credential has been replaced and its identifier can never be learned to confirm it. Data still held from an
  earlier sign-in is removed with it. *(Basis: proposal.)*
- **FR-055:** WHEN the person signs out or changes server, THE SYSTEM SHALL remove from the phone every held item
  of FR-052 and the user identifier kept under FR-053, along with what prd-007 FR-040 or the server replacement
  document removes. *(Basis: proposal: held data is still the previous account's, and prd-007 FR-040 removes that
  at sign-out; the kept identifier serves only FR-051, which follows a sign-in again, not a sign-out.)*

**Qualities**

- **NFR-001:** THE SYSTEM SHALL have the phone's screen reader announce, for each workspace in the list, its name
  and, for the chosen one, that it is the workspace shown, and announce the notice of FR-044 when it appears.
  Wherever FR-019 shows a slug, the screen reader SHALL announce it with the name.
  *(Basis: proposal, extending prd-007 NFR-001 to this step.)*
- **NFR-002:** THE SYSTEM SHALL show every workspace name in full in the list and on the agents screen, wrapping
  it over more lines rather than cutting it, at every text size the phone offers. *(Basis: proposal: two
  workspaces whose names share a long beginning must stay distinguishable.)*
- **NFR-003:** THE SYSTEM SHALL let the person go from the agents screen of one workspace to the agents screen of
  another in two taps: one to open the list and one to choose. *(Basis: product request.)*
- **NFR-004:** THE SYSTEM SHALL tell the chosen workspace and lost access with text, never by colour, position or
  an icon alone. *(Basis: proposal, as prd-003 NFR-004.)*

## Edge Cases

- **A pasted token bound to one workspace.** The server returns only that workspace, so the person meets the
  one-workspace case of FR-002, and no other workspace of the account appears. Nothing in the list says it holds
  every workspace of the account. *(Reported fact: a personal access token tied to one workspace sees only that
  workspace.)*
- **Signing in again after the credential is refused.** With the same account, prd-003 FR-016 and FR-073 bring
  the person back to where they were, so the chosen workspace is kept and this is not a new sign-in under FR-001.
  If the new credential is a token bound to one workspace, the next list load holds only that workspace, and
  FR-043 to FR-047 apply to the others; the notice of FR-044 then speaks of the sign-in now in use. With another
  account, FR-051 applies. Which credentials the sign-in screen accepts when signing in again is the sign-in
  document's.
- **A workspace removed while the phone was offline.** Its dated copy stays readable until a load of the workspace
  list succeeds; FR-040 to FR-047 then apply, as prd-007's edge case of the same name hands to this document.
- **An offline switch to a workspace lost in the meantime.** The switch succeeds from the dated list (prd-007
  FR-032); the loss is found on the first successful load of the list once the connection returns.
- **The person rejoins a workspace they lost.** It reappears in the list on its next load like any other workspace,
  and nothing from before the loss is restored on the phone. *(Documented fact, "Workspaces", section "Switch and
  leave": a member who left needs a new invitation to return.)*
- **A workspace being deleted on the server.** It is either still in the list, and behaves as any other, or no
  longer in it, and FR-043 to FR-048 apply.
- **A server change.** The chosen workspace and the dated list belong to the server they were loaded from. What is
  kept for a return to that server is the server replacement document's. On the new server, the person starts with
  no workspace chosen. *(Basis: proposal.)*
- **A workspace deleted and another created with the same name.** The new one has a new identifier, so the old one
  is lost under FR-043 to FR-048 and the new one is a different workspace with no dated copy (FR-018).
- **The list changes order on the server.** The next successful load shows the new order (FR-010); the chosen
  workspace stays chosen.
- **A refusal for too many requests during the loads of FR-030, FR-031 or FR-041.** It is told as prd-003 states,
  and is a failed load under FR-040, so no workspace is taken away.

## Key Entities

- **Workspace:** a Multica workspace the account belongs to, known to the person by its name, and by its slug
  when two names are equal, and to the app by the identifier the server gives it.
- **Workspace list:** the workspaces the server returns for the account, in its order, dated with the time of its
  last successful load.
- **Chosen workspace:** the one workspace whose agents the app shows, remembered on the phone until the person
  chooses another, signs out, or loses access to it.
- **Lost access:** the state of a workspace that a successful load of the list no longer contains, whether the
  person was removed, left, or the workspace no longer exists.

## Success Criteria

- **SC-001:** After signing in with an account in one workspace, the tester reaches its agents with no tap between
  signing in and the agents screen.
- **SC-002:** After signing in with an account in three workspaces, the tester sees all three, in the server's
  order, and no agents until they choose; after choosing one, its agents show.
- **SC-003:** After choosing a workspace, closing the app and reopening it, once offline and once online, the
  tester lands on the agents of that workspace with no tap.
- **SC-004:** From the agents screen, the tester reaches the agents of another workspace in two taps, online and
  offline, and the next opening of the app starts on it.
- **SC-005:** Leaving the list without choosing, and choosing the workspace already shown, each leave the tester on
  the same agents screen, unchanged, with the same load time shown.
- **SC-006:** With the tester removed from the chosen workspace, a refresh, a start with a connection, and a return
  after longer than the time away the design sets each name the lost workspace in a notice and end on the agents of
  the one workspace left, on the list of those left when there are several, or on the no-workspace screen when
  none is left.
- **SC-007:** With the tester removed from the chosen workspace while offline, the app shows its dated agents and
  no notice until a load succeeds.
- **SC-008:** With the server's answers to the workspace list made to fail, time out or refuse the credential, no
  workspace is removed from the phone and no notice of lost access appears.
- **SC-009:** With the tester removed from a workspace they are not reading, the next load of the list drops it,
  and the screen being read shows no notice.
- **SC-010:** An account with no workspace sees that it has none, that a workspace is created or joined in another
  Multica client, and the three ways forward of prd-007 FR-033, with no action to create or join one; the phone's
  back action on that screen closes the app.
- **SC-011:** A sign-in that loses the connection before the list loads shows that the server cannot be reached,
  with a way to try again and the settings entry, and never that the account has no workspace; reopening the app
  after that, offline and online with the load made to fail, shows the same screen, and the phone's back action on
  it closes the app.
- **SC-012:** With a personal access token bound to one workspace, only that workspace appears anywhere in the app.
- **SC-013:** In a pass with the phone's screen reader on, the tester hears each workspace's name in the list,
  which one is shown, and the notice of lost access when it appears; with two workspaces of the same name, the
  tester hears each one's slug with its name in the list, on the agents screen and in the notice. With the phone's
  colour filters set to greyscale, and judging by text alone, never by position or an icon, the tester can still
  tell which workspace is shown and read the notice.
- **SC-014:** At the phone's largest text size, two workspaces whose names share their first 30 characters are each
  shown in full in the list and on the agents screen.
- **SC-015:** After choosing a workspace, signing out and signing in again, the app treats the tester as having
  chosen no workspace, and no request made by the app stored a workspace choice on the server. After signing out,
  and after changing to another server, the workspace list loaded before is not shown, offline included.
- **SC-016:** With an account in one workspace, after the app opened it at sign-in and loaded its agents, closing
  the app and reopening it offline shows those agents with their time. The same holds for the workspace the app
  chose after the tester lost access to the other of two workspaces (FR-045).
- **SC-017:** With an account in three workspaces, closing the app on the list before choosing and reopening it
  shows the dated list and no agents, online and offline; online, the list loads again; a workspace can be chosen
  in both cases; the phone's back action on that list closes the app. A return to the app after longer than the
  time away the design sets, with nothing chosen, behaves the same as that start. With an account whose last list
  load returned no workspace, a start offline shows the screen of prd-007 FR-033 with the time of that load, and a
  start online loads the list again.
- **SC-018:** With three workspaces and nothing chosen, the settings entry is offered beside the list, and signing
  out from it succeeds.
- **SC-019:** After the tester loses access to a workspace and the list loads without it, the lost workspace's
  agents cannot be reached offline from any screen; after the tester rejoins it, its agents show only once a load
  succeeds, with no copy from before the loss.
- **SC-020:** With the chosen workspace answered "not found" while still listed, its agents stay readable with
  their time, beside a failure that says it is still in the list and offers to try again, in words different from
  the notice of lost access; with the list reload made to fail instead, the failure of that reload is shown, and
  neither case says the workspace is unavailable.
- **SC-021:** After a workspace is renamed on the server, the next successful list load shows the new name in the
  list and on the agents screen, and the workspace stays chosen.
- **SC-022:** After dismissing the notice of lost access and reopening the app, the notice is not shown again.
- **SC-023:** Two workspaces with the same name each show their slug in the list and on the agents screen; a
  workspace deleted and recreated with the same name shows no agents of the old one, and, with the deleted one
  chosen, once its deletion has completed on the server, the next load treats it as lost. With the tester removed
  from the chosen one of two same-named workspaces, the notice of lost access shows its slug, although the new list
  holds only one workspace of that name.
- **SC-024:** Signing in again as another account after the credential is refused shows nothing loaded for the
  first account, and continues as a first sign-in; signing in again as the same account keeps the chosen workspace.
  Signing in as account A, deleting account A, and then signing in again with the same email address shows nothing
  of the old account. With the request that tells the account made to fail, to time out, or to answer with a
  server problem, nothing of the first account is shown; the request is made again at the next start, at the next
  return after the time away and after the next request that succeeds, and once it succeeds for the same account,
  the chosen workspace returns. With that request refused for the credential or the account, the app asks to sign
  in again or tells the refusal, and holds nothing.
- **SC-025:** Signing out, and changing server, while data is held after signing in again, each leave none of the
  held data on the phone, nor the kept user identifier. A first sign-in whose account request fails, followed by a
  refused credential and a sign-in again before that request ever succeeded, leaves nothing of the first sign-in's
  chosen workspace, workspace list or dated copies on the phone straight after that sign-in completes, offline
  included. Signing in as A, signing in again as B with B's account request made to fail, and then, after B's
  credential is refused, signing in as C before that request succeeds leaves nothing of A or of B on the phone
  straight after C's sign-in completes. A hold entered on a server unable to check the account shows no message
  while the workspace list loads; with the list load failing the same way, the server problem is told with an offer
  to try again.
- **SC-026:** With a workspace chosen, signing in again after a refused credential with a personal access token bound
  to another workspace ends with the chosen workspace treated as lost, and the notice speaks of the sign-in now in
  use.

## Assumptions

- prd-003 and prd-007 are accepted, and this document uses them as they stand.
- The reported facts were read from the server's published source at one commit and have not been observed against
  a running server of that version. These checks confirm them on the servers the release is verified against
  (prd-007 NFR-003):
  - a credential bound to one workspace receives only it: SC-012 and SC-026;
  - each listed workspace carries an identifier, a name and a slug: SC-021 and SC-023;
  - the list no longer holds a workspace once the person is removed: SC-009 and SC-019, which find the loss from
    the list alone;
  - "not found" once the person is removed: SC-006 confirms the outcome only, since a refusal of the scoped load,
    or the list reload of a start finding the loss first, gives the same result;
  - "not found" for a workspace that no longer exists: SC-023, with the deleted workspace chosen, confirms the
    outcome only, for the same reason;
  - a bound credential gets no access to another workspace: SC-026 confirms the outcome only, since a "not found"
    answer or a list that lacks the workspace gives the same result as the refusal the server is reported to send;
  - identical names in one account's list: SC-023;
  - the signed-in account request returns the account's identifier, the same one at each sign-in: SC-024 (same
    account kept, another account removed), and SC-026 for a token bound to one workspace, which keeps the account
    (outcome only);
  - the signed-in account request refusing a credential or an account: SC-024 and SC-025, with a real refused
    credential or account;
  - a new identifier for a deleted and recreated account: SC-024.

  "Not found" once the person leaves is checked by the US-6 scenario "The chosen workspace is gone on start, several
  remain" only, with no success criterion, and for the outcome only. No check confirms these: that the workspace
  endpoints expose no default workspace; that any member allowed to update a workspace may rename it, since SC-021
  shows a rename but not who may make it; that the server trims a name and accepts any name that is not empty; that
  names may differ only in letter case; that a slug is unique across the server and never changes; that the
  signed-in account request answers with a server problem or as temporarily unavailable, since SC-024 and SC-025
  make those answers, and the timeout, happen rather than observe them; and that no route changes an account's email
  address.
- Test accounts are available with no workspace, with one, and with three, together with an admin of a shared
  workspace who can remove the tester, and a personal access token bound to one workspace. The refused-account
  branch of SC-024 also needs a disabled account, or a self-hosted server that admits only listed email addresses
  with the tester's address left off it. None of these has been supplied yet.
- The time away after which a return to the app loads again is the design's, as in prd-007 FR-023, and FR-031 uses
  the same time.
- The server's signed-in account request and its identifier behave at the commit read as FR-051 and FR-052 state.
  At that commit no account can change its email address. A later server version might allow it; FR-051 would then
  still treat the account as the same one, since its identifier does not change.
- No user has tried these screens. That a person with several workspaces prefers to choose over being opened on
  the first, and that a notice naming the lost workspace is enough to explain the change, are untested.

## Open Questions

- **FR-019:** Q1, closed. Workspace names are not unique at any scope, so FR-019 can apply; slugs are unique across
  the server and never change, so a slug always tells two equal names apart. FR-019 now states both as reported
  facts.

## References

- [AGENTS.md](../../AGENTS.md#the-goal-the-experience-on-a-phone) - Source: The goal for the experience on a
  phone, which this step serves
- [prd-007](prd-007-first-release-agents.md) - Source: The release scope, its non-goals, FR-031 to FR-033, the
  last-used workspace of FR-040, FR-050 and FR-051, and the edge case of a workspace removed while offline that it
  hands to this document
- [prd-003](prd-003-server-connection.md) - Source: The loading, failure, refresh and "not found" behaviour every
  screen of this step inherits
- The requirements for the agents screen and offline recovery - Leads to: What the agents screen shows across a
  switch, and the dated copies of each workspace's agents
- The requirements for one active environment and safe server replacement - Leads to: What is kept of the chosen
  workspace across a server change
- The design of workspace selection and switching - Leads to: The screens, the time away and the wording of this
  step
