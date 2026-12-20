---
name: "prd-012-sign-in-session-recovery"
description: "Sign-in and session recovery for the first release: a person signs in to the chosen server with an emailed code or a pasted personal access token, reopens the app still signed in, online or offline, signs in again over the screen they were on when the server ends the session, signs out, and signs in to a new server without losing the old one until that sign-in succeeds."
type: "prd"
status: "draft"
---

# Sign-In and Session Recovery

## Problem

Every screen of the first release past the first one needs a signed-in session, and on a phone the session is
where most of the friction hides. Signing in means typing an email on a small keyboard and fetching a code from the
mail app on the same phone, or pasting a long token copied from another client. A session that later ends,
because it expired, was withdrawn or the account changed, is found only when the app next reaches the server. That
may happen in the middle of reading, or after days in a pocket. If the app answers with an empty sign-in screen,
it throws away the screen, the typed text and the dated copy the person was reading. If it signs the person out on
its own clock, or while offline, it locks them out of data they could still read.

prd-007 fixes the release around this step. It sets the two ways in (FR-010) and what signing out removes (FR-040).
It requires a confirmation before signing out (FR-041) and the withdrawal of a credential the server can withdraw,
with a warning when that is not confirmed (FR-043, FR-044), and it gives this document the details of those
requirements. Other documents own the email kept on the sign-in screen across upgrades and ends (FR-052, FR-053)
and the server change that completes only on sign-in to the new server (FR-048); this document takes both as they
stand. prd-003 and adr-004 fix how a refused credential is told and how one prompt opens over the screen. This
document fixes the rest: the sign-in screen and its failures, which credential the phone keeps, how a session is
kept alive and when it counts as ended, the prompt to sign in again, what signing out does with each kind of
credential, and the sign-in step of a server change.

## Goals

- A person signs in to the chosen server with an emailed code or a pasted personal access token, and every
  failure on the way says what happened and what to do next.
- A person who signed in stays signed in across starts, returns to the app and days of not opening it, for as
  long as the server keeps accepting the session, and never has to sign in again because of the phone's clock or a
  missing connection.
- A person whose session the server ends signs in again over the screen they were on, and gets back the screen,
  its dated copy and what they typed. The exception is signing in as a different account, which shows nothing of
  the previous one.
- A person who signs out after pasting a token is told when that token may still be valid on the server. A
  session from a code, which the server cannot withdraw, is removed from the phone, and this document states that
  limit plainly (Edge Cases).

## Non-Goals

- **Google sign-in.** The owner was offered it for the first release, did not pick it, and chose an emailed code and a
  pasted token instead (prd-007 FR-010). A server that offers Google sign-in is still reached by the two ways of
  FR-001. *(Basis: owner decision.)*
- **Making a personal access token from the session.** After signing in by code, the phone keeps the session the
  server returned and creates no token of its own. No permitted source publishes a way to make one from a session.
  A token made per sign-in would also appear in the person's own token list. *(Basis: owner decision; documented
  fact: tokens are created by the person in another Multica client.)*
- **Withdrawing the session on the server at sign-out.** The server cannot withdraw a session, and its own
  sign-out clears a browser's cookies and nothing a phone holds, so the app asks the server for nothing when the
  person signs out of a session. FR-060 states what the person is told, and Edge Cases states the limit. *(Basis:
  owner decision that the phone keeps the session; proposal that the app does not call the server's sign-out;
  reported facts: the server checks a session by its signature and expiry only and cannot withdraw it, and its
  sign-out clears a browser's cookies only.)*
- **Warning before a pasted token expires.** No permitted source shows how the app would read a token's expiry. An
  expired token is a refused credential like any other (FR-050). *(Basis: advice.)*
- **Extending a pasted token before it expires.** The sources disagree on whether the server extends a token on
  request, once, or by itself, and none shows how the app would read a token's expiry. Until the token check under
  Assumptions records which holds, the app asks the server for nothing about a pasted token's expiry. *(Basis:
  proposal; reported fact: a token with an expiry can be extended once, on request, within 7 days of its expiry;
  documented fact: such a token renews automatically within 7 days of its expiry.)*
- **The credential on the live connection.** The release keeps no live connection (prd-007 FR-003), so prd-003's
  rules for a credential refused on it do not apply. *(Basis: owner decision.)*
- **Creating an account or a workspace.** No screen of this release creates a workspace or onboards a new account
  (prd-009). A first sign-in that creates an account with no workspace is told by prd-007 FR-033. *(Basis: product
  request.)*
- **More than one account or server at a time.** One server and one account are signed in at once (prd-007).
  Signing in as another account replaces the previous one. *(Basis: owner decision for one server; proposal for one
  account.)*

## User Stories

### US-1: Sign in with a code from my email (P1)

As a member of a Multica workspace, I want to sign in with a code the server emails me, and enter it without
retyping it, so that signing in on a phone takes a few seconds.

**Independent test:** On a fresh install connected to a server, sign in by code once, then repeat with a wrong
code, an expired code, a request for another code too soon, and an address the server has no account for.

```gherkin
Scenario: Signing in by code
  Given a person on the sign-in screen of a server where their email has an account
  When the person enters their email and asks for a code
  And enters the code from the email
  Then the person is signed in to that server
  And the app continues to the person's workspaces
```

```gherkin
Scenario: The code is pasted or filled in by the phone
  Given a person waiting for a code on the sign-in screen
  When the person pastes the code, or accepts the code the phone offers to fill in from the email
  Then the code is entered in full without the person typing it
```

```gherkin
Scenario: A wrong code
  Given a person who asked for a code
  When the person enters a code that is not the one sent
  Then the screen says the code is not right
  And the email stays as typed, and the person can enter the code again
```

```gherkin
Scenario: An expired code
  Given a person who asked for a code more than 10 minutes ago
  When the person enters that code
  Then the screen says the code has expired
  And it offers to send a new code to the same email
```

```gherkin
Scenario: Asking for another code too soon
  Given a person who has just asked for a code
  When the person asks for another one and the server refuses it for too many requests
  Then the screen tells the person to wait, with the time they can ask again when the server gives one
  And with no time when the server gives none
```

```gherkin
Scenario: Coming back from the mail app
  Given a person who asked for a code and left the app to read it
  When the person opens the app again, even after the phone ended it
  Then the sign-in screen shows the email they typed
  And within 10 minutes of the code being sent, it offers to enter that code or to send a new one
  But after those 10 minutes, it offers only to send a new one
```

```gherkin
Scenario: An unknown email on a server that does not take new accounts
  Given a server that takes existing accounts only
  When a person enters an email with no account there and asks for a code
  Then the app shows what the server answered
  And if the server says no account exists for that email, the app says so, and to ask whoever runs the server
  But if the server answers as for a known address, the app shows that a code was sent
```

```gherkin
Scenario: No code arrives from a self-hosted server
  Given a person on the sign-in screen of a self-hosted server who asked for a code
  When the person opens the help for a code that did not arrive
  Then the help says to ask whoever runs the server for the code
  And it says that a person signed in on another Multica client can make a token there and paste it
```

### US-2: Sign in by pasting a token (P1)

As a member who is already signed in on another Multica client, I want to paste a personal access token, so that I
can sign in on my phone without waiting for mail, including on a server that sends none.

**Independent test:** Make a token in another client, paste it on the sign-in screen with spaces around it, then
paste text that is not a token, then paste a token the server refuses.

```gherkin
Scenario: Pasting a valid token
  Given a person on the sign-in screen with a personal access token for this server
  When the person pastes the token, with a space before and after it, and submits it
  Then the app checks the token with the server
  And the person is signed in, and the app continues to their workspaces
```

```gherkin
Scenario: Counterexample: something that is not a token
  Given a person on the sign-in screen
  When the person pastes their password by mistake and submits it
  Then the screen says this is not a personal access token
  And nothing is sent to the server
```

```gherkin
Scenario: A token the server does not accept
  Given a person on the sign-in screen of server B
  When the person pastes a token that server B refuses
  Then the screen says that this server did not accept the token
  And it shows the server's address and suggests checking it
  But it does not say why the token was refused
  And no sign-in prompt opens over the sign-in screen
```

```gherkin
Scenario: A token that cannot be used with the app
  Given a token the server accepts but that does not cover use from the app
  When the person pastes it and submits it
  Then the screen says the token cannot be used with the app, and where a usable one is made
  And the person is not signed in
```

### US-3: Open the app still signed in, online or offline (P1)

As a member who checks my agents now and then, I want the app to open signed in every time, even after days away
or without a connection, so that I never sign in just to read what is already on my phone.

**Independent test:** Sign in, close the app for a day, reopen it with a connection; then reopen it offline; then
set the phone's clock past the session's lifetime and reopen it.

```gherkin
Scenario: Reopening after a day
  Given a person who signed in and closed the app yesterday
  When the person opens the app with a connection
  Then the app opens signed in, on the workspace they last chose, without asking them to sign in
```

```gherkin
Scenario: Reopening offline
  Given a person who signed in and loaded their agents at 09:10
  And the phone has no connection
  When the person opens the app
  Then the app shows the agents loaded at 09:10, with that time
  And it does not ask the person to sign in
```

```gherkin
Scenario: Counterexample: the phone's clock does not end a session
  Given a person signed in to a server that still accepts their session
  And the phone's clock is set past the session's lifetime
  When the person opens the app
  Then the app opens signed in
```

```gherkin
Scenario: Counterexample: a clock set back does not stop renewal
  Given a person whose session was last renewed today
  And the phone's clock is then set back a year
  When the person opens the app every day for the session's whole lifetime
  Then the app keeps asking the server to renew the session
  And the person is never asked to sign in again because the session ran out
```

```gherkin
Scenario: The session is renewed without the person noticing
  Given a person whose session the server is ready to renew
  When the person opens the app with a connection
  Then the person stays signed in and sees no message about it
  And the session lasts longer than it would have without the app being opened
```

### US-4: Sign in again over the screen I was on (P1)

As a member whose session the server has ended, I want to sign in again without leaving the screen I was on, so
that I lose neither my place, nor what I was reading, nor what I typed.

**Independent test:** On a screen with a dated copy, have the server refuse the credential, sign in again as the
same account; repeat and sign in as another account; repeat and dismiss the prompt. No screen of this release has
both typed text and a request the server can refuse, so typed text is not part of this test (Assumptions).

```gherkin
Scenario: Signing in again as the same account
  Given a person on a screen with a dated copy
  When the server refuses the person's credential on a refresh
  Then a sign-in prompt opens over the screen, which stays visible behind it
  And the prompt names the account signed in before and has its email filled in
  And after the person signs in as the same account, the prompt closes
  And the screen shows what they were reading, on the same workspace, and loads again
```

```gherkin
Scenario: Signing in again as another account
  Given a person reading the agents of "Borealis" as account A
  When the server refuses the credential, and the person signs in again in the prompt as account B
  Then nothing loaded for account A is shown
  And the app continues as after a first sign-in of account B
```

```gherkin
Scenario: Dismissing the prompt
  Given a person shown the sign-in prompt over a screen with a dated copy
  When the person dismisses the prompt
  Then the dated copy stays readable with its time
  And the screen says the person is signed out, with "sign in again" one tap away
```

```gherkin
Scenario: A session that ended while the phone was offline
  Given a person whose session the server ended while the phone had no connection
  When the person opens the app offline
  Then the app shows the dated copy with its time and no prompt
  And when the connection returns and the first request is refused, one sign-in prompt opens
```

```gherkin
Scenario: The prompt with the screen reader on
  Given a person using the phone's screen reader on a screen whose request was just refused for the credential
  When the sign-in prompt opens
  Then the screen reader moves into the prompt and does not read the screen behind it
  And when the prompt closes, the screen reader returns to the screen
```

### US-5: Sign out and know what is left on the server (P2)

As a member handing over or resetting my phone, I want to sign out and be told plainly whether anything I used is
still valid on the server, so that I know whether there is something left to do elsewhere.

**Independent test:** Sign out once after signing in by code and once after pasting a token, the second time also
with the server unreachable.

```gherkin
Scenario: Signing out of a session from a code
  Given a person who signed in by code
  When the person signs out and confirms
  Then the app asks the person to sign in, naming the same server
  And it shows no warning that anything may still be valid on the server
```

```gherkin
Scenario: Signing out after pasting a token
  Given a person who signed in by pasting a token
  When the person signs out and confirms, with the server reachable
  Then the server refuses that token afterwards
```

```gherkin
Scenario: Signing out after pasting a token, with the server unreachable
  Given a person who signed in by pasting a token
  When the person signs out and confirms, and the server cannot be reached
  Then the app asks the person to sign in, naming the same server
  And it says the token may still be valid on the server, and that it can be withdrawn from another client
```

### US-6: Sign in to a new server without losing the old one (P2)

As a member following my team to a new server, I want to sign in to it as the last step of the change, and back
out if I cannot, so that a change I did not finish leaves me where I was.

**Independent test:** Signed in to server A, start a change to server B, cancel at B's sign-in; start again and
sign in to B.

```gherkin
Scenario: Cancelling at the new server's sign-in
  Given a person signed in to server A, changing to server B
  When the person reaches B's sign-in and cancels
  Then the person is still signed in to server A, on the same workspace
  And A's agents can still be read and refreshed
```

```gherkin
Scenario: Counterexample: the old credential is never sent to the new server
  Given a person signed in to server A, changing to server B
  When the person signs in to B
  Then server B receives only what the person entered on B's sign-in screen
  And never the credential of server A
```

```gherkin
Scenario: Completing the change
  Given a person signed in to server A, on B's sign-in screen
  When the person signs in to B
  Then the person is signed in to B
  And nothing loaded from server A is shown
```

## Requirements

Each requirement ends with its basis, in prd-007's terms. An **owner decision** was settled by the product owner,
in their own words or by merging the document that states it. A **product request** was asked for by the product
owner or follows from the project's stated goal for the phone experience, and is not yet accepted. A **reported
fact** is behaviour of the Multica server read from its published source at commit
`be5fae261f61658f8b14e95e3c49c6b7b00f2d0c`, unless the requirement names another locator: a fact taken from
adr-004 names adr-004 and the upstream commit adr-004 gives for it, and a fact taken from prd-009 names prd-009.
Each fact is cited with the commit it was read at, as [adr-006](adr-006-clean-room-compatibility.md) decision 1
requires. A **documented fact** is behaviour stated in Multica's public
documentation, which carries no version, as read on 2026-12-20 on the page "Authentication and tokens"
(multica.ai/docs/auth-tokens). A **proposal** is added by this document and awaits the owner. **Advice** is a
recommendation of the project's advisor, applied within the owner's decisions; like a proposal, it awaits the
owner. Nothing here is accepted until the owner approves this document.

A requirement marked **pending verification** depends on a server reply no permitted source has recorded yet. It
names the check under Assumptions that records it, and its wording may change once that check has run. An
**assumption** is reasoning this document relies on that no source records; it is listed under Assumptions.
FR-035 was withdrawn in the second revision of this document, and its number is not reused.

**What this document fixes, and what applies as it stands.** prd-007's owner table gives this document the
details of prd-007 FR-010, FR-040, FR-041, FR-043 and FR-044, which it fixes without restating them. Of prd-007
FR-052, it fixes only what FR-052 leaves to it, the offer to enter a code already sent (FR-017). prd-007 FR-048,
FR-052 and FR-053 belong to other documents and apply as they stand: this document states only the sign-in step
of a server change (FR-070, FR-071) and what sign-in provides when a change completes (FR-072). prd-003
FR-009, FR-016 to FR-019, FR-023 to FR-025, FR-059, FR-069, FR-070, FR-073, FR-074 and NFR-005, adr-004 decisions
11 to 13, prd-005 FR-038 and FR-047, and prd-009 FR-051 to FR-055 also apply as they stand.
Sending a code, checking a code and checking a token are actions under prd-003 FR-059 and FR-009: each shows at
once that it is running, and on failure keeps what the person entered.

**The sign-in screen**

- **FR-001:** WHEN sign-in opens for a server, THE SYSTEM SHALL offer exactly two ways to sign in: with a code the
  server emails, and by pasting a personal access token. *(Basis: owner decision, prd-007 FR-010.)*
- **FR-002:** THE SYSTEM SHALL name, on the sign-in screen and in the prompt of FR-050, the server being signed in
  to: "Multica Cloud", or the address of a self-hosted server. *(Basis: proposal: FR-033 asks the person to check
  the address, and a server change (FR-070) needs the two servers told apart.)*
- **FR-003:** WHILE the app has connected at least once, THE SYSTEM SHALL offer on the sign-in screen a one-tap way
  to the connection, as prd-005 FR-067 asks of this feature. *(Basis: owner decision, by the merge of prd-005.)*
- **FR-004:** WHERE the server states that it takes no new accounts, THE SYSTEM SHALL say on the sign-in screen,
  before the person asks for a code, that this server takes existing accounts only. *(Basis: advice; reported
  fact: the server's public configuration states whether it takes new accounts.)*

**Signing in with a code**

- **FR-010:** WHEN the person submits an email, THE SYSTEM SHALL ask the server to send a code to it, and once the
  server accepts, show the code entry, naming the email the code was sent to. *(Basis: owner decision for the
  emailed code; reported fact: the server sends a code to an email on request.)*
- **FR-011:** WHEN the person enters a code the server accepts, THE SYSTEM SHALL complete the sign-in and keep the
  session the server returned as the person's credential, and SHALL create no other credential from it. *(Basis:
  owner decision; reported fact: a code the server accepts returns a session and the account.)*
- **FR-012:** THE SYSTEM SHALL accept a code pasted into the code entry, and, WHERE the phone offers to fill in
  the code from the email, accept that offer, entering the code in full in one action either way. *(Basis: product
  request. Pending verification: the code check, for the code's length and characters.)*
- **FR-013:** IF the server refuses the code as wrong, THEN THE SYSTEM SHALL say that the code is not right, keep
  the email, and let the person enter a code again. *(Basis: product request. Pending verification: the code
  check.)*
- **FR-014:** IF the server refuses the code as expired, THEN THE SYSTEM SHALL say that the code has expired and
  offer to send a new code to the same email. *(Basis: product request; reported fact: a code expires 10 minutes
  after it is sent. Pending verification: the code check, for how the server tells an expired code from a wrong
  one.)*
- **FR-015:** WHILE the code entry shows, THE SYSTEM SHALL offer to send a new code to the same email, and to go
  back and change the email. *(Basis: product request for resending; proposal for changing the email.)*
- **FR-016:** IF the server refuses a request to send a code, or a code, for too many requests, THEN THE SYSTEM
  SHALL tell the person to wait as prd-003 FR-023 to FR-025 state, showing when they can try again where the server
  states a wait and no time where it states none. THE SYSTEM SHALL count the wait from the time the server states,
  as adr-004 decision 12 does, even where that is longer than the server requires. The screen reader reads the
  time with the message. *(Basis: advice; reported facts, from adr-004's release record, upstream `9a71bcf`: the
  limit on each address states the length of its whole window, not the time left; the refusal after too many
  failed codes states the time left; the refusal of another code asked too soon states none. Pending verification:
  the code check.)*
- **FR-017:** WHEN the sign-in screen shows again an email kept under prd-007 FR-052 or FR-053 for which a code was
  sent less than 10 minutes before, THE SYSTEM SHALL offer both to enter the code already sent and to send a new
  one; once those 10 minutes have passed, it SHALL offer only to send a new one. A code entered anyway after its
  expiry is told by FR-014. *(Basis: proposal: the person who left to read their mail comes back with the code in
  hand, and prd-005 FR-038 brings them back to sign-in; reported fact: a code expires 10 minutes after it is
  sent. Pending verification: the code check, for the 10 minutes.)*
- **FR-018:** IF the server answers a request to send a code with a refusal that tells an email with no account on
  a server that takes no new accounts, THEN THE SYSTEM SHALL say that no account exists for that email on this
  server, and to ask whoever runs the server. WHERE the server answers such an email as it answers a known one, THE
  SYSTEM SHALL show the code entry of FR-010 as for any email. *(Basis: owner decision, to show what the server
  says. Pending verification: the closed sign-up check, for which of the two the server does.)*
- **FR-019:** WHERE the server is self-hosted, THE SYSTEM SHALL offer, from the code entry, help for a code that
  did not arrive: to ask whoever runs the server for the code, or, for a person signed in on another Multica
  client, to make a token there and paste it. The help is shown on request, not as permanent text. *(Basis:
  advice; reported fact: a self-hosted server with no mail set up prints the code where only its operator can
  read it.)*
- **FR-020:** IF the server refuses a code or a request for one because the account is deleted, disabled or not
  allowed on that server, THEN THE SYSTEM SHALL tell which of these applies as prd-003 FR-017 and FR-019 do, and
  SHALL NOT offer to send another code. Until adr-004's HYP-001 is resolved, a disabled account is told as "not
  allowed", with no next step, as adr-004 decision 11 states. *(Basis: proposal; reported fact, from adr-004
  decision 11, upstream `9a9818f`: a disabled account is reported with its own code only on the Google sign-in
  route. Pending verification: the code check, for these replies on the code routes, and adr-004 HYP-001.)*

**Signing in with a pasted token**

- **FR-030:** WHEN the person submits a pasted token, THE SYSTEM SHALL remove the spaces and line breaks around it
  before anything else. *(Basis: advice.)*
- **FR-031:** IF a submitted token does not begin with `mul_`, THEN THE SYSTEM SHALL say that this is not a
  personal access token, and SHALL send nothing to the server. *(Basis: advice, so that a password pasted by
  mistake never leaves the phone; documented fact: personal access tokens begin with `mul_`.)*
- **FR-032:** WHEN the person submits a token that begins with `mul_`, THE SYSTEM SHALL check it with the server by
  a signed-in request that returns the account, and keep it as the person's credential and complete the sign-in
  only if the server accepts it. *(Basis: advice; reported fact, from prd-009 FR-051's basis: the server's
  signed-in account request returns the account's identifier for a session or a personal access token; documented
  fact: the public page gives the signed-in account request as its example of a request with a bearer credential.
  Pending verification: the token check.)*
- **FR-033:** IF the server refuses the credential when a pasted token is checked, THEN THE SYSTEM SHALL say that
  this server did not accept the token, show the server's address and suggest checking it, and SHALL NOT say that
  the token belongs to another server, has expired or was withdrawn. *(Basis: advice; assumption, until the token
  check records it: the server gives the same refusal for each of these, so the app cannot tell them apart.
  Pending verification: the token check.)*
- **FR-034:** IF the server refuses the check of a pasted token (FR-032) because the token does not cover use from
  the app (prd-003 FR-019), THEN THE SYSTEM SHALL keep nothing, and say where the token was pasted that it cannot
  be used with the app, and where in another Multica client a personal access token is made. WHEN the check
  succeeds, THE SYSTEM SHALL complete the sign-in under FR-032, whatever the token is bound to, and apply prd-009
  to the workspace list the server returns, a list of one workspace included. Until adr-004's HYP-001 is resolved,
  the refusal is told as "not allowed", with no next step, as adr-004 decision 11 states, so the message of this
  requirement cannot be shown before then. *(Basis: advice: the app cannot tell what a token is bound to, only how
  the server answers its check, so the server's answer decides; documented fact: a token bound to one workspace
  serves the Multica tools for agents and cannot call the regular requests. Pending verification: the token check,
  for which kinds of token exist and how each is answered, and adr-004 HYP-001.)*

**Staying signed in**

- **FR-040:** WHEN the app starts with a credential on the phone, THE SYSTEM SHALL open as signed in, on the screen
  prd-007 and prd-009 state, without asking the person to sign in and without first checking the credential with
  the server. The first request the app makes, renewal or load, is the check. *(Basis: advice, following
  prd-007 NFR-004, which shows the dated copy without waiting for the server.)*
- **FR-041:** THE SYSTEM SHALL treat a session as ended only when the server refuses the credential (prd-003
  FR-016), and never because of the phone's clock or the lifetime the server stated. *(Basis: owner decision.)*
- **FR-042:** WHILE the phone has no connection, THE SYSTEM SHALL NOT ask the person to sign in, and SHALL keep
  showing the dated copy of prd-007 FR-021, whatever time has passed since the last request. *(Basis: owner
  decision.)*
- **FR-043:** WHEN the app starts or returns to the foreground while signed in with a session from a code, THE SYSTEM
  SHALL ask the server to renew the session, but only if the interval the server last stated for asking again has
  passed, or none has been stated yet. IF the time of the server's last answer is later than the phone's clock now
  shows, THEN THE SYSTEM SHALL treat the interval as passed. It SHALL NOT ask on a timer while the app stays open.
  *(Basis: advice for when to ask; proposal for the clock set back, so that the phone's clock cannot stop renewal
  (FR-041); reported facts: the server renews a session only in the second half of its lifetime, 30 days by default,
  and states how long to wait before asking again, 3 days by default. Pending verification: the renewal check.)*
- **FR-044:** WHEN the server returns a renewed session, THE SYSTEM SHALL keep it in place of the previous one,
  without telling the person. *(Basis: advice; reported fact: the server's renewal returns a new session only when
  it renews, with the time the session expires and how long to wait before asking again. Pending verification:
  the renewal check.)*
- **FR-045:** IF a renewal fails because the server cannot be reached, takes too long, refuses it for too many
  requests, has a problem or cannot check the credential for now, or its reply cannot be read, THEN THE SYSTEM
  SHALL tell the person nothing, and ask again at the next moment of FR-043. A refused credential is handled by
  FR-050. A deleted account, a disabled one, or one not allowed on the server is told on the screen the person is
  on, as prd-003 FR-017 and FR-019 state. *(Basis: advice for the silent failures and the refused credential;
  proposal for telling a deleted, disabled or not-allowed account. Pending verification: the renewal check, for
  those three replies to a renewal, and adr-004 HYP-001, for the disabled account.)*
- **FR-046:** THE SYSTEM SHALL keep the credential on the phone where no other app can read it. *(Basis: product
  request.)*
- **FR-047:** THE SYSTEM SHALL send a credential only to the server it was obtained from. *(Basis: advice; it
  follows prd-003 FR-002 and prd-007 FR-048.)*

**Signing in again**

- **FR-050:** IF the server refuses the credential the phone keeps (prd-003 FR-016), THEN THE SYSTEM SHALL open a
  sign-in prompt over the screen the person is on, and keep that screen, its dated copy and what the person typed
  on it in place behind the prompt. A refusal of a code or of a pasted token while it is checked during a sign-in,
  on the sign-in screen or in the prompt, is not such a refusal, and is told by FR-013, FR-014 or FR-033 where it
  happened. *(Basis: owner decision for a prompt; owner decision, by the merge of adr-004, decision 13.)*
- **FR-051:** THE SYSTEM SHALL offer in the prompt both ways of FR-001, with the requirements of this document for
  each, and name in it the email of the account signed in before, filled in and editable in the email field, where
  the phone knows it. *(Basis: advice for both ways in the prompt; proposal for the named account: signing in as
  another account removes the previous account's data with no undo (prd-009 FR-051), so the prompt shows which
  account was signed in.)*
- **FR-052:** WHILE the prompt is open, THE SYSTEM SHALL move the screen reader's focus into it and hide the screen
  behind it from the screen reader, and WHEN it closes, return the focus to that screen. *(Basis: owner decision,
  by the merge of adr-004: decision 13's constraint on the sign-in feature.)*
- **FR-053:** WHILE the prompt is open, and until a sign-in in it completes, THE SYSTEM SHALL keep on the phone the
  data of the account signed in before. *(Basis: owner decision.)*
- **FR-054:** WHEN a sign-in in the prompt completes as the account signed in before, THE SYSTEM SHALL close the
  prompt, show the screen the person was on, restore what they typed, and load the screen's failed reads again,
  as prd-003 FR-016 and FR-073 and adr-004 decision 13 state. *(Basis: owner decision.)*
- **FR-055:** WHEN a sign-in in the prompt completes as another account, as prd-009 FR-051 compares them, THE
  SYSTEM SHALL show neither the screen the person was on nor what they typed, and continue as after a first sign-in
  of that account. The previous account's data is removed as prd-009 FR-051 states, and what the person typed is
  removed with it. *(Basis: owner decision.)*
- **FR-056:** WHEN the person dismisses the prompt, THE SYSTEM SHALL keep the dated copy readable with its time, and
  show on the screen that the person is signed out, with "sign in again" as its next step, which opens the prompt
  again. *(Basis: owner decision for the dated copy; owner decision, by the merge of adr-004, decision 13.)*
- **FR-057:** WHEN a sign-in in the prompt completes and its reply carries the identifier of the account, THE SYSTEM
  SHALL keep that identifier as prd-009 FR-053 requires and compare the accounts at once, under prd-009 FR-051 or
  FR-054, holding nothing. WHILE the account is still unknown after such a sign-in, because its reply carried no
  identifier and the request of prd-009 FR-053 has not yet succeeded, THE SYSTEM SHALL show neither the screen the
  person was on nor what they typed, and SHALL keep what they typed with the data prd-009 FR-052 holds. WHEN prd-009
  FR-054 then finds another account, or finds that the account signed in before was never known, THE SYSTEM SHALL
  remove what they typed with that data, as it does at sign-out and at a server change (prd-009 FR-055). WHEN prd-009
  FR-054 finds the same account, THE SYSTEM SHALL return the person to the screen they were on, with what they typed,
  unless they have chosen a workspace or opened another screen since; in that case it SHALL leave them where they are,
  and keep what they typed for its screen, to show it when they next open that screen. *(Basis: advice following the
  owner decision that signing in again as the same account restores the screen and what was typed: an identifier the
  server returns with the sign-in is learned, since prd-009 FR-053 exists to learn it and prd-009 FR-052 holds data
  only against an unconfirmed account; an account learned a moment later is the same case, and the guard is the one
  prd-009 FR-054 applies to the chosen workspace. A pasted token never reaches the hold, since its check under FR-032
  is the account request. Reported fact: a code the server accepts returns the account. Pending verification: the code
  check, for whether that account carries its identifier at both bounds of the range (adr-006 decision 13). Its
  typed-text clause has no case to test in this release, for the reason under Assumptions, so SC-027 checks the screen
  and the chosen workspace only.)*

**Signing out**

- **FR-060:** WHEN the person signs out while the credential is a session from a code, THE SYSTEM SHALL complete
  the sign-out of prd-007 FR-040 without asking the server for anything and without warning that the session may
  still be valid. *(Basis: owner decision that the phone keeps the session from a code; advice for showing no
  warning, since the app made no other copy and prd-007 FR-040 removes the one it kept; reported fact: the server
  cannot withdraw a session. The limit is stated under Edge Cases.)*
- **FR-061:** WHEN the person signs out while the credential is a pasted token, THE SYSTEM SHALL withdraw it on the
  server as prd-007 FR-043 states, and apply prd-007 FR-044 when the withdrawal is not confirmed. *(Basis: owner
  decision, by the merge of prd-007; reported fact: a withdrawn token is refused afterwards. Pending verification:
  the token check, for the withdrawal and its reply.)*
- **FR-062:** WHEN the person signs out, THE SYSTEM SHALL also remove the email kept on the sign-in screen, the
  record that a code was sent to it, and the email of FR-051, so that the sign-in screen opens empty. *(Basis:
  proposal: signing out is how a phone is handed over.)*

**Signing in during a server change**

- **FR-070:** WHEN sign-in opens as the last step of a change from one server to another, THE SYSTEM SHALL name the
  new server (FR-002) and offer to cancel the change, which returns the person to the previous server as prd-007
  FR-048 states. *(Basis: proposal, following prd-007 FR-048.)*
- **FR-071:** WHILE a server change has not completed, THE SYSTEM SHALL keep the credential of the previous server,
  use it only with that server, and send what the person enters on the new server's sign-in only to the new
  server. *(Basis: advice, following prd-007 FR-048 and this document's FR-047.)*
- **FR-072:** WHEN the sign-in to the new server completes, THE SYSTEM SHALL complete the change under prd-007
  FR-048, and remove what the server replacement document states for the previous server. WHERE that document
  requires a pasted token of the previous server to be withdrawn when the change completes, THE SYSTEM SHALL
  withdraw it on that server as FR-061 does at sign-out, and tell the person as prd-007 FR-044 states when the
  withdrawal is not confirmed. Whether a change uses them is that document's to state, not this one's. *(Basis:
  advice, following prd-007 FR-048, FR-043 and FR-044 and prd-003 FR-071. Proposed to the server replacement
  document, not decided here: withdraw a pasted token of the previous server on that server when the change
  completes, as at sign-out, since a completed change removes the token from the phone as sign-out does; the cost
  is that a token the person also uses elsewhere stops working, the cost prd-007 FR-043 accepts at sign-out.)*

**Qualities**

- **NFR-001:** THE SYSTEM SHALL let a person sign in both ways, read every message of this document, and sign in
  again in the prompt, with the phone's screen reader on; the screen reader reads the time of a wait with its
  message (FR-016), and announces when the wait has passed. *(Basis: proposal, extending prd-007 NFR-001.)*
- **NFR-002:** THE SYSTEM SHALL show every message of this document in full at the phone's largest text size.
  *(Basis: proposal.)*
- **NFR-003:** THE SYSTEM SHALL let the phone offer the person's saved email in the email field, and keep the
  keyboard of each field suited to it: an email keyboard for the email, a number keyboard for a code made of
  digits only. *(Basis: proposal. Pending verification: the code check, for whether the code is digits only.)*

## Edge Cases

- **Known limit: a session from a code cannot be withdrawn.** The server checks a session by its signature and
  expiry only, so signing out removes the phone's copy (prd-007 FR-040) and leaves the session valid on the server
  until it expires, 30 days after its last renewal by default. Anyone who copied it from the phone before then
  could still use it. The app made no other copy, so it shows no warning (FR-060); a pasted token, which exists
  elsewhere too, keeps the warning of prd-007 FR-044.
- **A refusal during sign-in.** A wrong code or a refused pasted token is told where it was entered, on the
  sign-in screen or in the prompt (FR-013, FR-033), and never opens a prompt of FR-050 over it.
- **A self-hosted server with no mail, and no other client signed in.** The person cannot sign in without the
  operator, who can pass on the code within its 10 minutes. This is prd-007's known limit, and it stands. FR-019
  points to it on request, since the app cannot tell that a server sends no mail.
- **The session expires on the server while the phone is offline for weeks.** The dated copy stays readable, with
  its time, until the server is reached (FR-042). The first refused request then opens the prompt. The trade-off is
  that the last account's dated copy stays readable on the phone after its session ended, until someone signs in
  or out.
- **The phone's clock is wrong.** A session ends only on the server's refusal (FR-041). A clock set forward makes
  the app ask for renewal early, which the server answers without renewing; a clock set back is treated as the
  interval having passed (FR-043), so renewal does not stop.
- **A late refusal for a credential already replaced.** A request sent before the person signed in again and
  refused after is ignored, as adr-004 decision 13 states, and opens no second prompt.
- **Several requests refused at once.** One prompt opens (prd-003 FR-074).
- **A long wait after too many requests.** Where the server states the length of its whole window, the person may
  wait longer than needed (FR-016). The window's length on Multica Cloud is not recorded; if the code check finds it
  long, FR-016 is revisited.
- **Uninstalling and installing again.** The phone keeps no credential across an uninstall, so this is a first
  install (prd-007). Whether the phone's backup brings back data the app keeps outside protected storage is
  untested, and belongs to the upgrade checks of the automated releases document.
- **A pasted token bound to one workspace.** The app does not know what a token is bound to. The server's answer
  to its check decides (FR-034): refused, it is not kept; accepted, the workspace list holds what the server
  returns, and prd-009 SC-012 checks a list of one.
- **A pasted token for another server.** It is refused as any token the server does not accept (FR-033). The
  address on the screen is how the person finds the mistake.
- **An account deleted and recreated with the same email.** It is another account (prd-009 FR-051), so signing in
  again with it shows nothing of the old one (FR-055).
- **A first sign-in on Multica Cloud with a new email.** Where the server creates the account, it has no
  workspace, and prd-007 FR-033 tells the person so. Whether Cloud creates it is not recorded.

## Key Entities

- **Credential:** what the phone sends to prove who the person is: a session, or a personal access token. One is
  held at a time, for one server.
- **Session:** the credential the server returns after a code. It has a lifetime the server sets, can be renewed
  in its second half, and cannot be withdrawn.
- **Personal access token:** a credential the person makes in another Multica client and pastes. It may have an
  expiry, and can be withdrawn.
- **Code:** a short-lived code the server emails for one sign-in.
- **Account:** the Multica account a credential belongs to, told apart from another by the identifier the server
  gives it (prd-009 FR-051).
- **Sign-in prompt:** the sign-in shown over the current screen when the server refuses the credential.
- **Server change:** moving from one server to another, which completes only on sign-in to the new one.

## Success Criteria

A success criterion that checks a requirement marked pending verification is pending verification with it, and
its wording may change once the check under Assumptions has run. These are SC-001, SC-002, SC-003, SC-010, SC-011,
SC-013, SC-017, SC-019, SC-022, SC-023, SC-024, SC-026, SC-027 and SC-029; SC-023, SC-024 and SC-026 also wait
on adr-004's HYP-001.

- **SC-001:** On a fresh install, a tester signs in by code and reaches their workspaces, once against Multica
  Cloud and once against a self-hosted server inside the supported range. On each, the code is entered once by
  pasting it and once by the phone's offer to fill it in, without typing it; where the phone makes no such offer,
  the check records that.
- **SC-002:** A tester signs in by pasting a valid token surrounded by spaces. Pasting a value without the token
  prefix shows that it is not a token, and the server's request log shows no request for it. Pasting a withdrawn
  token shows that the server did not accept it, with the server's address, and opens no sign-in prompt over the
  sign-in screen; a wrong code there opens none either.
- **SC-003:** A wrong code, an expired code, and a code or resend refused for too many requests each show their own
  message from FR-013, FR-014 or FR-016. The email stays as typed, and the wait is shown only where the server
  states one.
- **SC-004:** A tester who signed in and closed the app for a day reopens it signed in, with no prompt, once with
  a connection and once without.
- **SC-005:** With the phone's clock moved past the session's lifetime while the server still accepts the session,
  the app opens signed in and loads.
- **SC-006:** With the session refused by the server while the phone is offline, reopening shows the dated copy
  with its time and no prompt; on reconnecting, the first refused load opens exactly one prompt.
- **SC-007:** After a refused credential, signing in again as the same account returns to the same screen and
  workspace and loads it again; signing in as another account shows no screen, text or data of the first.
- **SC-008:** Dismissing the prompt leaves the dated copy readable with its time, and one tap on "sign in again"
  opens the prompt.
- **SC-009:** After signing in by code, the person's token list in another Multica client has no new token, and
  signing out shows no warning about anything still valid.
- **SC-010:** Signing out after pasting a token meets prd-007 SC-026, and the sign-in screen then opens with no
  email and no offer to enter a code already sent, also when a code had been sent before signing out.
- **SC-011:** On a self-hosted server whose operator has set a short session lifetime, such as two days, a tester
  opens the app with a connection after half that lifetime: the session is renewed with no message, and its expiry
  moves later. With the app then left open in the foreground past the interval the server stated, the server's request
  log shows no renewal until the app is sent to the background and brought back; this clause is checked with a
  recorded renewal reply that states a short interval, since the interval a short lifetime gives is not recorded. A
  renewal made to fail by an unreachable server, by a refusal for too many requests, by a server problem or by an
  unreadable recorded reply shows nothing, and is tried again on the next start.
- **SC-012:** A server change cancelled on the new server's sign-in leaves the tester signed in to the first server
  (prd-007 SC-020); during the change, the new server's request log shows no request carrying the first server's
  credential.
- **SC-013:** In a pass with the screen reader on, a tester signs in both ways and signs in again in the prompt;
  focus moves into the prompt, the screen behind it is not read, and focus returns on close. After a refusal for
  too many requests that states a wait, the tester hears the time with the message, and hears when the wait has
  passed.
- **SC-014:** At the largest text size, every message of this document shows in full.
- **SC-015:** On a self-hosted server, the help for a code that did not arrive names asking whoever runs the server
  and pasting a token.
- **SC-016:** On a server that takes existing accounts only, the sign-in screen says so before a code is asked
  for; on a server that takes new accounts, it does not.
- **SC-017:** A tester who asked for a code, left for the mail app and had the app ended by the phone, comes back
  to the sign-in screen with the email shown, and signs in with the code already sent. Coming back more than 10
  minutes after the code was sent, the screen offers only to send a new code.
- **SC-018:** After the app's first connection, one tap on the sign-in screen opens the connection.
- **SC-019:** On the server of SC-011, after a renewal, the phone's clock is set back a year; opening the app after
  the interval the server stated asks for renewal again, and the session is renewed.
- **SC-020:** On a server that offers Google sign-in, the sign-in screen and the prompt each offer the emailed code
  and the pasted token, and no other way to sign in.
- **SC-021:** On the code entry, sending a new code to the same email delivers a new code, and going back lets the
  tester change the email and ask for a code for it.
- **SC-022:** On a server that takes no new accounts, asking for a code for an email with no account shows what
  FR-018 states for the server's answer.
- **SC-023:** Asking for and entering a code for a deleted account says the account was deleted, for a disabled
  account says it is not allowed, and for an account not allowed on the server says so, each with no offer of a new
  code.
- **SC-024:** A pasted token the server refuses as not covering use from the app is not kept, and the tester is not
  signed in; once adr-004's HYP-001 is resolved, the message of FR-034 is shown where the token was pasted. A token
  the server accepts with one workspace is checked by prd-009 SC-012, not here.
- **SC-025:** On a phone, the credential is not found in a copy of the app's data made with the phone's own backup,
  nor readable by another app the tester installs.
- **SC-026:** A renewal answered as a deleted account says so on the screen the tester is on, with no prompt; one
  answered as a disabled account or one not allowed on the server says that it is not allowed, with no prompt.
- **SC-027:** After a refused credential on the agents screen of a chosen workspace, the tester signs in again in
  the prompt as the same account by code, with a recorded sign-in reply that carries no account identifier and the
  request for the account of prd-009 FR-053 made to fail. When the account request later succeeds with the tester
  still where the sign-in left them, the agents screen of the same workspace is shown again; when the tester has
  chosen a workspace or opened another screen before it succeeds, they stay where they are. With a sign-in reply
  that carries the identifier, and the account request still made to fail, the agents screen of the same workspace
  is shown at once, with no hold.
- **SC-028:** The sign-in screen names "Multica Cloud" when signing in to Multica Cloud, and the server's address
  when signing in to a self-hosted server; the prompt of FR-050 names the server whose credential was refused; and
  the sign-in that ends a server change names the new server, not the previous one.
- **SC-029:** On the sign-in screen, the email field offers the email the phone has saved for the person and opens
  an email keyboard, and the code entry opens a number keyboard where the code is made of digits only.
- **SC-030:** After the credential of an account signed in by code is refused, the prompt names that account's
  email and has it filled in, and the tester can change it before asking for a code.

## Assumptions

- The standing of the documents this one builds on is in conflict, and this document records it rather than
  settles it. prd-007's Assumptions treat the owner's merge as acceptance of prd-003 and adr-004, and the owner
  merged prd-005, prd-007 and prd-009 too, while every one of their status lines still reads draft, or proposed
  for adr-004. adr-006, whose acceptance the owner recorded, calls prd-003 a draft and adr-004 proposed, and says
  neither is settled; yet adr-006's own status line reads proposed too, and its decisions 4 and 16, which the
  checks below rely on, are labelled "Proposed" within it. This document uses all of them as they stand and amends
  none of them.
- Four checks of recorded exchanges have not been run. Under adr-006 decision 13, each is recorded at both bounds of
  the supported range, each bound a release named by tag and full commit SHA, today Multica `v0.15.0`
  (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`) and Multica `v0.17.0` (`1d0a81802feb37dd60091fd7c365a6035c1ed99e`), as
  the range file of adr-006 decision 16 holds them; when a bound moves, the checks follow the file. A recording from
  Multica Cloud never stands for a bound: it is kept only as a fixture dated with the day it was recorded, as adr-006
  decision 4 states, and serves the acceptance passes on Cloud of prd-007 NFR-003. Each check uses a test account:
  - **The code check:** asking for a code and checking it, with a wrong code, a code older than 10 minutes, another
    code asked too soon, too many failed codes, and a deleted account, a disabled account and an account not allowed
    on the server, recording each reply on sending and on checking a code and any stated wait, and whether the reply
    to an accepted code carries the account's identifier at both bounds of the range (adr-006 decision 13). FR-012 to
    FR-014, FR-016, FR-017, FR-020, FR-057 and NFR-003 depend on it.
  - **The renewal check:** renewing a fresh session, a session past half its lifetime, and an expired one; and a
    renewal for an account the operator has deleted, one disabled and one not allowed on the server. FR-043 to
    FR-045 depend on it. Those three replies come from the client's shared mapping (adr-004 decision 11), so under
    adr-006 decision 13 they are recorded once for the client, not as outcomes of this feature; the renewal check
    records them on the renewal request only to set up SC-026.
  - **The token check:** checking a valid, a withdrawn and an expired token; checking a token of each kind the
    token settings of another Multica client offer, including one bound to one workspace and one whose scopes do
    not cover the regular requests, and recording how each is answered; withdrawing a token and checking it again;
    and whether, and from which release, a token close to expiry is extended on request or by itself. FR-032 to
    FR-034 and FR-061 depend on it, and so does the Non-Goal on extending a pasted token.
  - **The closed sign-up check:** asking for a code for an unknown email on a server that takes no new accounts.
    FR-018 depends on it.
- **Where the outcome list sits.** The full list of outcomes this feature relies on, failures included, which
  adr-006 decision 13 asks for, sits in the decision record that answers this document, beside the routes and the
  release each first appears in that adr-006 decision 9 asks for, since each outcome belongs to a route and this
  document names no route. Failures the client's shared mapping already tells (adr-004 decision 11) are recorded
  once for the client, not there.
- **Outcomes that need an operator setting.** Each of these is recorded at both bounds on a server set up with the
  setting, and the setting is named with the exchange. If a bound's release does not offer the setting, the
  outcome is named in that decision record as not proven at that bound, with that reason:
  - a session in the second half of its lifetime, and an expired session (FR-043, FR-044, SC-011, SC-019): the
    default lifetime of 30 days puts the second half 15 days after sign-in, so the server is set to a short
    session lifetime;
  - a server that takes no new accounts (FR-004, FR-018, SC-016, SC-022): sign-up is closed by the operator;
  - a self-hosted server with no mail (FR-019, SC-015): the operator sets up no mail, and the code is read from
    the server's output;
  - the interval the server states for asking again (SC-011): its length under a short lifetime is not recorded,
    so the no-timer clause of SC-011 uses a recorded renewal reply that states a short interval;
  - the refusal for too many requests on one address (FR-016, SC-003): only this limit needs the shared store the
    operator sets up, and the server sends it only then. The refusal after too many failed codes and the refusal of
    another code asked too soon need no such store, and are recorded at both bounds whatever the store;
  - an account the operator has deleted, one disabled, and one not allowed on the server (FR-020, FR-045, SC-023,
    SC-026): each exists only once the operator acts on a test account. Their replies to sending and to checking a
    code are recorded in the code check; where a reply comes from the client's shared mapping (adr-004 decision
    11), it is recorded once for the client, and the code check records it only to set up SC-023;
  - a server that offers Google sign-in (SC-020): the operator sets up Google sign-in.
- **Pending verification: which kinds of token exist, and how each is answered.** The merged documents disagree.
  prd-009 reports that a token bound to one workspace is answered and sees only that workspace (its FR-010, FR-051 and
  SC-012). adr-004's release record reports, upstream `9a71bcf`, that from Multica v0.15.0 a token whose scopes do not
  cover the regular requests is refused. The public documentation describes only the second kind, as a token for the
  Multica tools for agents. Both kinds may exist, and the token check tries each. FR-034 holds whichever it finds. If
  it finds no token that is answered with one workspace, prd-003, prd-007 and prd-009 need revisions of their own;
  this document changes nothing in them.
- The typed-text clauses of FR-054 and FR-057 have no case to test in this release, and stay requirements for the
  first feature that adds one. This document assumes that no screen of this release has both typed text and a
  request the server can refuse for the credential: prd-007's Non-Goal "Acting on agents or issues from the phone"
  leaves the agents and workspace screens with no input, and the address typed during a server change is sent only
  to the new server, which holds no credential the phone keeps, so no refusal there opens the prompt of FR-050.
  SC-007 and SC-027 therefore check the screen and the workspace only.
- prd-009 FR-052 and FR-053 speak of the request for the account's identifier and do not mention the sign-in
  reply. FR-057 reads an identifier carried by the sign-in reply as learned under prd-009 FR-053; a one-line
  clarification of this belongs in a revision of prd-009 of its own, which this document does not make.
- Until the token check runs, this document assumes that the server refuses a token of another server, an expired
  token and a withdrawn one in the same way, so the app cannot tell them apart (FR-033).
- FR-072 is checked by the success criteria of the server replacement document, which owns what a completed change
  removes; SC-012 checks the sign-in step of the change.
- The requests this document relies on, and the release each first appears in, are recorded in the decision record
  that answers this document, not here, as adr-006 decision 9 allows. adr-004's release record, which says the client
  calls no sign-in request, is changed by a separate revision of adr-004.
- No user has tried these screens. That a code read in the mail app on the same phone is quick enough, that pasting
  a token is usable on a phone, and that signing in again about once a month for a person who rarely opens the app
  is acceptable, are untested.

## Open Questions

No requirement carries a `[NEEDS CLARIFICATION]` marker.

Whether a completed server change withdraws a pasted token of the previous server is an open question of the
server replacement document, to which FR-072 states this document's proposal.

The requirements marked pending verification wait on the checks under Assumptions, not on a decision. They are
FR-012 to FR-014, FR-016 to FR-018, FR-020, FR-032 to FR-034, FR-043 to FR-045, FR-057, FR-061 and NFR-003.
FR-020, FR-034 and FR-045 also wait on adr-004's HYP-001. The success criteria that check them are listed under
Success Criteria.

## References

- [AGENTS.md](../../AGENTS.md#the-goal-the-experience-on-a-phone) - Source: The goal for the experience on a
  phone, which this step serves
- [prd-007](prd-007-first-release-agents.md) - Source: The release scope, the details of FR-010, FR-040, FR-041,
  FR-043 and FR-044 it gives this document, what FR-052 leaves to it, FR-048 and FR-053 as they stand, and the
  known limit of a server with no mail
- [prd-003](prd-003-server-connection.md) - Source: How a refused credential, a disabled or deleted account and a
  refusal for too many requests are told
- [adr-004](adr-004-multica-client.md) - Source: The one sign-in prompt over the current screen and its
  constraint on this feature, and the wait after too many requests
- [prd-005](prd-005-welcome-screen.md) - Source: How sign-in opens, the way back from it, and the one-tap way to
  the connection it asks of this feature
- [adr-006](adr-006-clean-room-compatibility.md) - Source: The sources this document is written from, the commit
  each reported fact cites, the supported range and its bounds, and how the checks under Assumptions are recorded
  and proven at both bounds
- [prd-009](prd-009-workspace-selection.md) - Source: How accounts are compared, and what is removed when another
  account signs in
- The requirements for one active environment and safe server replacement - Leads to: What a completed server
  change removes, including the previous server's credential, and whether it withdraws a pasted token as FR-072
  proposes
- The decision record for sign-in and the credential - Leads to: The requests sign-in relies on, with the release
  each first appears in, and where the credential is kept
- A revision of adr-004 - Leads to: Its release record once the client calls a sign-in request, and the note on the
  wait after too many sign-in attempts
- The design of sign-in and session recovery - Leads to: The screens, the prompt and the wording of this step
