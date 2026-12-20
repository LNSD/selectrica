---
name: "prd-005-welcome-screen"
description: "The welcome screen: the first screen of an app with no server configured, where the person chooses Multica Cloud or enters the address of a self-hosted server and sees that server checked before sign-in, so that nobody reaches sign-in with an address that cannot work and every failure of the check says which step failed and what to do."
type: "prd"
status: "draft"
---

# The Welcome Screen

## Problem

Nothing in selectrica works until it knows which Multica server to talk to. A person who uses Multica Cloud
should not have to know that a server exists. A person whose team runs its own server has to tell the app where
it is, and today no Multica client lets them do that on a phone: the web app talks to its own address, and only
the command-line tool takes a server address. That server is often reachable only on a private network, such
as the team's Tailscale network, from a phone that may not be on it at that moment.

The welcome screen is where this is settled, and it is the first thing a new user sees. If it is slow, asks for
a credential before it knows the address is right, or fails with a message the person cannot act on, the person
never reaches the rest of the app. [The client PRD](prd-003-server-connection.md) states what every screen shows
when the server fails, and leaves out entering and checking the address of a self-hosted server as a feature of
its own. This document is that feature's first screen, and stops where sign-in starts.

## Goals

- A person who uses Multica Cloud gets past the welcome screen with one tap and types nothing.
- A person who self-hosts types or pastes one address, and learns whether it is a Multica server the phone can
  reach before any credential is asked for.
- Every failure of the check names the step that failed, says why in the person's terms, gives a next step for
  each likely cause, and leaves the address in place to correct.
- A person whose server is on a private network can tell a network that is down on the phone from an address
  that is wrong.
- The screen can be used with a screen reader, at the largest text size, in light and dark, and with the keyboard
  open on a small phone.

## Non-Goals

- **Signing in.** It is a feature of its own, with its own screens. This document ends when sign-in opens, and states only the way back from sign-in to this screen (FR-047)
  and, under FR-067, what it asks of the sign-in screen once the app has connected.
- **Choosing the workspace.** It comes after sign-in, in a feature of its own.
- **Changing or forgetting a server once the person has signed in to it.** They belong to the feature for
  connecting to a Multica server after the first run. This document states only what the welcome screen shows
  when a forgotten server brings the person back to it (FR-042), and that App settings and the connection manager
  stay reachable after the first connection (FR-067, FR-068); what they offer belongs to the later features.
- **The always-available connection status, the diagnostic report, and the stable identifier of each failure.**
  They belong to the same later feature, which states them for every failure, these included.
- **A guide for publishing a self-hosted server to a private network.** It is for the person hosting the server,
  not a screen of the app.
- **Pairing by link or QR code.** Left out of this screen at the product owner's request; the proposal is not to
  add it to the first release.
- **Several servers at once.** Left out of this screen at the product owner's request; the proposal is one server
  in the first release.
- **Visual design: layout, colour, illustration and final wording.** This document states what the person must
  be able to do and be told; the screens are designed from it.
- **How long the check may wait before it gives up, and how the address is stored.** The design sets the time
  limit, as for every request (PRD-003 FR-007), and the design decision on the server address states what is
  stored. This document states what the person types and sees in each case.

## User Stories

### US-1: Use Multica Cloud in one tap (P1)

As a person who uses Multica Cloud, I want to start with one tap and nothing to type, so that the first minute
with the app is spent on my work rather than on setup.

**Independent test:** On a fresh install, open the app and tap the Multica Cloud choice, once with a working
connection and once in airplane mode, while recording which servers the phone contacts.

```gherkin
Scenario: First launch
  Given a fresh install of the app
  When the person opens the app
  Then the welcome screen says what the app is and that the person is choosing the server their workspaces live on
  And it offers Multica Cloud and a self-hosted server
```

```gherkin
Scenario: Multica Cloud in one tap
  Given the welcome screen on a phone with a working connection
  When the person taps Multica Cloud
  Then the app checks Multica Cloud without asking for an address
  And sign-in opens once the check passes
```

```gherkin
Scenario: Multica Cloud with no connection
  Given the welcome screen on a phone in airplane mode
  When the person taps Multica Cloud
  Then the screen says Multica Cloud cannot be reached, and gives as the likely cause that the phone has no connection
  And both choices are still offered, with a way to check Multica Cloud again in one tap
```

```gherkin
Scenario: Multica Cloud behind a Wi-Fi sign-in page
  Given the welcome screen on a phone joined to a hotel Wi-Fi that shows its own sign-in page
  When the person taps Multica Cloud
  Then the screen gives first as the likely cause that the network wants the person to sign in to it
  And it suggests signing in to the network in the browser, then checking again
```

```gherkin
Scenario: Nothing is contacted before a choice
  Given a fresh install of the app
  When the person opens the app and makes no choice
  Then the phone has contacted no Multica server
```

### US-2: Connect to my team's server by its address (P1)

As a member of a team that runs its own Multica server, I want to type or paste its address once and see it
checked, so that I know it is right before I am asked to sign in.

**Independent test:** On a fresh install, paste the address of a reachable self-hosted server served over HTTPS,
wait for the screen to check it, and continue.

```gherkin
Scenario: A self-hosted address is checked and kept
  Given a fresh install of the app
  And the address of a self-hosted Multica server on the clipboard
  When the person chooses a self-hosted server
  Then one screen opens with one address field
  When the person pastes the address into the field and pauses
  Then the same screen checks the address, step by step, without being asked to
  And it says that the server was reached and that sign-in is available
  And sign-in does not open by itself
  When the person continues
  Then sign-in opens without the address being checked again
  And on the next start the welcome screen does not appear
```

```gherkin
Scenario: Continue waits for the check of the address in the field
  Given the screen has checked address A, and the person has edited it to address B
  When the person presses Return on the keyboard while B is being checked
  Then nothing happens, and the screen says why it cannot continue yet
  When the check of B passes
  Then the address screen stays open, with Continue now available
  And sign-in opens only when the person continues
```

```gherkin
Scenario: The person pauses before adding the port
  Given the person has typed "server.example" and paused, and the screen is checking it
  When the person appends ":8443"
  Then the screen shows nothing of the check of "server.example", even if its reply arrives later
  And after the next pause it checks "https://server.example:8443"
```

```gherkin
Scenario: A pasted address with a trailing space
  Given the person has pasted "https://multica.example.com " with a space at the end
  When the person pauses after entering it
  Then the app checks "https://multica.example.com"
```

```gherkin
Scenario: An entry that cannot be an address
  Given the person has typed "multica server" into the field
  When the person pauses after entering it
  Then the screen says the entry cannot be an address and why
  And the entry stays in the field
  And the phone has contacted no server
```

```gherkin
Scenario: The person cancels the check
  Given a check of a self-hosted address that has not finished
  When the person cancels it
  Then the screen returns to the field with the address still in it
  And no result or failure of that check appears afterwards
```

```gherkin
Scenario: The person goes back from sign-in
  Given the check of a self-hosted address passed and sign-in is showing
  When the person goes back before signing in
  Then the address screen shows that address in the field
  And on the next start the welcome screen appears
```

### US-3: Know why the check failed and fix it (P1)

As a person whose address did not work, I want to be told which step failed and what to do for each likely
cause, so that I can correct it without retyping it or guessing.

**Independent test:** Enter, one at a time, an address with no server behind it, the address of a web page that
is not Multica, an address whose certificate the phone does not trust, and a private host name with no scheme
whose server speaks only plain HTTP, and read what the screen says and offers for each.

```gherkin
Scenario: Nothing answers at the address
  Given an address at which nothing answers
  When the person pauses after entering it
  Then the screen says the "reached" step failed and the server cannot be reached
  And it gives each likely cause with what to do about it, and offers to try again
  And the address stays in the field, ready to edit
```

```gherkin
Scenario: The address answers but is not a Multica server
  Given an address that answers with a sign-in page of a gateway in front of the server
  When the person pauses after entering it
  Then the screen says the "is Multica" step failed: the address answered, but it is not a Multica server
  And among the likely causes it says that something in front of the server may have answered instead, and that the person who hosts the server can fix it
  And it shows none of the page that answered
```

```gherkin
Scenario: The certificate is not trusted
  Given an address served over HTTPS with a certificate the phone does not trust
  When the person pauses after entering it
  Then the screen says the "secure" step failed: the connection is not secure
  And it suggests changing the address or having the server use a certificate the phone trusts
```

```gherkin
Scenario: A private server that speaks only plain HTTP
  Given "myhost.example.ts.net:8080" is a Multica server on the person's tailnet that speaks only plain HTTP
  When the person enters it with no scheme and pauses
  Then the screen says the "secure" step failed
  And it suggests entering the address with "http://" at its start
```

```gherkin
Scenario: A Multica server that is not ready
  Given a self-hosted Multica server that answers but says it is not ready
  When the person enters its address and pauses
  Then the screen says the server had a problem, under the "is Multica" step
  And it does not say that the address is not a Multica server
```

```gherkin
Scenario: A redirect from HTTPS to plain HTTP
  Given an HTTPS address that redirects to a plain HTTP address
  When the person pauses after entering it
  Then the screen says the "secure" step failed: the connection is not secure
  And it gives as the cause that the server redirects to an address that is not secure, and suggests having the person who hosts the server fix the redirect
```

### US-4: Reach a server on my private network (P2)

As a person whose team's server is reachable only on a private network, I want the app to tell me when my phone
is probably off that network, so that I fix the network rather than the address.

**Independent test:** Enter a tailnet address with the phone's Tailscale app disconnected, then connect it and
check again.

```gherkin
Scenario: A tailnet address while the phone is off the tailnet
  Given a tailnet address of a running Multica server
  And the phone is not connected to that tailnet
  When the person enters the address and pauses
  Then the screen says the server cannot be reached
  And it gives first as the likely cause that, if this is a Tailscale address, Tailscale may not be connected on this phone
  And it does not state that Tailscale is off
```

```gherkin
Scenario: The person comes back after connecting to the tailnet
  Given the screen shows that a tailnet address cannot be reached
  When the person leaves the app, connects Tailscale, and returns
  Then the address is still in the field
  And no check has started by itself
  And one tap checks it again
```

```gherkin
Scenario: The person switches to Tailscale while the check is running
  Given the check of a tailnet address is running
  When the person switches to the Tailscale app, connects it, and returns before the check ends
  Then the screen shows the same check's progress, with the address kept
  And no second check has started
```

```gherkin
Scenario: Plain HTTP on a private address
  Given "http://myhost.example.ts.net:8080" is the address of a running Multica server on the person's tailnet
  When the person enters it and pauses, with the phone on the tailnet
  Then the check passes
  And the screen says the connection is not encrypted unless the phone reaches it through Tailscale
```

```gherkin
Scenario: Plain HTTP on a public address
  Given the person has typed "http://multica.example.com"
  When the person pauses after entering it
  Then the screen says the connection would not be secure and only a private address may use plain HTTP
  And the phone has contacted no server
```

### US-5: Come back to the welcome screen (P2)

As a person who left the app in the middle of the check, or forgot a server, I want the welcome screen to show
where I stand, so that I neither lose what I typed nor see something stale.

**Independent test:** Type an address, send the app to the background until the system ends it, and reopen it;
repeat while the screen checks it; separately, forget a configured server and look at the welcome screen.

```gherkin
Scenario: The system ended the app during a check
  Given the address screen was checking an address and the check had not finished
  And the system ended the app while it was in the background
  When the person opens the app again
  Then the address screen shows the address in the field
  And no check is running, and one tap starts it
```

```gherkin
Scenario: The system ended the app before the address was checked
  Given the person typed an address and no check had started
  And the system ended the app while it was in the background
  When the person opens the app again
  Then the address screen shows the typed address in the field
```

```gherkin
Scenario: After forgetting a server
  Given a person who had signed in to a self-hosted server
  When the person forgets that server
  Then the welcome screen appears as on first launch, with its two choices, except that App settings and the connection manager are reachable
  And if the person chooses a self-hosted server, the address field is empty
```

### US-6: Use the welcome screen with my phone's accessibility settings (P2)

As a person who relies on a screen reader or large text, I want to complete the welcome screen with those
settings on, so that the first screen does not shut me out of the app.

**Independent test:** With the screen reader on and the largest text size, complete the Multica Cloud path and
the self-hosted path on a small phone, in light and in dark.

```gherkin
Scenario: The screen reader
  Given the phone's screen reader is on
  When the person enters an address at which nothing answers and pauses
  Then the screen reader announces each step as it changes
  And it announces the failure and the step that failed
```

```gherkin
Scenario: The largest text size with the keyboard open
  Given the phone uses its largest text size and is a small phone
  When the person focuses the address field
  Then the field, its label and Continue are visible above the keyboard
  And no text on the screen is cut off
```

## Requirements

Each requirement ends with its basis. A **product request** was asked for by the product owner or follows from
the project's goal for the phone experience. An **observed fact** is behaviour the requirement has to meet, with
where it was observed: public documentation, a black-box check of Multica Cloud or of a self-hosted server, a
published platform guideline, or the server's contract as read from its published source at one fixed version.
A **proposal** is added by this document. Where the owner had not decided a point, this document states one
proposal for it, labelled so. The list below holds the points earlier drafts left for the owner, and the
recovery rule added after them, which most need the owner's review. Every other proposal is labelled in its basis and is approved with the document. A basis that says the product owner **settled** a point means the owner decided it before this
draft and the draft records that decision; like everything else here, it is approved only when the owner approves
this document. Nothing in this document is approved until then.

**Proposals for the product owner's review**, the security trade-offs first:

- **FR-019, FR-020:** plain HTTP is allowed only to a private address, refused for a public one before anything is
  sent, and the screen says whenever a connection is not encrypted. HTTPS only would turn away the simplest
  tailnet setup.
- **FR-058:** `100.64.0.0/10`, Tailscale's default IPv4 range, counts as private, so plain HTTP to it is allowed,
  with the notice every tailnet address gets: not encrypted unless the phone reaches it through Tailscale.
- **FR-034:** no way to continue past an untrusted certificate; a certificate authority added by the person and
  trusted by the phone's settings counts as trusted, at the cost that an authority installed to intercept traffic
  can then read the credential.
- **FR-049:** the private ranges as listed, link-local addresses excluded, `.ts.net` names counted, and every
  name counted by its spelling only.
- **FR-060:** the preview starts 700 ms after the last edit or paste.
- **FR-027:** check again is offered while a check runs, and replaces it.
- **FR-024:** the named steps show on the welcome screen for Multica Cloud and on the address screen.
- **FR-029:** a failure is told as the step that failed plus the PRD-003 kind where one exists.
- **FR-056:** the check includes readiness, under the "is Multica" step, and fails only when the server itself
  says it is not ready.
- **FR-038, FR-047:** the server is remembered when sign-in opens, with a way back until the person signs in.
- **FR-015:** the person enters the API's address, and the screen says so.
- **FR-052:** the address is the root of its host; a server under a sub-path is not supported.
- **FR-053:** an IPv6 address is taken in square brackets only.
- **FR-050:** a tailnet address is a `.ts.net` name or an address in Tailscale's two ranges, with its limits.
- **FR-055:** redirects are followed, and one from HTTPS to plain HTTP fails at the "secure" step.
- **FR-033, FR-035, FR-054, FR-055, FR-059:** "the connection is not secure", "not a Multica server" and the
  next steps per cause are this screen's own outcomes until PRD-003 is revised to take them in.
- **FR-066 to FR-068:** setup is required once; after the first connection, App settings and the connection
  manager stay reachable while signed out or offline; and forgetting a server is not the same as never having
  connected.

**When it appears**

- **FR-001:** WHEN the app starts with no server configured, THE SYSTEM SHALL show the welcome screen, on first
  launch and on every later start, except where FR-045 or FR-057 restores the address screen, which then opens
  over it, so its way back (FR-048) leads to the welcome screen. *(Basis: product request.)*
- **FR-002:** WHILE a server is configured, THE SYSTEM SHALL NOT show the welcome screen, whether or not the
  person is signed in and whether or not the server can be reached. *(Basis: product request.)*
- **FR-003:** WHILE the person has made no choice on the welcome screen, THE SYSTEM SHALL send no request to any
  Multica server. *(Basis: proposal.)*

**What it says**

- **FR-004:** THE SYSTEM SHALL say on the welcome screen, before any choice, what the app is and that the person
  is about to choose the server their workspaces live on. *(Basis: product request.)*
- **FR-005:** THE SYSTEM SHALL show what FR-004 requires and both choices of FR-006 without scrolling, on a small
  phone at the default text size with the keyboard closed, and, after a server is forgotten (FR-068), the way to
  App settings and the connection manager too; where that way sits is the design's. *(Basis: proposal; observed fact, platform guideline:
  onboarding is brief. Checkable once the design names the small phone; see Key Entities.)*

**Two ways in**

- **FR-006:** THE SYSTEM SHALL offer two choices on the welcome screen: Multica Cloud, and a self-hosted server.
  Both lead to sign-in once the server is checked; neither leads through a sequence of setup screens.
  *(Basis: product request; the product owner decided one address screen, opened from the welcome screen, and no other screen before sign-in; this draft records that answer.)*
- **FR-007:** WHEN the person chooses Multica Cloud, THE SYSTEM SHALL proceed with Multica Cloud on that one tap,
  asking for no address and no other input, without opening the address screen of FR-009, and SHALL still ask the
  person to sign in once the check passes (FR-039). *(Basis: product request, "Multica Cloud in one tap, with no
  address to type", for skipping the address screen; the product owner settled that it still requires sign-in.)*
- **FR-008:** WHEN the person chooses Multica Cloud, THE SYSTEM SHALL check it before sign-in under exactly these
  requirements: FR-022 to FR-025, FR-027 to FR-029, FR-034, FR-036 to FR-042, FR-055 apart from its downgrade
  outcome, FR-056 and FR-059 as written; FR-026, FR-043 to FR-045 and FR-047 with the welcome screen and its two
  choices of FR-006 in place of the address screen and its field; and the outcomes of FR-031, FR-033, FR-035 and
  FR-054, FR-055's downgrade outcome and FR-055's other-path outcome told with the causes of FR-046. The
  requirements of the address field (FR-009 to FR-021, FR-048 to FR-053, FR-057, FR-058, FR-060 to FR-065),
  FR-030 and FR-032 do not apply to it; the tap on Multica Cloud starts its check. *(Basis: proposal.)*
- **FR-009:** WHEN the person chooses a self-hosted server, THE SYSTEM SHALL open one screen, the address screen,
  that holds one address field, the check's progress, and its outcome and recovery, and SHALL show no other screen
  between it and sign-in. *(Basis: product request; the product owner decided one address screen, opened from the
  welcome screen, and no other screen before sign-in; this draft records that answer.)*
- **FR-048:** WHILE the address field shows, THE SYSTEM SHALL offer a way back to the two choices of FR-006, and
  SHALL keep what was typed in the field if the person chooses a self-hosted server again; that kept entry starts
  no preview (FR-060), and check again (FR-061) checks it with one tap. *(Basis: proposal.)*

**The address field**

- **FR-010:** THE SYSTEM SHALL take in the field a host name, an IP address, or a full address with its scheme,
  each with or without a port, as in `multica.example.com`, `192.168.1.20:8080` and
  `https://multica.example.com:8443`. *(Basis: product request.)*
- **FR-053:** THE SYSTEM SHALL take an IPv6 address only written in square brackets, with or without a scheme
  and a port, as in `http://[fd00::1]:8080`; WHEN FR-016 refuses an entry that is an IPv6 address without
  brackets, its message SHALL show a bracketed example. *(Basis: proposal: brackets are the only form in which an
  IPv6 address can carry a port.)*
- **FR-011:** THE SYSTEM SHALL let the person paste an address from the clipboard into the field with the phone's
  usual paste action. *(Basis: product request.)*
- **FR-012:** WHEN the person focuses the field, THE SYSTEM SHALL bring up the phone's keyboard for web addresses.
  *(Basis: product request; observed fact, platform guideline: both phone platforms offer such a keyboard.)*
- **FR-013:** THE SYSTEM SHALL NOT correct, complete or capitalise what the person types in the field.
  *(Basis: proposal; observed fact, platform guideline: keyboards for web addresses usually turn these off.)*
- **FR-014:** THE SYSTEM SHALL label the field with a label that stays visible after the person has typed in it,
  and SHALL offer a way to clear the field in one tap. *(Basis: proposal; observed fact, platform guideline: a
  placeholder disappears once the person types.)*
- **FR-015:** THE SYSTEM SHALL say, beside the field, that the address to enter is the server's API address: on an
  install with separate web and API addresses, the API's, not the web app's; on an install that serves both at one
  address, that address, because on an install with two addresses the web app's address can pass the check only
  on newer server releases, and the web image alone does not carry live updates. An address that passes the check
  is not refused for being the web app's. *(Basis: proposal; observed fact, documentation: a
  self-hosted install serves the web app and the API either at separate addresses, by default on ports 3000 and
  8080, or at one address behind a single reverse proxy; the web app's address forwards the server's
  configuration request, and the health request on newer releases, which the documentation does not name, as
  implied by the quickstart's note that older releases do not forward it and stated in the advanced self-hosting
  guide (supporting);
  the web image alone does not carry live updates, which need a reverse proxy or a rebuilt image.)*
- **FR-051:** WHEN the app judges or checks an entry, THE SYSTEM SHALL remove spaces before and after it before FR-016
  applies, and SHALL check what remains. *(Basis: proposal.)*
- **FR-016:** IF the entry in the field cannot be an address once the pause of FR-060 has passed, THEN THE SYSTEM
  SHALL say so and what is wrong with it, except an empty field, told as FR-064 says; keep the entry in the
  field; and send nothing. An entry cannot be an address when, after FR-051,
  it is empty, has no host, has a space between other characters, names a scheme other than `http` or `https`,
  gives a port that is not a number, or gives a port outside 1 to 65535. The list is complete: every other entry
  goes on to FR-017 to FR-019 and FR-052. *(Basis: product request; proposal for the list.)*
- **FR-017:** WHEN the entry is a host name with no scheme, THE SYSTEM SHALL check it over HTTPS.
  *(Basis: proposal.)*
- **FR-018:** WHEN the entry is an IP address with no scheme, THE SYSTEM SHALL check it over plain HTTP,
  subject to FR-019. *(Basis: proposal.)*
- **FR-052:** WHEN the entry has a path, a query or a fragment after the host and port,
  including a lone trailing slash, THE SYSTEM SHALL remove them, check the address that remains, and show it under
  FR-021, as `https://multica.example.com` for `https://multica.example.com/acme/issues`, keep the entry as typed,
  and, when a path was removed, say so; IF the check of the address that remains then fails at the "is Multica" step,
  THEN THE SYSTEM SHALL also say that a server installed under a sub-path is not supported. *(Basis: proposal; observed fact, documentation: every deployment
  the public documentation shows serves the server at the root of its host, and no public document describes an
  install under a sub-path.)*
- **FR-049:** THE SYSTEM SHALL count an address as private by its written form only, never by what a name
  resolves to: an IPv4 address in `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` or
  `100.64.0.0/10` (FR-058); the IPv6 address `::1` or one in `fc00::/7`, which includes Tailscale's
  `fd7a:115c:a1e0::/48`; the name `localhost`; or a name ending in `.ts.net`. A name such as `nas.lan` is not
  private, and link-local addresses (`169.254.0.0/16`, `fe80::/10`) are not private. THE SYSTEM SHALL NOT ask the
  person whether their network is private, and SHALL NOT present an address's form as proof that it is private.
  *(Basis: proposal: no server is documented at a link-local address, and an IPv6 link-local address needs an
  interface name the field cannot carry; resolving a name first would send something before FR-019 has decided,
  and the answer changes with the network. Observed fact, documentation: Tailscale gives every device an IPv6
  address from the unique local prefix `fd7a:115c:a1e0::/48`, a full tailnet name ends in `.ts.net`, public DNS
  answers for a `.ts.net` name shared through its public sharing feature, and that feature works only over
  TLS-encrypted connections. Inference from the last fact: a plain HTTP check of a publicly shared `.ts.net` name may
  send its first bytes in clear, but it cannot pass, so no credential follows it over the public internet.)*
- **FR-058:** THE SYSTEM SHALL count an IPv4 address in `100.64.0.0/10` as private under FR-049, so that FR-019
  allows plain HTTP to it, with the notice of FR-020. *(Basis: proposal: a tailnet server reached at
  `http://100.x.y.z:8080` needs nothing on the host but a changed port binding, and FR-049 already counts by
  written form ranges that another network can use, such as someone else's `192.168.0.0/16`; observed fact,
  documentation: Tailscale encrypts all traffic between devices end to end, whether direct or relayed; observed
  fact,
  documentation: Tailscale by default gives every device an IPv4 address from `100.64.0.0/10`; some of its pages
  call the range private or not used on the public internet, while others document it as the shared address space
  carriers use, reserved for ISP networks rather than private networks, and warn of conflicts with ISPs and other
  VPNs that use it. Inference from these pages: both hold: the range is not routed on the public internet, and carriers use it inside their
  own networks, as other private ranges are used inside other networks.)*
- **FR-050:** THE SYSTEM SHALL count as a tailnet address a name ending in `.ts.net`, an IPv4 address in
  `100.64.0.0/10`, or an IPv6 address in `fd7a:115c:a1e0::/48`, and SHALL use it only to choose the cause of
  FR-032. The definition has limits the app cannot remove: an address in `100.64.0.0/10` may belong to a carrier
  network rather than a tailnet; a short machine name, a public name an administrator publishes for a tailnet
  address, and an ordinary address reached through the tailnet all have no mark of the tailnet; so a cause that
  relies on it says "if this is a Tailscale address". Whether a `.ts.net` name resolves off the tailnet, and
  whether a `100.64.0.0/10` address appears outside a tailnet in practice, are not documented; the checks on a
  phone are pending, and their result changes how often the cause applies, not this requirement. *(Basis:
  proposal; observed fact,
  documentation: Tailscale's address ranges and name suffix, its short machine names, and public names that an
  administrator or Tailscale's public sharing feature publishes.)*
- **FR-019:** IF the address in the field would use plain HTTP and is not a private address (FR-049), THEN
  THE SYSTEM SHALL say, before sending anything, that the connection would not be secure and that only a private
  address may use plain HTTP, give as the next step entering the address with `https://` at its start and, for a
  host name, also entering the server's IP address or its full `.ts.net` name instead, keep the entry in the
  field, and send nothing. These next steps are given before anything is sent, so they answer no failure under
  PRD-003 FR-014 and fall outside FR-059. *(Basis: proposal: HTTPS only would turn away the simplest tailnet
  setup, and the other next steps keep a person whose private server speaks only plain HTTP from a next step that
  then fails under FR-054; observed fact, black-box check on 2026-12-20: a plain HTTP request for the health
  answer at `http://api.multica.ai` got no answer within 5 and within 10 seconds, neither a refusal nor a redirect,
  so the server cannot be relied on to refuse it.)*
- **FR-020:** WHERE the address uses plain HTTP and is a private address, THE SYSTEM SHALL check it, and SHALL say
  that the connection is not encrypted, and for a tailnet address (FR-050), such as one in `100.64.0.0/10`, one in
  `fd7a:115c:a1e0::/48` or a `.ts.net` name, that it is not encrypted unless the phone reaches it through
  Tailscale: beside the address as soon as the pause of FR-060 has passed, on
  the "secure" step while the check runs (FR-024), and in the passed outcome of FR-061. THE SYSTEM SHALL NOT call
  such a connection secure. *(Basis: proposal: reaching the server says nothing about encryption, and Tailscale
  encrypts traffic between devices (FR-058), so one server told by its name and by its address gets one notice.)*
- **FR-021:** WHEN the address the app will check differs from what the person typed, THE SYSTEM SHALL show the
  address it checks, as in `https://multica.example.com` for the entry `multica.example.com`.
  *(Basis: proposal.)*

**The automatic preview**

- **FR-060:** WHEN the person has typed in, pasted into or otherwise edited the address field and then changed
  nothing for 700 ms after the last edit or paste, THE SYSTEM SHALL check the address the field then gives, as a preview, without being asked to. IF
  FR-016 or FR-019 would refuse the entry, THEN THE SYSTEM SHALL start no preview and show what FR-016 or FR-019
  says, as the reason Continue is not available (FR-064). A preview sends no credential, as no check does
  (FR-022). THE SYSTEM SHALL say on the address screen that the app contacts the address by itself once the
  person pauses; the wording is the design's. A preview starts only after an edit by the person: opening the address screen, text kept or restored under FR-045, FR-048 or FR-057, and
  returning from the background start none. No preview SHALL start while a check of the same text runs, and
  checking again drops a preview still waiting for its pause (FR-027). *(Basis: product request; the product owner settled that the
  address screen checks the address automatically after a short pause in typing; proposal for the pause of 700 ms, a
  default not yet tried on a phone, for saying so, and for what starts no preview, so that the app does not check
  every keystroke.)*
- **FR-061:** WHEN a preview passes, THE SYSTEM SHALL say on the address screen that the server was reached and
  that sign-in is available, show as secondary information the version the server reports where it reports one, for information only,
  say for a plain HTTP address that the connection is not encrypted (FR-020), and make Continue available
  (FR-062); a missing version SHALL NOT block sign-in. IF a preview fails, THEN THE SYSTEM SHALL tell it as a
  failed check is told (FR-029 to FR-037, FR-054 to FR-056, FR-059), naming the step that failed, and offer to
  check again with one tap (FR-030). Compatibility goes by the capabilities the server declares, with no minimum
  version judged on this screen. A preview's outcome SHALL be shown beside the field without changing or locking
  what was typed. THE SYSTEM SHALL offer check again whenever no
  check runs and Continue is not available for an entry that FR-016 and FR-019 do not refuse: one not checked
  yet, one whose check was cancelled, or one whose check failed. It is also offered while a check runs (FR-027). Checking again only runs the check again for the address in the field: its outcome is told as a
  preview's, and a pass makes Continue available and waits for the person to continue. *(Basis: product request
  for the version, from the owner's remark that the screen check "the server version compat and status", met by
  the version shown, "status" read as readiness (FR-056), and compatibility; decided earlier, as recorded in
  [adr-004](adr-004-multica-client.md) (proposed): a minimum server version rejected for the capabilities the
  server declares; the product owner settled that a passed
  preview shows the server reached and sign-in available and opens nothing by itself (FR-039); proposal for a
  missing version not blocking sign-in, for how an outcome is shown while the entry is edited, and for checking
  again, following from the owner's decision that Continue is explicit.)*
- **FR-062:** THE SYSTEM SHALL make Continue on the address screen available only WHILE the latest check has
  passed for exactly the address the field now gives. Every edit SHALL make it unavailable at once, and it SHALL
  stay unavailable while a check is waiting for the pause or running, and after a failure or a cancellation. WHEN
  the person continues while it is available, THE SYSTEM SHALL open sign-in with that result, without checking
  again. Sign-in opens from the address screen only this way. *(Basis: product request, the owner's remark "make
  invalid state unrepresentable, or unreachable (e.g., do not enable signin without a valid server url)";
  proposal for the gating, following from the product owner's decision that sign-in opens only when the person
  explicitly continues.)*
- **FR-063:** WHEN the person edits the address field, THE SYSTEM SHALL end any check of the earlier text, preview
  or check again, and clear any outcome shown for it; THE SYSTEM SHALL show, announce or use for sign-in only the
  result of a check of the address the field gives now, and SHALL disregard a reply to any earlier check whenever
  it arrives; such a reply SHALL NOT make Continue available. *(Basis: product request; the product owner settled
  that each edit clears the old result; proposal: a late reply is disregarded and never makes Continue available,
  for every check of the address screen.)*
- **FR-064:** WHILE Continue is not available on the address screen, THE SYSTEM SHALL say beside the field why:
  the address has not been checked yet, it is being checked, its check failed at the step named, the check was
  cancelled, or the entry is refused under FR-016 or FR-019. An empty field is told as no address yet, not as
  an error. *(Basis: proposal, following from the product
  owner's decision that Continue is explicit.)*
- **FR-065:** THE SYSTEM SHALL apply FR-062 alike to a tap on Continue, a submit from the keyboard and a screen
  reader action; WHILE Continue is not available, none of them SHALL open sign-in, start a check, or be kept to
  act later. Returning to the app from the background is not an action to continue. *(Basis: proposal, following
  from the product owner's decision that Continue is explicit.)*

**While the address is checked**

- **FR-022:** WHEN a check starts, on the tap on Multica Cloud (FR-007), on the pause of FR-060, or when the person
  checks again (FR-030, FR-046, FR-061), THE SYSTEM SHALL check that the server is a Multica server the phone can reach,
  before asking for any credential. *(Basis: product request.)*
- **FR-023:** WHILE the check runs, THE SYSTEM SHALL show that it is checking, and the address it is checking.
  *(Basis: product request.)*
- **FR-024:** WHILE the check runs and after it ends, THE SYSTEM SHALL show its steps by name, in order (the
  address is reached, the connection is secure, the server is Multica), each with its state: waiting, running,
  passed, failed, or not run for a step after a failed one; for a plain HTTP address under FR-020, the "secure"
  step says the connection is not encrypted instead of passed. The steps show on the welcome screen for Multica
  Cloud and on the address screen for a self-hosted address, and the screen reader announces each change of a
  step's state without moving focus (NFR-002). *(Basis: product request for the steps; proposal for showing them
  on these screens, where all three run and can fail, so that the person can find the first step that failed.)*
- **FR-025:** WHILE the check runs, THE SYSTEM SHALL offer to cancel it. *(Basis: product request.)*
- **FR-026:** WHEN the person cancels the check, THE SYSTEM SHALL stop it, return to the field with the address
  kept, show no result or failure of that check afterwards, and, on the address screen, offer check again
  (FR-061). *(Basis: product request; proposal for offering check again.)*
- **FR-027:** WHILE a check runs, THE SYSTEM SHALL run no second check beside it and SHALL offer check again beside
  the way to cancel (FR-025). WHEN the person checks again, whether or not a check runs, THE SYSTEM SHALL drop any
  preview still waiting for its pause, and no preview SHALL start while a check of the same text runs; WHEN the
  person checks again during a check, THE SYSTEM SHALL also end the running check at once, disregard every reply
  to an earlier check, even for the same address, and start one for the address now in the field. On the address screen, an action to continue
  during a check starts nothing (FR-065). *(Basis: proposal, so that a person who has just connected Tailscale
  need not wait for the first check to give up.)*
- **FR-028:** IF the check has not finished within the time limit the design sets, THEN THE SYSTEM SHALL end it and
  say that the server took too long, the kind PRD-003 FR-012 gives, naming the step that was running where the
  steps show (FR-024). *(Basis: product request.)*
- **FR-055:** WHEN the address answers with a redirect, THE SYSTEM SHALL follow it within the time limit of
  FR-028, check the address that finally answered, show it under FR-021 before the person can continue, use it for
  sign-in, and remember it under FR-038
  (FR-041 keeps a failed check from being remembered); FR-052 does not apply to a redirect's target, and IF a
  redirect leads to another path than the one asked, THEN THE SYSTEM SHALL tell it as FR-035 does, since an install
  under a sub-path is not supported (FR-052); IF a redirect leads from HTTPS to plain HTTP, or to a plain HTTP
  address that FR-019 would refuse, THEN THE SYSTEM SHALL fail the check at the "secure" step without sending a
  request to that address, say that the
  connection is not secure, an outcome that is an exception to PRD-003 FR-012 and FR-014 as FR-033's is, and give
  as the cause that the server redirects to an address that is not secure, with the next step to have the person
  who hosts the server fix the redirect, under FR-059. *(Basis: proposal: refusing every redirect would also fail
  a redirect from `http://` to `https://` on the same host; observed fact, black-box check on 2026-12-20:
  Multica Cloud's web address redirects plain HTTP to HTTPS on the same host; observed fact,
  documentation: the documented time limit of the command-line tool's check includes redirects, and the
  documented diagnosis follows them. That the tool itself follows redirects is an inference from this wording,
  not a documented statement. No public document says what happens on a redirect from HTTPS to plain HTTP.)*
- **FR-056:** WHEN the address shows a Multica server, THE SYSTEM SHALL also ask the server, at the address that
  answered the check, whether it is ready to serve; IF the server itself answers that it is not ready, THEN THE
  SYSTEM SHALL fail the check with the kind "the server had a problem" of PRD-003 FR-012 and its next step,
  reported under the "is Multica" step as a Multica server that is not ready, never as "not a Multica server"; IF
  the readiness question gets no answer from the server, whether no answer comes within the time limit or
  something other than the server answers, THEN THE SYSTEM SHALL NOT fail the check on readiness, and SHALL NOT
  say that the server is ready. Readiness adds no step of its own, since the steps are the owner's names.
  *(Basis: proposal, so that the person does not see every step pass and then sign-in fail. Readiness is
  documented only at the backend's own address: a separate API address, or the server's own port. At a web app's
  address, and at the one address of the documented single-origin install, the readiness question is expected to
  fail (inference): something other than the server answers it, probably the web app, and the rule above keeps
  the check from failing for a reason that is not the server's fault. The cost: on a single-origin install, which
  the documentation calls common on small servers, readiness is, by inference, never checked, so a server whose
  database is down passes every step and is told at sign-in with the same PRD-003 kind. Observed fact,
  documentation: the server answers separately whether it responds and whether it is ready; every documented
  readiness check goes to the backend's own address, its API domain or its own port, and no public document says
  readiness can be reached through the web app or a single-origin proxy.)*

**When the check fails**

- **FR-029:** IF the check fails, THEN THE SYSTEM SHALL name the step that failed (FR-024) and, where PRD-003
  FR-012 has a kind for the failure, tell that kind with the next step PRD-003 FR-056 gives for it, so that a time-out is not mistaken for a wrong
  address. *(Basis: product request for naming the step; proposal for pairing it with the kind.)*
- **FR-030:** IF the check of a self-hosted address fails, THEN THE SYSTEM SHALL keep the address in the field,
  ready to edit, and let the person check it again with one tap, as PRD-003 FR-009 requires for what the user
  entered. *(Basis: product request.)*
- **FR-031:** IF a self-hosted address cannot be reached, THEN THE SYSTEM SHALL tell the failure as the "reached"
  step with the kind "the server cannot be reached" of PRD-003 FR-012, or "the server took too long" where FR-028
  applies, offer to try again (PRD-003 FR-056), and give the likely causes in order, each with its next step: the
  address is wrong, so correct it; the server is off or asleep, so start or wake it; the phone is not on the
  server's network, so connect the phone to it. These next steps fall under FR-059. *(Basis: product request.)*
- **FR-032:** IF a tailnet address (FR-050) cannot be reached, THEN THE SYSTEM SHALL tell it as FR-031 does, and
  give first, as the likely cause, that if this is a Tailscale address, Tailscale may not be connected on this
  phone, with the next step to open Tailscale and connect it, without stating that it is not connected. This next
  step falls under FR-059. *(Basis: proposal; product request for the cause.)*
- **FR-033:** IF the address is served over HTTPS with a certificate the phone does not trust, THEN THE SYSTEM
  SHALL tell the failure as the "secure" step, say that the connection is not secure, and give the likely causes
  in order, each with its next step: the address is wrong, so correct it; the server's certificate is not one this
  phone trusts, so have the person who hosts the server use one it trusts, or add the certificate authority that
  issued it on this phone and trust it in the phone's settings (FR-034). This outcome is an exception to PRD-003
  FR-012 and FR-014 until PRD-003 is revised to take it in, its next steps under FR-059. *(Basis: proposal;
  product request for the failure.)*
- **FR-054:** IF the secure connection cannot be set up for any other reason, such as an expired certificate, a
  certificate for another name, or a server that does not speak HTTPS, THEN THE SYSTEM SHALL tell it as the
  "secure" step and say that the connection is not secure, with the next step for its cause: for an expired
  certificate, have the person who hosts the server renew it; for a certificate for another name, enter the name
  it is for or have it fixed; for a private address entered with no scheme whose server may speak only plain HTTP,
  enter the address with `http://` at its start, subject to FR-019 and FR-020; for any other address whose server
  may not speak HTTPS, have the person who hosts the server turn HTTPS on. This outcome is an exception to PRD-003
  FR-012 and FR-014 until PRD-003 is revised to take it in, as FR-033 is, its next steps under FR-059. *(Basis:
  proposal.)*
- **FR-034:** THE SYSTEM SHALL trust a server's certificate when it is issued by a certificate authority the
  phone trusts by default, or by one added by the person and trusted by the phone's settings; IF the certificate is not trusted,
  THEN THE SYSTEM SHALL NOT offer to continue with that server. *(Basis: proposal: a person cannot judge a
  certificate warning, and the credential follows the check. Observed fact, documentation: on Android, apps that
  target releases after Android 6.0 do not trust certificate authorities the person added unless the app asks
  for it; a tailnet host can serve HTTPS on its `.ts.net` name with a publicly trusted certificate that Tailscale
  provides, or use plain HTTP under FR-020. Inference, the cost for the owner to weigh: authorities a person adds
  include ones installed to intercept traffic, such as a corporate proxy, device management, or one a person was
  tricked into installing, and anyone holding such an authority can read the sign-in credential that follows the
  check, on Multica Cloud too (FR-008); the documented change of Android's default between target releases
  suggests the platform treats such authorities as a risk.)*
- **FR-035:** IF the address answers but its answer does not show a Multica server, THEN THE SYSTEM SHALL tell the
  failure as the "is Multica" step, say that the address answered but is not a Multica server, and give the likely
  causes in order, each with its next step: "if the server has separate web and API addresses, this may be the
  web app's address; enter the API's" (follows FR-015, and depends on the server's release, since a newer
  release's web app address can pass the check); something in front of the server, such as a gateway's
  sign-in page or a proxy, has answered instead, so have the person who hosts the server pass its requests through
  to the server; the address is for another service, so correct it. This outcome is an exception to PRD-003
  FR-012 and FR-014 until PRD-003 is revised to take it in, its next steps under FR-059. *(Basis: proposal; product request for the failure; observed fact, documentation: a gateway's
  sign-in page or a web page can answer at an address that is not the API.)*
- **FR-036:** IF FR-035 applies, THEN THE SYSTEM SHALL NOT tell the failure as "the reply could not be read"
  (PRD-003 FR-027) or "not found", SHALL NOT offer "try again" as its only next step, and SHALL show none of the
  answer. *(Basis: proposal.)*
- **FR-037:** IF the check meets a failure that PRD-003 FR-012 names and FR-031 to FR-035 and FR-054 do not cover,
  such as the server having a problem or too many requests, THEN THE SYSTEM SHALL tell it with that kind and the
  next step of PRD-003 FR-056, naming the step that failed (FR-024). *(Basis: proposal.)*
- **FR-046:** IF the check of Multica Cloud fails, THEN THE SYSTEM SHALL show on the welcome screen, with both
  choices still offered, the step that failed (FR-024) and its outcome as FR-008 assigns it, the likely causes in
  order, each with its next step, and a way to check Multica Cloud again with one tap. When the "reached" step
  failed, the causes are: the phone has no working connection, so connect it; the network intercepts the
  connection, such as a hotel or café Wi-Fi sign-in page, so sign in to the network in the browser; Multica Cloud
  is unavailable, so try again later. When the "secure" or "is Multica" step failed, the network that intercepts
  the connection comes first, then Multica Cloud being unavailable. When Multica Cloud itself answers that it is not
  ready (FR-056), the only cause is that Multica Cloud is unavailable, so try again later. These next steps fall
  under FR-059.
  *(Basis: proposal.)*
- **FR-059:** WHERE a failure of the check gives, for a likely cause, a next step other than try again, sign in
  again or wait, THE SYSTEM SHALL offer it beside the next step PRD-003 FR-056 gives, if any; each such next step,
  in FR-031, FR-032, FR-033, FR-035, FR-046, FR-054 and FR-055, is an exception to PRD-003 FR-014 until PRD-003 is revised
  to take it in. *(Basis: product request for a next step per cause; proposal for the exception.)*

**Success**

- **FR-038:** WHEN the check of Multica Cloud passes, or WHEN the person continues from the address screen under
  FR-062, THE SYSTEM SHALL remember the server, so that the welcome screen does not
  appear on the next start (FR-002); a passed check of the address screen is not remembered before the person
  continues; it stays remembered, with the way back of FR-047, until the person signs in. *(Basis: product
  request; the product owner settled that a preview never advances; proposal for remembering it when sign-in
  opens, so that a person who leaves sign-in, for example to read a code in their mail, comes back to sign-in.)*
- **FR-047:** WHILE sign-in shows for a server the person has not yet signed in to, THE SYSTEM SHALL offer a way
  back that forgets that server and shows, for a self-hosted server, the address screen with its address in the
  field, the passed outcome of its check, and Continue available, since the latest check passed for that address
  (FR-062), and for Multica Cloud, the welcome screen with its two choices. The first connection still counts
  after this way back, and App settings and the connection manager stay reachable (FR-066, FR-068). *(Basis: proposal, so that a mistaken choice can be undone.)*
- **FR-039:** WHEN the check of Multica Cloud started by its tap passes, THE SYSTEM SHALL open sign-in without
  asking the person for another tap. No check of the address screen, preview or check again, SHALL open sign-in
  when it passes; sign-in opens from there only when the person continues (FR-062). *(Basis: product request; the
  product owner settled that a passed preview never opens sign-in and that the person continues explicitly.)*
- **FR-040:** WHEN the check of Multica Cloud passes, THE SYSTEM SHALL show on the welcome screen that every step
  passed and that Multica Cloud was reached, until sign-in opens by itself after the short pause the design sets, with nothing for the person to
  dismiss. *(Basis: proposal; observed fact, platform guideline: people expect success and mainly need to hear
  about failure.)*
- **FR-041:** IF the check fails or is cancelled, THEN THE SYSTEM SHALL NOT remember the server, so that the
  welcome screen appears on the next start. *(Basis: proposal.)*

**Coming back**

- **FR-042:** WHEN the welcome screen appears after the person forgot a server they had signed in to, THE SYSTEM
  SHALL show it as on first launch, except that App settings and the connection manager are reachable (FR-068),
  with its two choices and nothing from the forgotten server; if the person then opens the address screen, its
  field is empty. FR-047 covers going back before signing in. *(Basis: proposal.)*
- **FR-043:** WHEN the person returns to the app from the background while a check is running, THE SYSTEM SHALL
  show the address screen with the address kept and the check's progress, and SHALL NOT start another check.
  *(Basis: product request; the product owner settled the rule for returning during or after an attempt.)*
- **FR-044:** WHEN the person returns to the app from the background after a check ended, whether it ended while
  the app was away or before the person left, THE SYSTEM SHALL keep the address and show where the attempt stands:
  sign-in if the check of Multica Cloud passed (FR-039); for a check of the address screen that passed, its
  outcome with Continue available (FR-061, FR-062), and sign-in not opened; its outcome, with the address ready to edit and a way to check it again with one tap, if it failed or was
  cancelled. Returning alone SHALL NOT start a check, a preview included, and SHALL NOT open sign-in or count as
  continuing (FR-065). *(Basis:
  product request; the product owner settled the rule for returning during or after an attempt, and that a
  preview never opens sign-in.)*
- **FR-045:** WHEN the app opens again after the system ended it during a check, THE SYSTEM SHALL show the address
  screen with the address in the field and no check running, and offer check again (FR-061), which starts it with
  one tap.
  *(Basis: proposal; observed fact, platform guideline: text entered is restored after the system ends an app.)*
- **FR-057:** WHEN the app opens again after the system ended it while the address screen showed, THE SYSTEM SHALL
  show the address screen with what the person had typed in the field, whether or not it was checked; the restored
  text starts no preview (FR-060), and check again (FR-061) checks it with one tap.
  *(Basis: proposal; observed fact, platform guideline.)*

**After the first connection**

- **FR-066:** THE SYSTEM SHALL count the app's first connection when the check of Multica Cloud passes, or when
  the person continues from a passed check of the address screen (FR-062), which is when the server is first
  remembered (FR-038); a preview, or a passed check of the address screen without Continue, SHALL NOT count. THE SYSTEM SHALL keep the first
  connection across starts, and forgetting a server SHALL NOT undo it. WHILE the app has never connected, THE
  SYSTEM SHALL offer only setup: the welcome screen and the address screen, with the check's progress, correction,
  cancel and check again; a link that opens the app SHALL land in setup. *(Basis: product request, the owner's
  remark that nothing in the app works until it has connected for the first time; proposal for when the first
  connection counts and what setup offers.)*
- **FR-067:** WHILE the app has connected at least once, THE SYSTEM SHALL keep App settings and the connection
  manager reachable, whether or not the person is signed in and whether or not the server can be reached.
  Workspace content SHALL still require a signed-in session. This document asks of the screens it does not own a
  one-tap way to the connection on the sign-in screen and on the screens PRD-003 states for a server that cannot
  be reached; it is a requirement on the sign-in feature and on PRD-003 until they are revised to take it in.
  What that way shows, such as the server, its last successful connection, check again and changing the server,
  belongs to the later feature for connecting after the first run. *(Basis: product request, the owner's remark
  that once the app has connected, its settings and the connection manager can be changed; proposal for the
  one-tap way, so that an outage the person needs to fix does not lock them out of the fix.)*
- **FR-068:** WHEN the person forgets a server after the first connection, through the connection manager or a
  later feature, THE SYSTEM SHALL clear that server's details, show the welcome screen with its two choices
  (FR-042), and keep App settings and the connection manager, now empty, reachable. The way back from sign-in of
  FR-047 is an exception: it keeps the address, the passed outcome and Continue as FR-047 states, and adds only
  that App settings and the connection manager stay reachable. THE SYSTEM SHALL keep "no server selected", after
  a server is forgotten (FR-042, FR-047), apart from "never connected" (FR-066): only "never connected" limits
  the app to setup. *(Basis:
  proposal, following the owner's remark on the first connection.)*

**Qualities**

- **NFR-001:** THE SYSTEM SHALL let a person complete the Multica Cloud path and the self-hosted path with the
  phone's screen reader alone, with every control and the field's label read out, and each step's state where the
  steps show (FR-024). *(Basis: product request.)*
- **NFR-002:** THE SYSTEM SHALL meet PRD-003 NFR-003 on this screen, and have the screen reader also announce
  each change of a step's state where the steps show (FR-024), a problem found before sending (FR-016, FR-019),
  the server reached (FR-040), and the outcome of a preview (FR-061). *(Basis: product request; proposal for the added announcements.)*
- **NFR-003:** THE SYSTEM SHALL meet PRD-003 NFR-004 and NFR-005 on this screen, with "check again" counted as a
  "try again" step. *(Basis: proposal.)*
- **NFR-004:** THE SYSTEM SHALL make every control on the screen no smaller than the phone platform's minimum
  touch target. *(Basis: proposal; observed fact, platform guideline.)*
- **NFR-005:** THE SYSTEM SHALL keep every text on the screen whole, with no truncation, and every control
  reachable, at the largest text size the phone offers, accessibility sizes included. *(Basis: product request;
  observed fact, platform guideline.)*
- **NFR-006:** THE SYSTEM SHALL follow the phone's light or dark appearance, and meet the phone platform's minimum
  contrast in both. *(Basis: product request; observed fact, platform guideline.)*
- **NFR-007:** THE SYSTEM SHALL meet every requirement of this document with the phone held in portrait.
  *(Basis: product request.)*
- **NFR-008:** WHILE the keyboard is open on a small phone, THE SYSTEM SHALL keep the field, its label,
  Continue and any message about the entry visible. *(Basis: product request; observed fact,
  platform guideline. Checkable once the design names the small phone; see Key Entities.)*
- **NFR-009:** WHEN the person changes the text size or the appearance while on the welcome screen, THE SYSTEM
  SHALL keep what was typed and a running check. *(Basis: proposal; observed fact, platform guideline: such a
  change rebuilds the screen.)*

## Edge Cases

- **Multica Cloud's address typed as a self-hosted server.** It is checked like any other address and passes;
  the app then talks to Multica Cloud.
- **Multica Cloud's web address.** On Multica Cloud, the web address answers the health and configuration
  requests as the API address does, so FR-015 and the first cause of FR-035 matter only for a self-hosted install.
  The web address answers the readiness request with the web app's own "not found" page, while the API address
  answers it. *(Observed fact, black-box check on 2026-12-20: plain requests with no credential for the health,
  configuration and readiness answers at `https://multica.ai` and `https://api.multica.ai`. One data point, not a
  rule.)* So under FR-056 readiness goes unchecked when the web address is entered. *(Proposal; FR-056.)*
- **A self-hosted web app's address on a newer release.** Such a release forwards the health and configuration
  requests to the API, and the web image alone does not carry live updates. *(Observed fact, documentation: the
  forwarding of the health request on newer releases is implied by the quickstart and stated in the advanced
  self-hosting guide, which supports it.)* Under
  the proposed FR-056, a readiness question that something other than the server answers does not fail the check,
  so the address can pass it, and live updates then fail after sign-in, outside this screen, unless a reverse
  proxy routes them. This is the reason FR-015 asks for the API's address. *(Proposal.)*
- **A single-origin install**, where one reverse proxy serves the web app and the API at one address, as the
  documentation shows for small servers. The person enters that one address (FR-015). The documented setup routes
  the health and live-update requests to the API, so the check can pass. Readiness is documented only
  at the backend's own port, not at the single address, and the documented setup sends the readiness request to
  the web app, not directly to the API. *(Observed fact, documentation.)* Whether the web app forwards it is not
  documented. That something other than the server, probably the web app, answers the readiness question there is
  an inference, not an observation. Under the proposed FR-056, a readiness question that something other than the
  server answers does not fail the check, so readiness is, by inference, never checked on such an install, and a
  server whose database is down passes every step and is told at sign-in. *(Proposal; FR-056.)*
- **A host name on the home network over plain HTTP**, such as `http://nas.lan:8080`. FR-049 counts it as public
  by its spelling, so FR-019 refuses it before sending and offers its IP address instead. *(Proposal;
  FR-049.)*
- **An address in `100.64.0.0/10` that is not on a tailnet**, such as one a mobile carrier uses. FR-058 counts
  it as private, as it counts every address in that range, so plain HTTP to it is allowed with the notice of
  FR-020, and if it cannot be reached FR-032 names Tailscale only as "if this is a Tailscale address".
  *(Proposal; FR-050 and FR-058.)*
- **A tailnet server known by a name without `.ts.net`**, such as a short machine name or a public name an
  administrator publishes. FR-049 counts it as public, so plain HTTP to it is refused, with FR-019 offering its IP address or its full
  `.ts.net` name instead, and FR-032 does not apply
  if it cannot be reached; FR-031's causes still name the phone not being on the server's network.
- **The person closes the app fully during a check.** FR-045 and FR-057 cover only the system ending the app.
  A full close by the person starts clean, as platform guidance expects: no server is remembered (FR-041), so the
  welcome screen appears, and what was typed is not kept. *(Proposal.)*
- **A pause in the middle of a host name**, such as at `multica.exa`, starts a preview of that partial name if
  FR-016 does not refuse it. The preview sends no credential. If it fails, its outcome shows beside the field
  without changing what was typed (FR-061); the next edit clears it (FR-063), and nothing is remembered from it
  (FR-038).
- **Continuing long after going back from sign-in.** After the way back of FR-047, Continue stays available on
  the earlier pass (FR-062), so a person who continues hours later goes to sign-in without a new check. This is a
  deliberate choice: sign-in itself talks to the server, so a server that has gone or stopped working fails there
  with a PRD-003 kind. *(Proposal; FR-038 and FR-047.)*
- **Plain HTTP to Multica Cloud's API** gets no answer rather than a refusal. FR-019 refuses a public plain HTTP
  address before anything is sent, so the person never waits on it.

## Key Entities

- **Server:** the Multica server the app talks to, as in PRD-003: Multica Cloud, or a self-hosted server the
  person named.
- **Address screen:** the one screen the self-hosted choice opens from the welcome screen (FR-009). It holds the
  address field, the check's progress, and its outcome and recovery. Multica Cloud's check and its outcome stay on
  the welcome screen (FR-007, FR-046).
- **Configured server:** a server the app remembers (FR-038). The welcome screen shows only while there is none.
- **App settings:** the app's local settings, kept on the phone, which need neither a server nor a sign-in.
- **First connection:** the moment FR-066 counts, kept across starts. Before it the app is "never connected" and
  offers only setup; after a server is forgotten it has "no server selected", which is a different state
  (FR-068).
- **The check:** the questions the app asks an address, with no credential, before sign-in: whether it can be
  reached, whether the connection is secure, and whether it is a Multica server.
- **Preview:** a check of the address screen's field that starts by itself after a pause in typing (FR-060).
  Checking again runs it once more for the same address (FR-061). Neither ever opens sign-in.
- **Continue:** the address screen's way on to sign-in, by a tap, a submit from the keyboard or a screen reader
  action, available only while the latest check has passed for the address in the field (FR-062, FR-065). On the
  welcome screen, the tap on Multica Cloud starts its check, and a pass opens sign-in (FR-039).
- **Step:** one of those three questions, named to the person as "reached", "secure" and "is Multica". A failure
  names the step that failed.
- **Private address:** an address FR-049 counts as private.
- **Tailnet address:** an address FR-050 counts as a tailnet address. The app uses it only to explain a failure
  (FR-032). Which tailnet addresses may use plain HTTP is FR-049's and FR-058's to say.
- **Small phone:** the smallest screen the app supports, which the design names. Until it does, FR-005 and
  NFR-008 cannot be checked.

## Success Criteria

- **SC-001:** On a fresh install with a working connection, a person reaches sign-in for Multica Cloud with one
  tap after the welcome screen appears, and types nothing.
- **SC-002:** On a fresh install, a person reaches sign-in for a reachable self-hosted server served over HTTPS by
  pasting its address and, once its check has passed, continuing, with no other input.
- **SC-003:** For each failure of FR-031 to FR-035, FR-037, FR-046, FR-054, FR-055 and FR-056, a test that drives it finds the step
  named where the steps show (FR-024), the kind of PRD-003 FR-012 where FR-029 requires one, each likely cause with
  its next step, and for a self-hosted address the address still in the field; and no screen in any test shows a
  status code or the content of an answer. Against a server that answers that it is not ready, the check fails
  under the "is Multica" step with "the server had a problem"; against one whose readiness request something other
  than the server answers, the check passes; and for a self-hosted address a redirect from HTTPS to plain HTTP fails at the "secure" step,
  giving as the cause that the server redirects to an address that is not secure, with the next step to have the
  person who hosts the server fix the redirect.
- **SC-004:** In a test of each entry of FR-016 and of a public plain HTTP address (FR-019), the phone sends no
  request; `http://100.64.0.1:8080` is checked, with the notice of FR-020 (FR-058).
- **SC-005:** Against a server that takes the connection and never answers, the check ends with "the server took
  too long" within the time limit the design sets, and cancelling before then returns to the field with the
  address kept and no later result.
- **SC-006:** After Multica Cloud's check passes, or the person continues from a passed check of the address
  screen, and the app is fully closed and opened again, the welcome screen does not appear; after a failed or
  cancelled check, or a passed one the person did not continue from, it does. After the first connection, with
  Tailscale switched off and the app opened again, the person changes a local preference, opens the connection
  manager, and, once the route is back, checks again from it; none of this needs a sign-in or a pass through the
  welcome screen (FR-067). This recovery test runs twice, signed out and signed in, and both runs reach the
  connection manager through the one-tap way that the sign-in feature and PRD-003 own (FR-067); until that way
  exists, both runs are pending for those documents, not failed here. This document runs the remaining parts
  alone: before the first connection, a link that opens the app lands in setup and App settings are not offered;
  after a server is forgotten, the welcome screen shows its two choices, and App settings and an
  empty connection manager stay reachable (FR-066, FR-068).
- **SC-007:** In a pass with the screen reader on, a person completes both paths, and each state of NFR-002 is
  announced when it appears.
- **SC-008:** On a small phone at the largest text size, in light and in dark, with the keyboard open, a review of
  the screen finds no text cut off and the field, its label and Continue visible.
- **SC-009:** On a phone joined to a tailnet, with Tailscale disconnected, a tailnet address fails at the "reached"
  step with the Tailscale cause first; after Tailscale is connected and the person returns, nothing starts by
  itself; one tap checks the same address again, and once it passes one tap on Continue reaches sign-in.
- **SC-010:** In airplane mode, tapping Multica Cloud ends on the welcome screen with the failure, both choices,
  and a check-again control; with the connection back, one tap on it reaches sign-in.
- **SC-011:** Each of `https://multica.example.com ` (trailing space) and `https://multica.example.com/` reaches
  the check as `https://multica.example.com`, and the address checked is shown where it differs from the entry;
  `http://[fd00::1]:8080` reaches the check as an IPv6 address (FR-053); and a redirect from
  `https://a.example` to `https://b.example` is followed and `https://b.example` is shown as the address checked
  (FR-055).
- **SC-012:** On a phone joined to a tailnet, with Tailscale disconnected when a check of a tailnet
  address starts, the person switches to the Tailscale app, connects it, and returns before the check ends.
  Observed on the phone, through a capture of its traffic or its record of check attempts: the phone has started one check
  attempt only; the address screen shows that same check's progress, continuing rather than starting again, with
  the address kept; and the person types nothing (FR-043). A tap on Continue, a submit from the keyboard or a screen
  reader action while that check runs starts no attempt and opens nothing (FR-065). If the person then checks
  again once, the first attempt ends; when the new attempt fails and the first one's reply, a pass, arrives late,
  only the new failure is shown or announced, and Continue stays unavailable (FR-027, FR-063). *(Device check;
  pending a phone.)*
- **SC-013:** On the same phone, with Tailscale disconnected when a check starts, the person switches to the
  Tailscale app during the check and returns after it has ended. Observed on the phone as in SC-012: the screen
  shows the passed outcome with Continue available and sign-in not opened if the check passed, or the outcome with
  the address ready to edit and a check-again control if it failed; the phone starts no check
  attempt on return; and checking again needs one tap and no typing (FR-044).
  *(Device check; pending a phone.)*
- **SC-014:** The person types `server.example`, pauses until its preview starts, then appends `:8443`, and the
  reply to the first preview arrives after the reply to the second. Observed on the phone, or against a server
  that delays its replies: only the result for `server.example:8443` is shown, announced by the screen reader, or
  used if the person continues, and nothing of the result for `server.example` appears at any point (FR-063).
  *(Device or observed check; pending.)*
- **SC-015:** In a test of the address screen, the person types an address one character at a time with gaps
  shorter than the pause of FR-060: no new check starts while the typing goes on, and one preview starts once the
  pause has passed after the last character. A paste followed by the pause starts one preview. An entry that FR-016
  or FR-019 refuses starts none, and once the pause has passed the screen says why Continue is not available. The
  person types `multica.example.com` and taps check again 200 ms later: the phone makes one check attempt, and no
  preview starts when the pause would have passed (FR-027, FR-060).
- **SC-016:** The watch time below is longer than the pause of FR-060 plus the check's time limit (FR-028).
  After a preview passes, sign-in does not open within the watch time; one tap on Continue then opens sign-in,
  and the phone starts no new check attempt for it. In a separate run, after a preview passes and the app is
  fully closed and opened again without continuing, the welcome screen appears. After checking again passes,
  sign-in does not open within the watch time, until the person continues (FR-038, FR-039, FR-061, FR-062). And
  with A and B both reachable Multica servers, A behind a server that delays its replies as in SC-014: the person
  enters A and pauses until A's preview has started, edits the field to B, and presses Return on the keyboard
  while B is being checked; B's check passes, and A's reply, a pass, arrives after that. Observed on the phone:
  Return does nothing; while B is checked, Continue is not available and the screen says why; after B passes,
  Continue is available for B only, and the address screen stays open for the watch time until the person
  explicitly continues; and A's late pass never makes Continue available or is used for B (FR-062 to FR-065).
  *(This last part: device or observed check; pending.)*
- **SC-017:** *Retired; its check is now part of SC-016. The ID is not reused.*

## Assumptions

- The server tells, without a credential, whether it is a Multica server, whether it is ready, and what it
  supports, as recorded from its contract in the published source at `multica-ai/multica@be5fae2` and observed on
  Multica Cloud and on one self-hosted server.
- The phone platform decides which certificate authorities the phone trusts by default, and lets the person add
  others that the phone's settings may trust; the app trusts those two kinds (FR-034) and adds no way around them.
- Tailscale, when used, runs as its own app on the phone and provides the route. The app cannot see whether it is
  connected, so a failure to reach a tailnet address names it only as a likely cause.
- No user research or task measurements exist for this screen yet; the user stories are assumptions about what
  people need.

## References

- [AGENTS.md](../../AGENTS.md#the-goal-the-experience-on-a-phone) - Source: The goal for the experience on a
  phone, which every requirement here applies to the first screen
- [adr-004](adr-004-multica-client.md) - Source: Compatibility read from the capabilities the server declares,
  with no minimum server version (FR-061)
- [prd-003](prd-003-server-connection.md) - Source: The failure kinds (FR-012), their next steps (FR-014, FR-056),
  keeping what the user entered (FR-009) and the accessibility qualities (NFR-003 to NFR-005) this screen reuses
- [Multica self-host quickstart](https://www.multica.ai/docs/self-host-quickstart), accessed 2026-12-20 - Source:
  The separate web and API addresses, what the web address forwards, and installs served at the root of a host
- [Multica troubleshooting](https://www.multica.ai/docs/troubleshooting), accessed 2026-12-20 - Source: The
  command-line tool's check, its time limit including redirects, and answers that are not the API
- [Multica advanced self-hosting guide](https://github.com/multica-ai/multica/blob/9a71bcf/SELF_HOSTING_ADVANCED.md),
  at `9a71bcf` - Supporting: The paths the web address forwards and the deployments it describes
- [Tailscale IP addresses](https://tailscale.com/docs/concepts/tailscale-ip-addresses),
  [reserved addresses](https://tailscale.com/docs/reference/reserved-ip-addresses),
  [IPv6](https://tailscale.com/docs/concepts/ipv6) and
  [CGNAT conflicts](https://tailscale.com/docs/reference/troubleshooting/network-configuration/cgnat-conflicts),
  accessed 2026-12-20 - Source: The tailnet address ranges and the carriers' shared range (FR-049, FR-050, FR-058)
- [Tailscale other VPNs FAQ](https://tailscale.com/docs/reference/faq/other-vpns), accessed 2026-12-20 - Source:
  Address conflicts in the carriers' shared range, and routes to ordinary addresses through the tailnet (FR-050,
  FR-058)
- [Tailscale MagicDNS](https://tailscale.com/docs/features/magicdns),
  [DNS in Tailscale](https://tailscale.com/docs/reference/dns-in-tailscale) and
  [Funnel](https://tailscale.com/docs/features/tailscale-funnel), accessed 2026-12-20 - Source: Tailnet names, short
  machine names, public names an administrator publishes, and names shared publicly (FR-049, FR-050)
- [Tailscale encryption](https://tailscale.com/docs/concepts/tailscale-encryption), read 2026-12-20 - Source:
  End-to-end encryption of all traffic between devices (FR-058)
- [Tailscale HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates), read 2026-12-20 -
  Source: Publicly trusted certificates for a tailnet host's `.ts.net` name (FR-034)
- [Android network security configuration](https://developer.android.com/privacy-and-security/security-config),
  read 2026-12-20 - Source: Which apps trust certificate authorities the person added (FR-034)
- [Tailscale IP pool](https://tailscale.com/docs/reference/ip-pool), accessed 2026-12-20 - Source: The default IPv4
  range and its description as private (FR-058)
- [RFC 1918](https://www.rfc-editor.org/rfc/rfc1918), [RFC 1122](https://www.rfc-editor.org/rfc/rfc1122),
  [RFC 4193](https://www.rfc-editor.org/rfc/rfc4193), [RFC 4291](https://www.rfc-editor.org/rfc/rfc4291),
  [RFC 3927](https://www.rfc-editor.org/rfc/rfc3927) and [RFC 6761](https://www.rfc-editor.org/rfc/rfc6761) -
  Source: The private IPv4 ranges, the IPv4 loopback range, IPv6 unique local addresses, the IPv6 loopback and
  link-local addresses, IPv4 link-local addresses, and the name `localhost` (FR-049)
- Apple Human Interface Guidelines, accessed 2026-12-20 - Source: platform guidance on
  [onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding) (FR-005),
  [virtual keyboards](https://developer.apple.com/design/human-interface-guidelines/virtual-keyboards) (FR-012,
  NFR-008), [text fields](https://developer.apple.com/design/human-interface-guidelines/text-fields) (FR-014),
  [feedback](https://developer.apple.com/design/human-interface-guidelines/feedback) (FR-040),
  [launching](https://developer.apple.com/design/human-interface-guidelines/launching) (FR-045, FR-057),
  [accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) (NFR-004, NFR-005, NFR-006),
  [typography](https://developer.apple.com/design/human-interface-guidelines/typography) (NFR-005) and
  [dark mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode) (NFR-006); and the
  [URL keyboard type](https://developer.apple.com/documentation/uikit/uikeyboardtype/url) (FR-012)
- Android developer documentation, accessed 2026-12-20 - Source: the
  [URI input type](https://developer.android.com/reference/android/text/InputType) (FR-012, FR-013), the
  [URI keyboard type](https://developer.android.com/reference/kotlin/androidx/compose/ui/text/input/KeyboardType)
  (FR-012, FR-013), [accessible touch targets](https://developer.android.com/guide/topics/ui/accessibility/apps)
  (NFR-004), [saving UI state](https://developer.android.com/topic/libraries/architecture/saving-states) (FR-045,
  FR-057) and [configuration changes](https://developer.android.com/guide/topics/resources/runtime-changes)
  (NFR-009)
- The screens and storyboard for the welcome screen, not yet drawn - Leads to: The layout, states and wording of
  this screen
- The decision record for the welcome screen, not yet written - Leads to: The flow, states and wording adopted
  from those screens
- The decision record on the server address, not yet written - Leads to: How the address the person enters is
  stored
