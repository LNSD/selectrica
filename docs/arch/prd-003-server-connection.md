---
name: "prd-003-server-connection"
description: "Reaching the Multica server: what every screen shows while it waits on the server, when a request fails, when the server is older or newer than the app, and when the live connection drops, so the user always sees a result or a failure they can act on."
type: "prd"
status: "draft"
---

# Reaching the Multica Server

## Problem

Every screen of selectrica reads and writes through the Multica server, from a phone whose connection drops,
slows down and changes network many times a day. The server is Multica Cloud for most users and a server of
their own for others, and it may be older or newer than the app. Each of these is a way for a screen to fail.

If each screen meets them on its own, the user meets a different spinner, a different message and a different
dead end on every screen: a status code, a list that never finishes loading, a request to sign in again when
the server was only busy, a screen broken by a field a newer server added. A wrong answer here is wrong on every
screen at once. It is decided once, before the first screen that talks to the server is built, so that every
later screen inherits the same behaviour.

## Goals

- The user works with Multica Cloud, or with a server of their own, and sees the same behaviour on both.
- Every request a screen makes ends where the user can see it: a result, an empty state, or a failure that says
  what went wrong in the user's terms and what to do next.
- A server older or newer than the app costs the user at most the feature it cannot serve, never the app.
- Every long list pages the same way.
- Live updates come back by themselves after a drop, a change of network or a return from the background, and
  the user can tell when they are paused.

## Non-Goals

- Signing in and keeping the credential on the phone. It is a feature of its own, with its own screens; this
  document assumes a credential is there and says only what happens when the server refuses it.
- Choosing the workspace. It is a feature of its own; this document assumes a workspace is chosen and says only
  what changes for live updates when it changes.
- Entering, checking and securing the address of a self-hosted server. It is a feature of its own, and decides
  what the user types and what the app checks before it sends a credential there.
- Keeping data on the phone: caching, reading offline, marking stale data, what a live update changes on screen,
  and what is refreshed without the user asking, including after the live connection comes back. They belong to
  the feature for the data the app keeps on the phone, which builds on this one. A refresh the user asks for by
  hand is specified here (FR-078 to FR-080).
- Live editing of documents, uploading attachments, and the requests the agent daemon and integrations make.
  They use other connections or serve other clients, and no screen of this feature needs them.
- The requests and replies of each kind of data, such as issues or comments. Each arrives with the feature that
  first shows it.
- How long a request may take, how often and how soon a failure is retried, and how a silent live connection
  is noticed. These are how the client is built, and the design decision record states them.
- Whether the live connection is kept while the app is in the background. It trades live updates nobody sees
  against battery, which the design decision record weighs; this document states only what the user sees on
  return (FR-048, FR-049).

## User Stories

### US-1: Reach Multica Cloud or my own server (P1)

As a member of a Multica workspace, I want the app to reach the server my workspaces live on, whether that is
Multica Cloud or a server my team runs, so that I can use selectrica wherever my team works.

**Independent test:** With a credential in place, open the workspace list on a fresh install, then name a
self-hosted server and open the workspace list again, while recording which servers the phone contacts.

```gherkin
Scenario: No server has been named
  Given a member with a Multica Cloud account and two workspaces
  And the member has not named another server
  When the member opens the workspace list
  Then the list shows the member's two workspaces from Multica Cloud
```

```gherkin
Scenario: A self-hosted server has been named
  Given a member who has named their team's self-hosted server
  When the member opens the workspace list
  Then the list shows the workspaces on that server
  And the phone has contacted no other Multica server
```

```gherkin
Scenario: The server reports no version
  Given a server that does not report its version
  When the member opens the diagnostics view
  Then it shows the server's address
  And it says that the server reports no version
```

### US-2: See a screen load, succeed, come up empty or give up (P1)

As a member checking on work in a few spare seconds, I want every screen to show plainly whether it is loading,
loaded, empty or failed, so that I never wait on a screen that will not finish.

**Independent test:** Open one screen against a server that answers at once, one that answers with nothing,
one that never answers, and leave the screen while a request is running.

```gherkin
Scenario: The server is slow
  Given a member opening the workspace list
  When the server has not answered yet
  Then the screen shows that it is loading
```

```gherkin
Scenario: There is nothing to show
  Given a list the server answers with no items
  When the member opens it
  Then the screen says there is nothing there
  And it does not say that anything failed
```

```gherkin
Scenario: The server never answers
  Given a server that accepts the request and never answers
  When the member opens the workspace list
  Then the screen stops loading after the time limit
  And it says the server took too long, and offers to try again
```

```gherkin
Scenario: The member leaves while the screen loads
  Given a screen whose request is still running
  When the member goes back
  Then no result or failure from that request appears on any screen
```

### US-3: Understand a failure and know what to do (P1)

As a member, I want every failure told in my terms, with one next step, so that I know whether to try again,
sign in again or wait, without reading a status code.

**Independent test:** Drive each kind of failure listed under Requirements against one screen, and read what
the screen says and offers.

```gherkin
Scenario: The phone cannot reach the server
  Given a phone with no route to the server
  When the member opens the workspace list
  Then the screen says the server cannot be reached
  And it offers to try again
```

```gherkin
Scenario: The server refuses the credential
  Given a member whose credential the server no longer accepts
  When the member opens the workspace list
  Then the app asks the member to sign in again
  And after signing in, the member is back on the workspace list
```

```gherkin
Scenario: The server cannot check the credential just now
  Given a server that is temporarily unable to check credentials
  When the member opens the workspace list
  Then the screen says the server had a problem, and offers to try again
  But it does not ask the member to sign in again
```

```gherkin
Scenario: The member is making too many requests
  Given a server that refuses the member's requests for the next 30 seconds
  When the member opens the workspace list
  Then the screen tells the member to wait
  And it says when they can try again
  And once that time has passed, the screen offers to try again
```

```gherkin
Scenario: Something between the phone and the server answers instead
  Given a proxy in front of the server that answers with a page of its own
  When the member opens the workspace list
  Then the screen tells the failure in the member's terms
  And it shows none of the proxy's page
```

### US-4: Keep using the app on a server that lacks a feature (P2)

As a member whose team runs an older server, I want a feature that server cannot serve to be refused up front,
so that I know why it is unavailable and can still use everything else.

**Independent test:** Against a server that does not declare one feature, open that feature, then open the
workspace list.

```gherkin
Scenario: The server does not declare a feature
  Given a server that does not declare that it supports a feature
  When the member opens that feature
  Then the app says the server is too old for that feature
  And no request for that feature is sent
  And the workspace list still opens
```

```gherkin
Scenario: The feature is turned off on the server
  Given a server where a feature is turned off
  When the member uses that feature
  Then the app says the feature is turned off on this server
  And it does not say the member did something wrong
```

### US-5: Keep using the app on a newer server (P2)

As a member whose server was updated before the app, I want screens to keep working with what the newer server
sends, so that a server update never breaks the app in my hand.

**Independent test:** Replay a recorded reply with one added property and one unknown value for a known
property, and open the screen that shows it.

```gherkin
Scenario: The server sends something new
  Given a server whose replies carry information the app does not know
  When the member opens a screen that shows those replies
  Then the screen shows everything the app knows
  And no failure is shown
```

```gherkin
Scenario: The server sends a value the app does not know
  Given an issue whose status is a value the app does not know
  When the member opens the list that holds it
  Then the issue is listed with a neutral label for its status
```

### US-6: Page through a long list the same way everywhere (P2)

As a member scrolling a long list on a small screen, I want every list to load more the same way as I reach its
end, so that I learn it once.

**Independent test:** Scroll two long lists that the server pages in different ways to their ends, with one
failed load on the way.

```gherkin
Scenario: The member reaches the end of what is loaded
  Given a list with more items than one screen holds
  When the member scrolls to the end of the loaded items
  Then the list shows that more items are loading
  And the next items appear below the ones already shown
```

```gherkin
Scenario: Loading more fails
  Given a member at the end of the loaded part of a list
  When loading the next items fails
  Then the items already loaded stay on screen
  And the end of the list offers to try again
```

```gherkin
Scenario: The list is complete
  Given a member who has loaded every item of a list
  When the member reaches the end
  Then the list shows that there is nothing more
```

### US-7: Trust live updates through drops, network changes and the background (P3)

As a member who leaves the app open, puts the phone away and moves between networks, I want live updates to
come back by themselves and to tell me when they are paused, so that I never trust a screen that has stopped
updating.

**Independent test:** With a workspace open, turn the network off and on, switch between Wi-Fi and mobile data,
and send the app to the background and back, watching the live-update indication.

```gherkin
Scenario: The connection drops
  Given a member with a workspace open and live updates running
  When the phone loses its connection
  Then the app shows that live updates are paused
  And the screen stays usable
```

```gherkin
Scenario: The connection comes back
  Given a member whose live updates are paused because the connection dropped
  When the phone's connection returns
  Then live updates resume without any action from the member
  And the paused indication disappears
```

```gherkin
Scenario: The phone changes network
  Given a member with live updates running over Wi-Fi
  When the phone moves to mobile data
  Then live updates resume without any action from the member
```

```gherkin
Scenario: The app comes back from the background
  Given a member who sent the app to the background with live updates running
  When the member brings the app back
  Then the app shows live updates as connecting, not as running, until the server accepts the connection
  And they resume without any action from the member
```

```gherkin
Scenario: The server refuses the credential on the live connection
  Given a member whose credential the server no longer accepts
  When the app connects for live updates
  Then the app asks the member to sign in again
  And it shows live updates as stopped until the member has signed in
  And it stops trying to connect until the member has signed in
```

```gherkin
Scenario: The member switches workspace
  Given a member receiving live updates for one workspace
  When the member switches to another workspace
  Then the app shows live updates for the new workspace only
```

## Requirements

Each requirement ends with its basis. A **product request** was asked for by the product owner or follows
from the project's stated goal for the phone experience. An **observed fact** is behaviour of the Multica
server that the requirement has to meet, checked against a running server. A **reported fact** is such behaviour
read from the server's published source at one fixed version and not yet observed against a running server. A
**proposal** is added by this document and awaits the owner. None is accepted until the owner approves this
document.

**Which server**

- **FR-001:** WHERE the user has not named another server, THE SYSTEM SHALL talk to Multica Cloud.
  *(Basis: product request.)*
- **FR-002:** WHERE the user has named a self-hosted server, THE SYSTEM SHALL send every request and the live
  connection to that server and to no other Multica server. *(Basis: product request.)*
- **FR-071:** WHEN the user changes server, THE SYSTEM SHALL stop the requests running against the previous server
  and show nothing from it afterwards. *(Basis: proposal.)*
- **FR-003:** THE SYSTEM SHALL show, in a diagnostics view, the address of the server it talks to and the
  version that server reports, or that it reports none. *(Basis: product request; observed fact: Multica Cloud
  reports no version; reported fact: unversioned self-hosted builds report none either.)*

**What a screen shows**

- **FR-004:** WHILE a request a screen depends on is running and the screen has nothing to show yet, THE SYSTEM
  SHALL show that the screen is loading. *(Basis: product request.)*
- **FR-005:** WHEN a request for a list succeeds with no items, THE SYSTEM SHALL show an empty state that says
  there is nothing there, distinct from every failure message. *(Basis: proposal.)*
- **FR-006:** IF a request a screen depends on fails, THEN THE SYSTEM SHALL show on that screen what failed and
  the next step, in place of the loading state. FR-062 covers a screen that already shows content.
  *(Basis: product request.)*
- **FR-007:** IF a request has not finished within the time limit the design sets for the user's wait, counted
  from the request to its result and including every automatic repeat, THEN THE SYSTEM SHALL end it and tell the
  user that the server took too long. *(Basis: product request.)*
- **FR-008:** WHEN the user leaves a screen while requests that only read data for it are running, THE SYSTEM
  SHALL stop them and show no result or failure from them afterwards. *(Basis: product request.)*
- **FR-060:** WHEN the user leaves a screen while an action they started is running, THE SYSTEM SHALL let the
  action run to its end. *(Basis: proposal.)*
- **FR-061:** IF an action fails after the user has left the screen it was started on, THEN THE SYSTEM SHALL show a
  notice on the screen the user is on that names the action and leads back to it, with what the user entered
  kept (FR-009). *(Basis: proposal.)*
- **FR-062:** IF a request fails on a screen that already shows content loaded since the app was opened, including
  a refresh the user started (FR-078), THEN THE SYSTEM SHALL keep that content readable and show the failure and its
  next step beside it, not in its place. *(Basis: product request.)*
- **FR-078:** WHEN the user asks a screen that shows content or an empty state to load again, using the phone
  platform's usual refresh action, THE SYSTEM SHALL load that screen's content again, in every live-connection
  state of FR-067, paused and stopped included. *(Basis: proposal.)*
- **FR-079:** WHILE a refresh the user started is loading, THE SYSTEM SHALL keep the screen's content readable and
  show that the screen is refreshing. *(Basis: proposal.)*
- **FR-080:** WHEN a refresh the user started succeeds, THE SYSTEM SHALL replace the screen's content with the
  content just loaded. *(Basis: proposal.)*
- **FR-083:** WHILE a stated wait after a refusal for too many requests has not passed, THE SYSTEM SHALL NOT send
  a refresh the user asks for, and SHALL show again when the user can try again; it SHALL NOT send the refresh by
  itself when the wait ends (FR-069). *(Basis: proposal.)*
- **FR-084:** WHEN the user refreshes a long list, THE SYSTEM SHALL load it again from its start and show the user
  its start. *(Basis: proposal.)*
- **FR-009:** IF an action the user started fails, THEN THE SYSTEM SHALL keep what the user entered for it, so
  that the user can try again without entering it again. *(Basis: product request.)*
- **FR-010:** IF an action that changes data fails in a way that leaves unknown whether the server applied it,
  THEN THE SYSTEM SHALL tell the user that it may not have been saved. Where FR-007 also applies, this message
  is the one shown, and it says that the server took too long. *(Basis: proposal.)*
- **FR-011:** THE SYSTEM SHALL repeat a failed request without the user asking only when repeating it cannot
  apply a change twice. *(Basis: product request; reported fact: the server can recognise a repeated comment and
  apply it once.)*
- **FR-057:** WHEN the user tries again an action that changes data and whose outcome is unknown, THE SYSTEM SHALL
  have it applied at most once, where the server can recognise a repeat. *(Basis: proposal; reported fact.)*
- **FR-058:** IF the user is about to try again an action that changes data, whose outcome is unknown, and whose
  repeat the server cannot recognise, THEN THE SYSTEM SHALL tell the user to check whether it was saved before
  trying again. *(Basis: proposal.)*
- **FR-059:** WHILE an action the user started is running, THE SYSTEM SHALL show at once that it is running, and
  SHALL NOT start it again when the user taps it again. *(Basis: product request.)*

**Failures in the user's terms**

- **FR-012:** THE SYSTEM SHALL tell every failure as one of these kinds: the server cannot be reached; the server
  took too long; the user is signed out; the user is not allowed, or the feature is turned off; not found; the
  request was not accepted; too many requests; the server had a problem; the reply could not be read.
  *(Basis: product request.)*
- **FR-013:** THE SYSTEM SHALL NOT show a status code, the server's own error wording, or the raw content of a
  reply in any failure message. *(Basis: product request.)*
- **FR-054:** WHEN a request or the live connection fails, THE SYSTEM SHALL show in the diagnostics view that
  last failure only: its kind, the time it happened, the server's address, and the status the server answered
  with, or "none" when no answer came. It SHALL show there neither the user's credential nor any content of a
  reply. *(Basis: product request; proposal for what is shown.)*
- **FR-072:** THE SYSTEM SHALL let the user reach the diagnostics view from the app's settings.
  *(Basis: proposal.)*
- **FR-014:** THE SYSTEM SHALL offer with a failure only a next step that can help, chosen from try again, sign in
  again and wait, and SHALL offer none, and say that none applies, when none of them can help.
  *(Basis: product request; proposal for offering none.)*
- **FR-056:** THE SYSTEM SHALL tell each failure with the subject and the next step the table below gives for it.
  *(Basis: product request; proposal for the table.)*

  | Failure | Kind (FR-012) | Next step |
  |---|---|---|
  | No route to the server (FR-015) | The server cannot be reached | Try again |
  | No answer within the time limit (FR-007) | The server took too long | Try again; for an action whose outcome is unknown, FR-010, FR-057 and FR-058 apply |
  | Credential refused (FR-016) | The user is signed out | Sign in again |
  | Account deleted (FR-017) | The user is not allowed | None |
  | Account disabled, not allowed on that server, or credential not covering use from the app (FR-019) | The user is not allowed | None |
  | The user's role does not allow the action | The user is not allowed | None |
  | Feature turned off (FR-020) | The feature is turned off | None |
  | Not found (FR-021) | Not found | None |
  | Request not accepted (FR-022), where the user entered something they can change | The request was not accepted | Try again |
  | Request not accepted (FR-022), where the user entered nothing | The request was not accepted | None |
  | Too many requests (FR-023 to FR-025) | Too many requests | Wait, then try again (FR-069, FR-070) |
  | Server fault, or the credential could not be checked (FR-018, FR-026) | The server had a problem | Try again |
  | Reply that cannot be read and shows no other kind (FR-027) | The reply could not be read | Try again |

- **FR-055:** WHILE a screen shows a failure, THE SYSTEM SHALL keep the screen's ordinary way back working, so
  that no failure traps the user. *(Basis: proposal.)*
- **FR-015:** IF the server cannot be reached, THEN THE SYSTEM SHALL say so and offer to try again.
  *(Basis: product request.)*
- **FR-016:** IF the server refuses the user's credential, THEN THE SYSTEM SHALL ask the user to sign in again,
  and return them to the screen they were on once they have. *(Basis: product request.)*
- **FR-073:** WHEN the user comes back from signing in again under FR-016, THE SYSTEM SHALL restore what they had
  entered on that screen. *(Basis: product request.)*
- **FR-074:** IF several requests, or requests and the live connection, are refused for the user's credential at
  once, THEN THE SYSTEM SHALL ask the user to sign in again once. *(Basis: proposal.)*
- **FR-017:** IF the server reports that the user's account has been deleted, THEN THE SYSTEM SHALL say so, and
  SHALL NOT ask the user to sign in again. *(Basis: reported fact; proposal for the wording.)*
- **FR-018:** IF the server is temporarily unable to check the user's credential, THEN THE SYSTEM SHALL tell it as
  a problem on the server's side and offer to try again, and SHALL NOT ask the user to sign in again.
  *(Basis: reported fact.)*
- **FR-019:** IF the server refuses a request because the user's account is disabled, the account is not
  allowed on that server, or the credential does not cover use from the app, THEN THE SYSTEM SHALL tell the user
  which of these applies, and SHALL NOT ask them to sign in again. *(Basis: reported fact; proposal for naming the
  reason.)*
- **FR-020:** IF the server refuses an action because the feature is turned off on that server,
  THEN THE SYSTEM SHALL say that the feature is turned off, and SHALL NOT suggest the user did something wrong.
  *(Basis: product request; reported fact.)*
- **FR-021:** IF the server reports that something was not found, THEN THE SYSTEM SHALL say that it was not found
  or is not available to the user, and SHALL NOT state that it does not exist. *(Basis: observed fact: the server
  answers "not found" for a request it does not know; reported fact: it answers "not found" for a workspace the
  user is not a member of.)*
- **FR-022:** IF the server does not accept a request as made, THEN THE SYSTEM SHALL say that the action could not
  be accepted, and keep what the user entered (FR-009). *(Basis: product request.)*
- **FR-023:** IF the server refuses a request because of too many requests, THEN THE SYSTEM SHALL tell the user to
  wait. *(Basis: product request.)*
- **FR-024:** WHERE a refusal for too many requests states how long to wait, THE SYSTEM SHALL show when the user
  can try again. *(Basis: product request; reported fact.)*
- **FR-025:** IF a refusal for too many requests does not state how long to wait, THEN THE SYSTEM SHALL tell the
  user to wait without giving a time. *(Basis: reported fact: some refusals carry no time, and a self-hosted server
  may never send one.)*
- **FR-069:** WHEN the wait a refusal for too many requests states has passed, THE SYSTEM SHALL offer to try again
  on that screen, and SHALL NOT try again by itself. *(Basis: proposal.)*
- **FR-070:** IF a refusal for too many requests does not state how long to wait, THEN THE SYSTEM SHALL offer to
  try again at once, beside the advice to wait. *(Basis: proposal.)*
- **FR-026:** IF the server reports a problem on its side, THEN THE SYSTEM SHALL say that the server had a problem
  and offer to try again. *(Basis: product request.)*
- **FR-027:** IF a reply cannot be read, including a reply from something between the phone and the server,
  THEN THE SYSTEM SHALL still tell the failure as one of the kinds of FR-012, and SHALL NOT show the reply.
  *(Basis: observed fact: failure replies do not all take one form, and a proxy in front of Multica Cloud has
  answered with a page of its own.)*

**A server that lacks a feature**

- **FR-028:** WHEN the user opens a feature that the server has not declared it supports, THE SYSTEM SHALL refuse
  the feature before sending any request for it, and say that the server is too old for that feature. The
  feature's entry stays visible, so that the user learns why it is unavailable. A feature the server has turned
  off is told by FR-020, not by this message. *(Basis: product request; proposal for the visible entry.)*
- **FR-064:** WHERE a declaration covers an option within an action rather than a feature of its own, THE SYSTEM
  SHALL show the option as unavailable, say that the server is too old for it, and let the rest of the action
  proceed. *(Basis: proposal; reported fact: some declarations cover how one action behaves.)*
- **FR-029:** IF the server's declaration for a feature is absent, THEN THE SYSTEM SHALL treat that feature as
  unsupported. *(Basis: product request; reported fact: the server states this for some of its declarations,
  and the app applies it to all of them.)*
- **FR-030:** WHILE a feature is refused for the current server, THE SYSTEM SHALL keep every other feature
  working. *(Basis: product request.)*
- **FR-031:** THE SYSTEM SHALL decide what a server supports from what the server declares, and never from the
  version it reports. *(Basis: product request; observed fact: Multica Cloud reports no version.)*
- **FR-032:** IF the app cannot learn what the server supports, for any reason, and has learned nothing from that
  server before, THEN THE SYSTEM SHALL tell a feature that depends on it the kind of FR-012 that failure is, and
  never "too old". *(Basis: proposal.)*
- **FR-063:** THE SYSTEM SHALL learn what the server supports each time the app starts or returns to the
  foreground, each time the user changes server, and, after a failed attempt, the next time a feature that depends
  on it is used. *(Basis: product request; proposal for when it is learned again.)*
- **FR-081:** IF an attempt to learn what the server supports fails after the app has learned it from the same
  server before, THEN THE SYSTEM SHALL keep using what it learned last, while the app runs, until a successful
  attempt replaces it. Keeping it across an app start belongs to the feature for the data the app keeps on the
  phone. *(Basis: proposal.)*

**A newer server**

- **FR-033:** WHEN a reply carries information the app does not know, THE SYSTEM SHALL show the screen as it
  would without that information. *(Basis: product request.)*
- **FR-034:** WHEN a reply carries a value the app does not know for something it shows, THE SYSTEM SHALL show
  the item with a neutral label for that value, rather than hide the item or fail the screen. *(Basis: product
  request; proposal for the neutral label.)*
- **FR-035:** IF one item of a list cannot be read, THEN THE SYSTEM SHALL show the other items, and show that one
  item could not be shown. *(Basis: proposal.)*

**Long lists**

- **FR-036:** THE SYSTEM SHALL page every long list with the behaviour of FR-037 to FR-041, whichever way the
  server pages that list. *(Basis: product request; reported fact: the server pages lists in several ways.)*
- **FR-037:** WHEN the user reaches the end of the loaded part of a long list, THE SYSTEM SHALL load the next
  part without a separate action. *(Basis: proposal.)*
- **FR-038:** WHILE the next part of a list is loading, THE SYSTEM SHALL show at the end of the list that more is
  loading, and keep the loaded items usable. *(Basis: proposal.)*
- **FR-039:** IF the next part of a list fails to load, THEN THE SYSTEM SHALL keep the loaded items on screen and
  offer to try again at the end of the list, and try again only when the user taps it. *(Basis: proposal.)*
- **FR-040:** WHEN a list has no more items, THE SYSTEM SHALL show that its end is reached, and ask for no more.
  *(Basis: proposal.)*
- **FR-041:** THE SYSTEM SHALL NOT show the same item twice in one list. *(Basis: proposal.)*

**Live updates**

- **FR-042:** WHILE the app is in the foreground with a workspace open, THE SYSTEM SHALL keep a live connection to
  the server for that workspace. *(Basis: product request.)*
- **FR-067:** THE SYSTEM SHALL show the live connection in one of four states, without covering or blocking the
  screen: running; connecting, while a connection is being made and none has yet been accepted; paused, while the
  connection is down and the app is reconnecting by itself; stopped, when it will not reconnect by itself, with
  the reason and its next step. *(Basis: product request; proposal for the states.)*
- **FR-043:** WHILE the live connection is down and the app is reconnecting by itself, THE SYSTEM SHALL show that
  live updates are paused (FR-067), subject to FR-068, without covering or blocking the screen. *(Basis: product request; proposal
  for the form.)*
- **FR-068:** WHEN the live connection is re-established within the short delay the design sets, THE SYSTEM SHALL
  show no change of state. *(Basis: proposal.)*
- **FR-044:** WHILE the live connection is down, THE SYSTEM SHALL keep every action that does not need it working.
  *(Basis: proposal.)*
- **FR-045:** WHEN the live connection drops without a reason, or with a reason FR-065 lists or FR-077 covers,
  THE SYSTEM SHALL reconnect without any action from the user. *(Basis: product request.)*
- **FR-046:** WHEN the live connection is back, THE SYSTEM SHALL remove the paused indication. *(Basis: proposal.)*
- **FR-047:** WHEN the phone changes network, THE SYSTEM SHALL re-establish the live connection without any
  action from the user, unless live updates are stopped (FR-067). *(Basis: product request.)*
- **FR-048:** WHEN the app returns to the foreground or the phone wakes, THE SYSTEM SHALL re-establish the live
  connection if it is down, without any action from the user, unless live updates are stopped (FR-067).
  *(Basis: product request.)*
- **FR-049:** THE SYSTEM SHALL NOT show live updates as running before the server has accepted the live
  connection, and SHALL show them as connecting until then (FR-067). *(Basis: proposal.)*
- **FR-050:** IF the server refuses the user's credential on the live connection, a credential it can read but
  that names no user included, THEN THE SYSTEM SHALL ask the
  user to sign in again, show live updates as stopped (FR-067), and stop reconnecting until they have signed in
  again.
  *(Basis: product request; observed fact: such a
  refusal ends the connection the same way a dropped network does, so the app has to tell them apart.)*
- **FR-051:** IF the server ends the live connection and gives a reason, THEN THE SYSTEM SHALL tell that reason as
  one of the kinds of FR-012 in the live-connection state of FR-067, not as a dropped connection, except as
  FR-065, FR-066 and FR-077 state. *(Basis: product request; observed fact: the server sends its reason as a
  message just before it ends the connection.)*
- **FR-065:** IF the server ends the live connection because it had a problem checking the user's membership,
  because it had a problem checking the user's account, or because it did not receive the app's first message in
  time, THEN THE SYSTEM SHALL show live updates as paused with no reason, subject to FR-068, and reconnect by
  itself. *(Basis: observed fact: the late first message; reported fact: the membership and account checks;
  proposal for reconnecting and for showing no reason.)*
- **FR-066:** IF the server ends the live connection because live updates are not available to the user in that
  workspace, THEN THE SYSTEM SHALL show live updates as stopped with the reason "live updates are not available to
  you in this workspace", in its own wording rather than as a kind of FR-012, offer no next step, and SHALL NOT
  reconnect to that workspace until the app next starts or the user chooses a workspace again, the same one
  included; every request that does not need the live connection keeps working (FR-044). The server gives this one
  reason for a workspace that does not exist, for a workspace the user is not a member of, and for a guest of the
  workspace, so the app cannot tell them apart, and does not word it as lost access. Its text tells the user that
  this workspace's screens update when they are opened or refreshed (FR-078), so that a guest, for whom this state
  lasts, does not read it as a fault. *(Basis: reported fact; proposal for the wording.)*
- **FR-076:** IF the server ends the live connection because the user's account is disabled, THEN THE SYSTEM SHALL
  show live updates as stopped, with the reason FR-019 names, offer no next step, and SHALL NOT reconnect until the
  app next starts, the user signs in again or the user changes server. A switch to another workspace on the same
  server does not end this stop, because the account is disabled on the whole server. *(Basis: reported fact.)*
- **FR-085:** IF the server ends the live connection because the user's account has been deleted, THEN THE SYSTEM
  SHALL show live updates as stopped, with the reason FR-017 names, offer no next step, and SHALL NOT reconnect
  until the app next starts, the user signs in again or the user changes server. A switch to another workspace on
  the same server does not end this stop. *(Basis: reported fact; product decision.)*
- **FR-086:** IF the server ends the live connection because the user's account is not allowed on that server,
  THEN THE SYSTEM SHALL show live updates as stopped, with the reason FR-019 names, offer no next step, and SHALL
  NOT reconnect until the app next starts, the user signs in again or the user changes server. A switch to another
  workspace on the same server does not end this stop. *(Basis: reported fact; product decision.)*
- **FR-082:** WHEN the user changes server, THE SYSTEM SHALL end any stop of FR-050, FR-066, FR-076, FR-085 or
  FR-086, and connect
  for live updates to the new server once a credential for it and a workspace on it are in place (Assumptions;
  FR-042). *(Basis: proposal.)*
- **FR-077:** IF the server ends the live connection with a reason the app does not recognise, THEN THE SYSTEM
  SHALL treat it as FR-065 does, showing live updates as paused with no reason and reconnecting by itself, and
  SHALL NOT show them as stopped. *(Basis: proposal.)*
- **FR-052:** WHEN the user switches workspace, THE SYSTEM SHALL show live updates for the newly chosen workspace
  only. *(Basis: product request; reported fact: one live connection serves one workspace.)*
- **FR-053:** WHILE live updates are paused, THE SYSTEM SHALL let the user ask the app to reconnect now, and
  SHALL NOT offer it while live updates are stopped. *(Basis: proposal.)*

**Qualities**

- **NFR-001:** THE SYSTEM SHALL end every request in a result or a failure the user sees within the time limit
  the design sets for the user's wait, automatic repeats included, so that no screen shows a loading state
  without end. A request stopped under FR-008 is exempt. *(Basis: product request.)*
- **NFR-002:** THE SYSTEM SHALL word every failure message so that it says what failed, the next step, and,
  where the user entered something, whether it was kept. *(Basis: product request.)*
- **NFR-003:** THE SYSTEM SHALL have the phone's screen reader announce a failure, a change of live-connection
  state, the end of a list, and a loading state or a refresh the user started that lasts beyond the short delay
  the design sets, when each appears. *(Basis: proposal.)*
- **NFR-004:** THE SYSTEM SHALL convey every state of this document with text, never by colour or animation
  alone. *(Basis: proposal.)*
- **NFR-005:** THE SYSTEM SHALL make every "try again" and "sign in again" step reachable with one tap, on a
  control no smaller than the phone platform's minimum touch target. *(Basis: product request; proposal for the
  size.)*
- **NFR-006:** THE SYSTEM SHALL meet every requirement of this document against Multica Cloud and against a
  self-hosted server. *(Basis: product request.)*

## Edge Cases

- **A guest opens a list they may not read.** On some lists the server answers a guest with an empty list rather
  than a refusal. The app shows the empty state of FR-005, and cannot tell "nothing there" from "not visible to
  you".
- **Repeated failed sign-ins.** After too many failed attempts from one place, the server answers "too many
  requests" instead of refusing the credential, so the user is told to wait (FR-023), not to sign in again.
- **A workspace the user is not a member of.** The server answers "not found", not "not allowed", so the app says
  it was not found or is not available to the user (FR-021).
- **An older server that lacks a request entirely** answers "not found" too. Where the server's declarations
  cover the feature, FR-028 refuses it first; where they do not, FR-021 applies.
- **A credential limited to one workspace.** The workspace list shows only that workspace, which is what the
  server returns for it.
- **The live connection is opened for a workspace that does not exist.** When the connection names the workspace
  by its identifier, the refusal arrives only after the app has connected, and is told by FR-066. When it names
  the workspace by its short name instead, an unknown workspace is refused before the connection opens, with no
  reason the app can read, so FR-045 would reconnect without end; the design must avoid this form.
  *(Observed fact for the short-name case.)*
- **A credential limited to another workspace, used for live updates.** The server refuses it on the live
  connection as it refuses a credential that no longer works, so the app cannot tell the two apart there, and
  FR-050 asks the user to sign in again although that may not help: signing in again with the same credential is
  refused again. Because the workspace list shows only the workspace such a credential covers, the case arises only
  when the chosen workspace is not one of them, such as a choice kept from an earlier credential; the feature for
  choosing the workspace can prevent it. This is a known limit.
- **A server that never states how long to wait.** A self-hosted server may never send the time, so FR-025
  applies to every refusal for too many requests.
- **The server is reachable but its declarations cannot be read.** A feature that depends on them is refused
  with the kind of failure that reading them met, never "too old" (FR-032), and the app tries again the next time
  such a feature is used (FR-063).
- **An item is deleted while the user scrolls a list the server pages by position.** The next part starts one
  item later than it should, so one item is skipped without notice until the list is loaded again. This is an
  accepted cost of how the server pages such lists; FR-041 still prevents duplicates.
- **The team upgrades its server while the app is open.** A newly declared feature becomes available the next
  time the app starts or returns to the foreground (FR-063).

## Key Entities

- **Server:** the Multica server the app talks to: Multica Cloud, or a self-hosted server the user named.
- **Declaration:** a statement by the server that it supports a feature. A feature with no declaration counts as
  unsupported.
- **Failure kind:** one of the kinds of FR-012, each with a message in the user's terms.
- **Next step:** what a failure offers the user: try again, sign in again, or wait; or none, when none of them
  can help. FR-056 gives it for each failure.
- **Live-connection state:** running, connecting, paused or stopped, as FR-067 defines them. A stopped state ends
  only on the event its requirement names: signing in again (FR-050, FR-076, FR-085, FR-086), choosing a workspace
  (FR-066), an app start (FR-066, FR-076, FR-085, FR-086), or a change of server, which ends every stop (FR-082).
- **App start:** the app launched after it was fully closed. A return from the background is not a start.
- **Live connection:** the connection that brings changes from the server as they happen, for one workspace at a
  time.
- **Long list:** a list the server returns in parts, which the app loads as the user scrolls.

## Success Criteria

- **SC-001:** For each failure kind of FR-012, a test that drives that failure finds the message and the next step
  this document requires, and no screen in any test shows a status code or the server's own error wording.
- **SC-002:** The workspace list loads, end to end, against Multica Cloud and against a self-hosted server.
- **SC-003:** A reply recorded from a real server, with one added property and one unknown value, shows on its
  screen with no failure.
- **SC-004:** With one feature's declaration removed from the server's reply, opening that feature shows the
  "too old" message, the server receives no request for that feature, and the workspace list still loads.
- **SC-005:** After the phone switches between Wi-Fi and mobile data, or returns after a minute in the
  background, live updates resume with no action from the user within the time limit the design sets, counted
  from the moment the phone has a working connection again.
- **SC-006:** Against a server that accepts requests and never answers, no screen stays in its loading state past
  the time limit the design sets for the user's wait, automatic repeats included.
- **SC-007:** In a pass with the phone's screen reader on, each state of NFR-003 is announced when it appears.
- **SC-008:** Scrolling to the end of two long lists that the server pages in different ways, with one failed load
  on the way, shows the loading, retry and end states of FR-038 to FR-040 in the same form on both, and no item
  twice.
- **SC-009:** With the server refusing the credential on the live connection, the app shows live updates as
  stopped, asks the user to sign in again, and makes no further connection attempt until they have; after a
  workspace switch, only the new workspace's updates appear.
- **SC-010:** With the server ending the live connection because live updates are not available to the user, the
  app shows live updates as stopped with that reason, makes no connection attempt on a return to the foreground or
  a network change, keeps ordinary requests working, and connects again after the user chooses the workspace
  again; with the server ending it for a reason the app does not recognise, the app shows live updates as paused
  and reconnects by itself.
- **SC-011:** With live updates stopped, after a change is made on the server to something a loaded screen shows,
  a refresh by hand on that screen shows the change, and the screen's content stays readable while it loads.
- **SC-012:** In the check against recorded server replies, the live connection ended for a disabled account, a
  deleted account or an account not allowed on that server shows live updates as stopped with no reconnect (FR-076,
  FR-085, FR-086), and the live connection ended because the server could not
  check the user's membership or account shows them as paused and reconnects (FR-065).
- **SC-013:** A failed re-read of what the server supports keeps the features learned earlier while the app runs
  (FR-081); after a server change, live updates connect only once a credential and a workspace for the new server
  are in place (FR-082); a refresh during a stated wait is not sent (FR-083); and a refresh of a long list scrolled
  three parts down shows its start (FR-084).

## Assumptions

- A credential and a chosen workspace are supplied by the features that own them whenever a screen makes a
  request.
- The server states what it supports, and states it to a client that has not signed in.
- The server behaviour these requirements meet was read from the server's published source at one fixed
  version; the parts marked observed fact were also checked against Multica Cloud without a credential. Replies
  to a signed-in user have not yet been recorded.

## References

- [AGENTS.md](../../AGENTS.md#the-goal-the-experience-on-a-phone) - Source: The goal for the experience on a
  phone, which every requirement here applies to reaching the server
- The decision record on how the client is built, not yet written - Leads to: The time limits, retry timing and
  live-connection checks this document leaves to the design
