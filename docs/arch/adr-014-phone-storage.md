---
name: "adr-014-phone-storage"
description: "What the first release keeps on the phone and how: the credential in the phone's protected store, bound to the server that issued it; one active server record that a change replaces only when sign-in to the new server succeeds; the chosen workspace, the dated workspace list and the dated agents copies scoped to one server, one account and one workspace; what sign-out, a completed server change and a different account clear; and stored formats that every later version reads. Load when writing or reviewing code that stores, reads, scopes or clears anything on the phone, credentials included."
type: "adr"
status: "proposed"
---

# What the App Keeps on the Phone

## Context

Every screen of the first release stores something on the phone. The welcome screen remembers a server
([prd-005](prd-005-welcome-screen.md) FR-038, FR-066). Sign-in keeps a credential
([prd-012](prd-012-sign-in-session-recovery.md) FR-011, FR-032). Workspace selection remembers the chosen workspace
and a dated list ([prd-009](prd-009-workspace-selection.md) FR-014, FR-021). The agents screen shows a dated copy
offline ([prd-007](prd-007-first-release-agents.md) FR-021, NFR-004). [AGENTS.md](../../AGENTS.md#brief-led-changes)
asks for a decision record before a change sets a trust boundary or changes how or where data is stored on the
phone, credentials included. Each screen holds one part of one decision. This record states the whole decision once,
so that each screen can be built from a short brief.

The forces that shape the decisions:

- **The experience on a phone** ([AGENTS.md](../../AGENTS.md#the-goal-the-experience-on-a-phone)). The app opens on
  what the person last saw and shows it at once (prd-007 NFR-004). An absent connection degrades the app, never
  breaks it, and stale data is marked as stale. A screen does not wait for the server before it shows what the phone
  already holds.
- **One credential that must not leak.** The credential is the one secret the app holds. No other app may read it
  (prd-012 FR-046), it is not found in a backup (prd-012 SC-025), and it goes only to the server that issued it
  (prd-012 FR-047, prd-003 FR-002).
- **A server change that cannot strand the person.** A change that fails or is cancelled before sign-in on the new
  server leaves the previous server, its session, its workspace and its data in place (prd-007 FR-048, prd-012
  FR-070, FR-071). Only a completed change removes what belonged to the previous server (prd-003 FR-071).
- **Data that belongs to one place.** One account's workspaces are never shown to another (prd-009 FR-051). A
  workspace is told apart by the identifier the server gives it, never by its name (prd-009 FR-018). Two servers can
  hold workspaces with the same names and identifiers.
- **Upgrades that keep the person where they were.** An update over the air and a new build installed over the old
  one both keep the person signed in, on the same server and workspace (prd-007 FR-050, FR-051), and keep text typed
  and not submitted (FR-052, FR-053).
- **A session that the server ends, not the phone.** prd-012 FR-041 and FR-042 state that a session ends only when
  the server refuses the credential, and that offline the dated copy stays readable whatever time has passed.

**Sources.** This record is written from the merged documents in `docs/arch/` that it cites, and from Multica's
public page "Authentication and tokens" (multica.ai/docs/auth-tokens), read on 2026-12-20, including the sections
"Browser sign-in sessions", "Personal access tokens", "Using a PAT in API requests" and "Logging out and revocation",
as
[adr-006](adr-006-clean-room-compatibility.md) decision 1 proposes. That decision lists the upstream public
documentation and the web app observed as a user among the allowed sources only in a part marked **Proposed**, which
waits for the owner's acceptance. This record relies on that part as proposed, not accepted, and the facts it draws
from the public page and from what the web app showed a user stand or fall with it. Every server fact below is one of those documents'
reported or documented facts, cited through the document that states it, except where it is marked **Observed**.
A fact this record draws from the public page is cited through the merged document that records it, or is Observed,
so none rests on the page alone.
An Observed fact comes from one black-box observation, made on 2026-12-20, of Multica's released server and web app
images at the lower bound of the range, `v0.15.0` (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), and, for renewal,
at `v0.4.44` (`c7f259c70a60bff30011c403fada79ab382f608a`) and `v0.5.0` (`2df765a3c8f39789c9fb76316378bcffc20d22d9`).
The servers were run from the upstream self-host compose file and its example environment, which the owner allowed
for these checks on 2026-12-20 in a ruling recorded on the project's tracker, not in a document. The environment set `AUTH_TOKEN_TTL=120s` at every
release, so that a session passed half its lifetime within minutes instead of the default 30 days, and every renewal
fact below was observed at that setting. The one change to the compose file was at `v0.4.44` and `v0.5.0`: a
three-line override that passes only that variable to the server, because the upstream compose file at those
releases does not. Whether the owner's ruling of 2026-12-20 covers that override is open for the owner to say. Each fact
observed at `v0.4.44` or `v0.5.0` is marked "pending the owner's ruling on the compose override" where it is used; the mark clears
when the owner rules on the override. The `v0.15.0` facts ran without it and carry no override mark, cookie renewal included. The servers were observed only through the web app as a user and through direct requests. What was seen through the
web app as a user, on its screens, rests on adr-006 decision 1's proposed part. What was seen through direct requests
rests on the owner's permission of 2026-12-20, which covered running the released images with the upstream compose
file and its example environment for these checks. The checks also recorded the requests the web app sent; that was
how they were run, and whether the owner's permission covers it is open for the owner to say. Each fact taken from
that recording is marked "recorded from the web app's requests, pending the owner's ruling on recording" where it is used; the mark clears when the owner rules
whether the permission covers the recording. "Unconfirmed" is used only for a release in decision 18. Two depend on it alone: the web app sending no renewal request (decision 3,
decision 18 and Q10), and the 12-character length of `token_prefix` (decisions 11 and 18). The `Set-Cookie` on the
check of a code and the field names `GET /api/tokens` lists were also seen by direct request. adr-006 decision 1 does not yet list direct requests to a running server or recording the web app's
requests, so its revision should add both. Each Observed fact
rests on that one observation at one release. The observation is of the released images, not of a revision of
this record, so it holds for every revision unchanged. It shows what the server did then; it is not a published contract,
and it is not yet a recorded exchange in the form adr-006 decision 13 asks for. Nothing is taken from upstream
source.

**The standing of the questions this record depends on.** Six questions were put to the owner while the
requirements were written, and four more arose while this record was reviewed. All ten are listed under
[Open Questions](#open-questions). The owner answered all ten on the project's tracker on 2026-12-21, each by
choosing its recommended default. This record states each recommended default
as the proposed decision and marks the decision with the question it waits on; for an answered question the marker
stays, and points to the answer. Four of the first six are recorded in merged prd-012 with an owner-decision basis:
the session kept after a code (FR-011), a session ended only by the server (FR-041, FR-042), the previous account's
data held until sign-in completes (FR-053, FR-055), and the server's own answer for an unknown email (FR-018). The
owner has answered all four here (Q1, Q2, Q3, Q6), each as prd-012 records it.

**Out of scope.** The screens, wording and layout are the screens' own. How a typed address is normalised, and what
the check asks a server, belong to the decision records named in [adr-013](adr-013-welcome-screen.md)'s Context.
Signing and delivering a build or an update belong to the release decision record. Several saved servers, pairing and
routes come after the first release. Decision 6 states how the one-server record extends to them.

## Terms

- **Protected store:** the phone's own store for secrets. This record requires of it that its items are readable
  only by this app and are not copied to a backup or to another phone. Those are the properties decision 1 proposes
  and prd-012 SC-025 verifies; no source this record is written from states them as facts of either platform.
- **App store:** the app's private storage on the phone. It is readable only by this app, it survives an update over
  the air and a new build installed over the old one, and decision 1 proposes that it be left out of the phone's
  backup.
- **Server key:** the value that names one server in storage. It is `cloud` for Multica Cloud, and for a self-hosted
  server, its address in the normalised form the address decision record states.
- **Sign-in:** one completed sign-in to one server, by code or by pasted token. It begins when that sign-in completes
  and ends when the server refuses its credential, when the person signs out, or when its server is removed. Each
  sign-in has its own identifier, made on the phone when it completes. A renewal of the session (decision 3) keeps
  the same sign-in, so the current credential is the current sign-in, whatever value its session has today.
- **Account slot:** the part of the scope that names the account. It is the account identifier the server gives
  (prd-009 FR-053) once the phone has learned it, and until then a provisional slot named after the sign-in
  (decision 13).
- **Scope:** the server key, the account slot and, for data inside a workspace, the workspace identifier (prd-009
  FR-018) that a stored item belongs to.
- **Dated copy:** data loaded from the server and kept with the time of its last successful load (prd-007 FR-020).

## Decision

The decisions are proposed. Each one names the requirements it answers and the alternative it rejects. A decision
that waited on an owner question names it as **Waits on Q*n***, now marked answered.

### What is kept, and where

1. **The credential is kept in the protected store, and nothing else is** (prd-012 FR-046, SC-025).
   The protected store holds one item per server key, named by that key, and the item holds exactly two things: the
   credential value and its kind, either a session from a code or a pasted personal access token. Everything else this
   record names is kept in the app store: the server record, the sign-in identifier, the account slot and email, the
   renewal times, the marks of decisions 9 and 12, the chosen workspace, the dated workspace list, the dated agents
   copies, the typed text of decision 16 and the first connection. This record proposes that the item be readable
   once the phone has been unlocked after it started, so that a renewal on a return to the app (decision 3) can read
   it, and that it never be restored to another phone. The proposed mechanism is Expo's SecureStore module. That it
   meets these properties on iOS and Android is to be verified, not assumed: no source this record is written from
   describes the module, so library and options are the implementation's choice, provided that prd-012 SC-025 passes
   on both platforms.

   **This record also proposes that the app store be left out of the phone's backup** (prd-012 FR-046, SC-025). A
   phone restored from a backup, or a new phone set up from one, then starts as a first install, as prd-007 and
   prd-012 state for an uninstall. The sources do not settle this: prd-012 Edge Cases records that whether the phone's
   backup brings back data the app keeps outside protected storage is untested, and gives that check to the upgrade
   checks of the automated releases requirements, which are not written yet. The rule below for a missing credential
   holds whether or not the exclusion works.

   **A credential that is missing is told apart from one whose read failed** (prd-012 FR-040, FR-041; prd-007
   FR-050, FR-051). The app store records each committed sign-in, so the app knows when a credential should exist.
   - **Missing:** the protected store answers that it holds no item for a committed sign-in, as after a restore that
     brought the app store back anyway. The app treats it as decision 12 treats a refused credential: the signed-out
     mark is written, and the account's data stays readable until a sign-in is compared with it under decision 13.
     Nothing is lost that could have been used, since no credential is left to send.
   - **Read failed:** the protected store holds the item but the read fails, for example before the phone has been
     unlocked once since it started. Nothing in storage changes, the item is never removed, and the read is tried
     again at the next start or return, as decision 3 does for a renewal that fails. Until it succeeds, the dated copy
     shows with its time (prd-007 NFR-004), requests that need the credential are not sent, and the person is not
     asked to sign in. **Waits on Q9: answered, default chosen (see [Open Questions](#open-questions)).** Q9 asked whether a read that keeps failing may ever end the session, which prd-012
     FR-041 allows only on the server's refusal. The default is never: the person can still sign out by hand.

   **The app-store record commits each step, and the protected store is written first** (prd-007 FR-048; prd-012
   FR-011, FR-032). A sign-in writes its credential to the protected store item under its server key, then commits
   by one app-store write that records the sign-in identifier, the account slot and, during a change, the move of the
   active pointer (decision 8). In the prompt, the same write also removes the signed-out mark of decision 12. A
   protected store item with no committed app-store sign-in is an orphan, and so is one found beside the signed-out
   mark, since a refused sign-in is no longer committed (decision 12): it is
   removed at start, never used, and the person signs in again. This holds for a first sign-in, for a sign-in in the
   prompt, and for the sign-in that completes a change. A renewal replaces the item's value in place under a sign-in
   already committed, so an end between the two writes leaves a working session and earlier renewal times, and the
   app only asks to renew again sooner (decision 3).
   - **Rejected: complete a step from an orphan credential at the next start.** The person never saw the sign-in
     complete, the account may not be known yet, and for a change prd-007 FR-048 completes it only when the person
     has signed in. The cost of the chosen rule is a new code, or the token pasted again, after an end at that one
     moment; the email stays filed under the server (decision 16).
   - **Rejected: every item in one store.** If the credential sat in the app store with the rest, it would travel
     with a copy of the app's data and fail prd-012 SC-025. If every item sat in the protected store, the dated
     copies would be read through a store meant for small secrets, one key at a time. That puts the start of the app
     behind the secret store and works against prd-007 NFR-004.
2. **After a code, the phone keeps the session the server returned, and makes no other credential from it**
   (prd-012 FR-011). **Waits on Q1: answered, default chosen (see [Open Questions](#open-questions)).** Observed: the check of a code answers with the session
   in the reply body, as `token`, beside the account, and also sets it as a browser cookie, `multica_auth` with
   `Max-Age` equal to the session's lifetime, HttpOnly and SameSite=Strict, beside two CSRF cookies, by direct request; the phone keeps the one from the body. The session goes into the protected store item of
   decision 1, under the server key it came from, and its renewal times go into the app store (decision 3). Signing
   out removes both from the phone. The server cannot withdraw
   it (decision 11); that rests on the cited documents, not on the observation, which looked for no way to withdraw a
   session.
   - **Rejected: making a personal access token from the session after sign-in.** prd-012 Non-Goals, "Making a
     personal access token from the session", rules it out by owner decision. Observed at `v0.15.0`: a session sent
     as a bearer credential is answered 201 by `POST /api/tokens`, so the server would allow it. It would buy a
     withdrawal at sign-out, at the cost of a token per phone that the person did not ask for, each shown in the
     person's own token list in other clients.
3. **A session is renewed at start and on each return to the foreground, and only once the interval the server last
   stated has passed** (prd-012 FR-041, FR-043 to FR-045; prd-007 NFR-004). The app store holds, for the session,
   the time by the phone's clock of the server's last renewal answer and the interval it stated before asking again.
   The renewal is asked for when no interval is stored, when the interval has passed, or when the stored time is
   later than the phone's clock now shows. Nothing asks for it on a timer while the app stays open. A renewed session
   replaces the stored value in the protected store item, its new times replace the old in the app store, and the
   sign-in identifier stays the same, so a request sent under the previous value is still the current sign-in's
   (decision 14). A renewal that the server cannot be reached for, takes too long, refuses for too many requests, has
   a problem with or cannot check for now, or whose reply cannot be read, changes nothing in storage and is tried again
   at the next start or return. A renewal refused for a disabled account or one not allowed on the server also changes
   nothing in storage. A renewal refused as a refused credential, a deleted account included, is handled by decision
   12. The session's stated expiry is never used to end the session or to remove anything (decision 12). All of these
   server answers wait on the renewal check (prd-012 Assumptions).

   **No route was found that renews a session sent as a bearer credential.** **Waits on Q10: answered, default chosen (see [Open Questions](#open-questions)).** Observed: no renewal route
   was found. Recorded from the web app's requests, pending the owner's ruling on recording: it sends none. No permitted source names one. Renewal was observed only on `GET /api/me`, and only at
   `AUTH_TOKEN_TTL=120s`; whether other signed-in requests renew is not observed. Under that scope: at `v0.15.0`, and from `v0.5.0` pending the owner's ruling on the compose override,
   the reply to `GET /api/me` past half the session's lifetime sets a new session, with the same `sid` and a later
   expiry, as a `Set-Cookie`, and only when the session was sent as the `multica_auth` cookie. Sent as a bearer
   credential, past half its lifetime, the session is answered with nothing re-issued, at `v0.15.0`, and at `v0.5.0` pending the owner's ruling on the compose override. `v0.4.44` renews neither at that setting, pending the owner's ruling on the compose override. So the rule above has no request it is
   known to rely on, and how a native client keeps its session past half its lifetime was put to the owner as Q10,
   who chose the default below.

   Under Q10's default:
   - **When.** Observed: every `Set-Cookie` that carries a session, from the check of a code or a renewal, states
     `Max-Age` and `Expires` equal to the session's whole lifetime. Whether the phone may read half of that as the
     interval before asking again is not observed. So the rule above takes prd-012 FR-043's branch
     for no interval stated: the renewal is asked for at every start and every return to the foreground. Since no interval is stored,
     FR-043's clock clause, a stored time later than the phone's clock now shows, has no case in this release; it
     applies once an interval is stored, and its check is pending until then. Nothing reads or decodes the
     session's contents.
   - **What.** The renewal is exactly one request, the account request `GET /api/me`, sent with the session as the
     `multica_auth` cookie instead of as a bearer credential. No other request is ever sent with the session as a
     cookie; every other request carries it as a bearer credential, as adr-004 decision 5 states. Observed: the cookie request
     that was renewed carried only `multica_auth`, from a client that is not a browser, with no CSRF cookie or header.
   - **Which session is kept.** A session in the reply's `Set-Cookie` replaces the stored one, as this decision states,
     when that reply answers the renewal request sent under the current sign-in and is written under decision 14's
     rule: the server and the sign-in it was sent under are still current when the reply arrives, so decision 14
     discards a late reply from a sign-in that has ended. Observed at `v0.15.0`, and at `v0.5.0` pending the owner's ruling on the compose override: the re-issued session
     continued the session the request carried. The rule rests on decision 14 alone, and the phone compares nothing
     inside the session.
   - **How each reply is read.** A 200 with no `Set-Cookie` changes nothing. A 401, a 403, or any other refusal or
     failure on this request is a renewal that fails: it changes nothing in storage, is tried again at the next start
     or return, as stated above, and never ends the session by itself. It shows no message, with one exception: a
     deleted account, a disabled one, or one not allowed on the server is told on the screen the person is on, as
     prd-012 FR-045 states, from whichever request first gets that reply, the cookie renewal or the first bearer load
     right after it. Storage follows decision 12's table only when a request that carries the session as a bearer
     gets that reply. A cookie reply changes nothing in storage, whatever it tells. A refused credential is
     decided only by a request that carries the session as a bearer credential, under decision 12. The first load
     after a start or return is such a request (prd-012 FR-040), so a session the server has really ended is still
     found at once. This departs from prd-012 FR-040, which makes the first request, renewal or load, the check:
     under Q10's answer the cookie renewal is never the check, only the first bearer load is. A start where the
     server answers the cookie `GET /api/me` with 401 and would accept the bearer load has two readings. Read by
     prd-012 FR-040 and FR-045 as written, that 401 is the check, prd-012 FR-050 handles it, and the person is signed
     out. Read as this decision states, the 401 is a renewal that fails, the first bearer load is the check, and no
     one is signed out. This decision adopts the second reading, and proposes the prd-012 revision named under
     Consequences for LNSD to accept; until it is accepted, the departure stays recorded here. This ADR is accepted only together with that revision, because the
     owner's answer to Q10 reads every refusal of the cookie renewal as a renewal that fails, never as an ended
     session, and the first reading would undo that answer. A server that does not read the cookie from a client that is not a browser, and answers it with a
     401 for a missing credential, therefore never signs out a person whose session it still accepts as a bearer
     credential.
   - **Rejected: renewing on a timer while the app is open.** It sends requests the person does not need and gains
     nothing, because the server renews only in the second half of a session's lifetime (prd-012 FR-043).
   - **Rejected: a separate check of the credential at start.** It makes the first screen wait on the server, or
     shows a prompt before the dated copy. prd-012 FR-040 makes the first real request the check, and prd-007
     NFR-004 shows the dated copy first.
4. **A pasted token is checked before it is stored, and is stored only when the server accepts it** (prd-012
   FR-030 to FR-034). The value is trimmed of surrounding spaces and line breaks. A value that does not begin with
   `mul_` is refused on the phone and never sent, so a password pasted by mistake never leaves the phone. A value
   that begins with `mul_` is sent to the server it is meant for in the signed-in account request, which prd-012 FR-032's
   basis records as the public page's example of a request with a bearer credential. Observed at `v0.15.0`: its path
   is `GET /api/me`, and it answers a valid personal access token sent as a bearer credential with 200 and the account, and a
withdrawn one with 401. Only a successful
   answer writes the token and its kind to the protected store item of decision 1, under the server key, and writes
   the account identifier from that answer to the app store as the sign-in's account slot (prd-009 FR-053), so nothing is held under prd-009 FR-052 and no further prd-009 FR-053
   request is sent for it (prd-012 FR-057). A refusal writes nothing. The screen tells it in one of three ways: not a token, not accepted by this
   server, or a token that cannot be used with the app. The answers to each kind of token wait on the token check
   (prd-012 Assumptions). Not observed: whether a reply tells a token that cannot be used with the app apart from one
   the server rejects. Every refused value seen got the same 401 `invalid token`, and no token bound to one workspace
   and no token for the agent tools was tried.
   - **Rejected: store the token first and let the first load check it.** A mistyped or withdrawn token would then
     be kept, and would open the sign-in prompt over the next screen instead of a message on the sign-in screen
     (prd-012 FR-050).
5. **A pasted token is not renewed or extended by the app in this release** (prd-012 Non-Goals, "Extending a
   pasted token before it expires"). An expired token is
   a refused credential like any other (decision 12).
   - **Rejected: asking the server to extend a token near its expiry.** The sources disagree on whether the server
     extends a token on request, once, or by itself, and none shows how the app would read a token's expiry (prd-012
     Non-Goals). Revisited once the token check records it.

### The server

6. **One active server record names the server every request goes to, and every other stored item is filed under a
   server key** (prd-003 FR-001, FR-002; prd-005 FR-038, FR-041, FR-066). The app store holds one server record:
   its kind, Multica Cloud or self-hosted, the address as the address decision record stores it, and its server
   key. A separate pointer, the active server, names the record in use. Credentials, account data, workspace data
   and diagnostics are all filed under the server key they came from. The first connection of prd-005 FR-066 and
   the app's settings are not filed under any server, so forgetting a server leaves them in place (prd-005 FR-068).
   The server is written only when prd-005 FR-038 remembers it, and a failed or cancelled check writes nothing
   (prd-005 FR-041). Several saved servers, which come after the first release, need no new layout: more records
   under their own keys, with the active pointer choosing among them.
   - **Rejected: a single address field, with every item stored beside it unkeyed.** A change of address would leave
     the old server's credential and data next to the new address, and the next request would send them to the new
     server. It also leaves no room for a second server later without moving every stored item.
7. **A credential is sent only to the server it was issued by** (prd-012 FR-047, FR-071; prd-003 FR-002). The
   credential service gives a request the credential filed under the server key of that request's server, and
   gives nothing when that server has no credential. No code path reads a credential without a server key. A request
   to a server that is being signed in to, during a change, carries only what the person entered on that server's
   sign-in screen.
   - **Rejected: one credential slot, with its server implied by the active pointer.** During a change, the pointer
     and the slot would disagree for a moment. The first request to the new server could then carry the old server's
     credential, which prd-012 SC-012 checks for.
8. **A server change is staged beside the active server and takes effect in one write** (prd-007 FR-048; prd-012
   FR-070 to FR-072; prd-003 FR-071). The new server is written as a pending record under its own key, and its
   sign-in writes its credential under that key. The active server record, its credential, its workspace and its
   dated copies are not touched while the change is pending. The change completes in the single app-store write that
   commits the new server's sign-in (decision 1): it moves the active pointer from the old server key to the new one
   and marks the old key retired, and it is made only once sign-in on the new server has succeeded. A credential
   written for the new server before that write is an orphan if the phone ends the app first. It is removed at start,
   the change stays pending, and the person signs in to the new server again. Only
   after that write is the old server key retired (decision 9). A cancel, a failed sign-in or a check that fails
   removes the pending record and everything filed under its key, and changes nothing else.

   **A pending change survives the phone ending the app.** It is removed only by a cancel or a failure, never by a
   start. The email typed on the new server's sign-in, and the time a code was sent to it, are filed under the pending
   key (decision 16), so a person who asked for a code, left for the mail app and was ended by the phone comes back
   with the email and the code still usable, as prd-007 FR-053 and prd-012 SC-017 require with no exception for a
   change. The previous server stays active, readable and refreshable the whole time (prd-007 FR-048). **Waits on Q7: answered, default chosen (see [Open Questions](#open-questions)).**
   Which screen the app opens on after such an end is the server replacement requirements' to state. The default
   is the new server's sign-in, with the cancel of prd-012 FR-070 that returns to the previous server, and the owner
   chose it.
   - **Rejected: write the new server first, then sign in.** A sign-in that failed or was cancelled would leave the
     previous server's address overwritten and its credential bound to a server no longer named. That is the outcome
     prd-007 FR-048 forbids.
   - **Rejected: discard a pending change at start.** It removes the sign-in email and the record of the code sent,
     which prd-007 FR-053 keeps across an end, and treats an end by the phone as a cancel the person never made.
9. **A completed change, and a forgotten server, remove everything filed under that server's key** (prd-003
   FR-071; prd-005 FR-068; prd-009 FR-055; prd-012 FR-072). That covers the credential, the account slot and
   email, the renewal times, the chosen workspace, the dated workspace list, every dated agents copy, the items held
   under prd-009 FR-052, the typed text filed under that server, and the last failure kept for diagnostics (adr-004
   decision 14). It keeps the first connection and the app's settings.

   **A retired key is removed in a fixed order, and the order survives an end.** The write that completes a change
   (decision 8) also marks the old key retired, and, when its credential is a pasted token, as the owner's yes to Q4 asks,
   marks it "withdrawal owed". A forgotten server is marked the same way before anything is removed. Removal then
   runs in this order: first, where a withdrawal is owed, the token is withdrawn on its server within the request time
   limit of prd-003 FR-007, by the procedure of decision 11; then everything under the key is removed, the protected store
   item last; then the marks go. A withdrawal that is not confirmed is told as prd-007 FR-044 states, and removal
   goes on. At start, a retired key is finished in the same order, so a token whose withdrawal was cut short by the
   phone ending the app is withdrawn, or reported under FR-044, before it is removed, never removed silently. Anything
   filed under a server key that is neither active, nor pending, nor retired is removed at start. **Waits on Q4: answered, default chosen (see [Open Questions](#open-questions)).**
   Q4 asked whether a completed change, or forgetting a server that holds a pasted token, owes the withdrawal at all. The
   default is yes for both. That withdrawal is an owner decision that goes beyond prd-005 FR-068, which only clears a
   forgotten server's details, and beyond prd-012 FR-072, which withdraws at a completed change only where the server
   replacement requirements require it; its basis is the owner's answer to Q4.

   **A retired key blocks a new record under the same key until it is gone.** A person may change back to a server
   whose key is still retired, its withdrawal still owed. The pending record of decision 8 for that server is
   written only once the retired key's removal has finished, which takes at most the request time limit of prd-003 FR-007;
   until then the change shows that it is running. The new sign-in on that server then starts from an empty key, so
   the owed withdrawal and the removal only ever meet the old token, and the new credential is never removed or
   withdrawn by them.

   **The owed withdrawal is the one request allowed to a retired server** (prd-012 FR-072; prd-007 FR-043, FR-044;
   prd-003 FR-071; adr-004 decision 6). prd-003 FR-071 stops the requests to the previous server, and adr-004
   decision 6 closes its scope and aborts any request issued after the close. The withdrawal is not issued in that
   scope. It runs in a short-lived scope of its own for the retired key, outside the active server's scope, carrying
   only the retired key's token and only to the retired server. The scope closes when the withdrawal ends, within
   the one budget decision 11 gives the procedure. Its requests never signal the sign-in service, and a refusal is
   read only as the withdrawal's confirmation, as decision 11 states. Nothing from it reaches a screen except the warning of prd-007 FR-044, and no other
   request may use it. adr-004 decision 6 states no such exception, so it joins the adr-004 revision named under
   Consequences.

   **The way back from sign-in is the one forgetting that keeps something** (prd-005 FR-047; adr-013 decision 5). Before
   the key is removed, the address is copied to the first-screen typed text of decision 16, which is filed under no
   server, and the passed check outcome and Continue are held in memory only. After an end by the phone, the address
   comes back unchecked, as adr-013 decision 5 states for a passed result, and check again checks it with one tap.
   - **Rejected: remove the retired key at once and withdraw in the background.** An end by the phone between the two
     would leave a token valid on the old server with no warning, the outcome decision 11 rejects at sign-out.
   - **Rejected: keep the previous server's data for a quick switch back.** It would leave a credential that nothing
     uses and that no screen shows, with no way for the person to see or remove it until a second server exists.
     Several saved servers are a later feature, and decision 6 leaves room for them.

### The workspace and the dated copies

10. **The chosen workspace and the dated workspace list are kept per server and account, by workspace identifier**
    (prd-009 FR-014, FR-018, FR-021, FR-022; prd-007 FR-032). The chosen workspace is written to the app store the
    moment it is chosen, online or offline, and is never sent to the server. The dated workspace list is kept with
    the time of its last successful load and replaced whole by the next successful load. Both are kept until sign-out
    (decision 11), a completed change or forgotten server (decision 9), or a different account (decision 13). A
    workspace missing from a successful load is removed with its dated copies (prd-009 FR-043, decision 15).
    - **Rejected: keying them by workspace name or slug.** A renamed workspace would lose its copy, and two
      workspaces with the same name would share one (prd-009 FR-018, FR-019).
11. **Sign-out removes the account's data and keeps the server** (prd-007 FR-040, FR-041, FR-043, FR-044; prd-009
    FR-055; prd-012 FR-060 to FR-062). Once the person confirms, the phone removes everything filed under the
    server's account slots, provisional slots included: the chosen workspace, the dated workspace list, every dated
    agents copy, the items held under prd-009 FR-052, and the text kept across the sign-in prompt (decision 16). It
    also removes the credential, the sign-in identifier, the renewal times, the account slots themselves, the
    signed-out mark of decision 12, the email kept on the sign-in screen, the record that a code was sent to it, and
    the email of prd-012 FR-051, so the next start shows the sign-in screen empty, not a signed-out state with nothing
    behind it. It keeps the server record, the first connection and the app's settings. A session from a code is
    removed without any request to the server, and without a warning (prd-012 FR-060). The server cannot withdraw it,
    and the session stays valid there until it expires, which prd-012 states as a known limit.

    **Sign-out is marked owed first, and runs in a fixed order that a start finishes.** The write that starts the
    sign-out records a "sign-out owed" mark, and, when the credential is a pasted token, "withdrawal owed" with it.
    The removal then runs in this order: first the account data and the sign-in screen's email and code record, so
    nothing of the account can be shown again; then, where a withdrawal is owed, the token is withdrawn, by the
    procedure below, within the request time limit of prd-003 FR-007, and a withdrawal that is not confirmed is told as prd-007
    FR-044 states; then the credential, the protected store item last of the credential's parts, the sign-in
    identifier, the renewal times, the account slots and the signed-out mark; and last the "sign-out owed" mark. A
    start that finds the mark finishes the sign-out from where it stopped before it shows anything but the empty
    sign-in screen: the local removals at once, and an owed withdrawal behind that screen, with the token kept until
    the withdrawal ends.

    **While "sign-out owed" stands, no sign-in on that server can commit.** The sign-in screen shows and takes input,
    but a submit on it waits until the owed sign-out has finished, which takes at most the request time limit of
    prd-003 FR-007, and shows at once that it is running (prd-003 FR-059). Only then is a new credential written to that
    server key's protected store item and committed (decision 1). The owed withdrawal and step 3 therefore only ever
    meet the old token and the old sign-in, and a new sign-in is never removed or withdrawn by an earlier sign-out.
    **The withdrawal finds the token by its prefix, and is confirmed by a refusal** (prd-007 FR-043, FR-044; prd-012
    FR-061). Observed at `v0.15.0`: the withdrawal route is `DELETE /api/tokens/{id}`, and it takes the token's
    identifier, not its value. By direct request, `GET /api/tokens` lists each of the account's tokens with `id`, `name`,
    `token_prefix`, `scopes`, `workspace_id`, `expires_at`, `last_used_at` and `created_at`, and never the full token.
    The `token_prefix` is 12 characters long (for example, `mul_` and 8 more); that length is recorded from the web
    app's requests, pending the owner's ruling on recording. Observed: a token can list and
    withdraw itself, sent as a bearer credential. The phone therefore withdraws a pasted token in three requests, each carrying that
    token as a bearer credential: it lists the tokens and takes the one whose `token_prefix` equals the first 12
    characters of the stored value, which is not observed yet: the observation saw a 12-character prefix, but not that it
    is the token's first 12 characters; it sends the `DELETE` for that identifier; and it asks for the account with the
    token, `GET /api/me`. The withdrawal is confirmed only when a request carrying the token is refused as an invalid
    credential, at any of the three steps, which prd-007 FR-044 counts as confirmed.
    - **Matches are counted over the complete list.** Whether the list route pages its reply is not observed. The phone
      reads every part of the list, as adr-004 decision 17 pages a long list, before it counts matches. If the whole
      list cannot be read within the budget below, it sends no `DELETE`, and the withdrawal is not confirmed. A token
      that shares the prefix on a part not yet read can therefore never be withdrawn in its place.
    - That a 12-character prefix is unique among an account's tokens is not shown. When no token or more than one token
      matches, the phone sends no `DELETE`, and the withdrawal is not confirmed.
    - **The whole procedure has one budget**, the request time limit of prd-003 FR-007, shared by all its requests: each
      request is given what is left of it, and the procedure stops, not confirmed, when it runs out. The waits of this
      decision and of decision 9, which hold a sign-in or a pending record for at most the request time limit, are
      therefore unchanged.
    - **Its requests never signal the sign-in service.** A refusal of any request of the withdrawal is read only as the
      withdrawal's confirmation, or, when it is not a refusal of the credential, as a withdrawal not confirmed. It is
      never the refused credential of adr-004 decision 13 or of decision 12: it opens no prompt, writes no signed-out
      mark and removes nothing beyond what this procedure removes. This holds for the withdrawal at sign-out, in the
      active server's scope, and for the one of decision 9, in the retired key's own scope.
    - Observed, with a session as the bearer credential, not a personal access token: the `DELETE` answers 204 for an
      identifier already withdrawn or unknown too, so its 204 alone confirms
      nothing. Only the refusal of the token afterwards does.
    - Not observed: a refusal of the token at the list or `DELETE` step; only the refusal on `GET /api/me` after the
      `DELETE` was seen.
    - **Rejected: trust the `DELETE`'s 204.** A wrong or unknown identifier gets the same reply, and the person would be
      told nothing while the token stays valid.
    - **Rejected: remove the token first, then withdraw in the background.** If the phone ends the app before the
      withdrawal answers, the token is gone from the phone, stays valid on the server, and the warning of prd-007
      FR-044 is never shown. Keeping the token until the withdrawal ends, under the owed mark, lets the next start
      finish it.
    - **Rejected: remove the items with no mark.** An end part-way leaves account data with neither a committed
      sign-in nor a signed-out mark, a state no rule covers, and the sign-out the person confirmed is never finished
      (prd-007 FR-040, prd-012 FR-062).

### Scoping

12. **A session ends only when the server refuses the credential, and what a refused credential leaves is readable**
    (prd-012 FR-041, FR-042, FR-050, FR-056; prd-007 FR-021, FR-024; adr-004 decision 13). **Waits on Q2: answered, default chosen (see [Open Questions](#open-questions)).** The
    phone's clock and the session's stated expiry never remove anything. When the server refuses the current
    credential, the credential is removed from the protected store, so that it is never sent again, the refused
    sign-in's identifier is removed with it, and a signed-out mark is written beside the account's data, which stays
    in place. A refused sign-in therefore no longer counts as committed (decision 1). What remains is the account slot,
    for the comparison of decision 13, and the mark. A provisional slot keeps the name it was given after the sign-in
    it was named after has gone, so decision 13 can still find and remove it. On a later start, the mark opens the
    dated copy with the signed-out state and "sign in again", and no request is sent that would be refused again.
    Offline, nothing is refused and nothing is removed, so the dated copy stays readable for as long as the phone is
    away. A refusal stamped with a credential that is no longer current changes nothing (adr-004 decision 13). This
    record reads that stamp as the sign-in, so a request sent under a session value that a renewal has since
    replaced still belongs to the current sign-in, and its refusal counts. That reading changes how adr-004
    decision 13 behaves after a renewal, so it is one of the items of the adr-004 revision named under Consequences.

    **Each account reply has one storage outcome** (prd-012 FR-045, SC-026; prd-003 FR-016, FR-017, FR-019; prd-009
    FR-052):

    | The server's reply | The credential | The account's data |
    |---|---|---|
    | Refused credential | Removed; the signed-out mark is written | Kept and readable |
    | Deleted account, which arrives as a refused credential and is told on the screen with no prompt | Removed; the signed-out mark is written | Kept and readable until the next sign-in or sign-out (**Waits on Q8: answered, default chosen (see [Open Questions](#open-questions))**) |
    | Disabled account, or one not allowed on the server | Kept | Kept; nothing in storage changes |

    A deleted account can never sign in again under the same identifier (prd-009 FR-051), so its data is removed
    under decision 13 at the next sign-in, whoever signs in. **Q8** asked whether it is instead removed at once; the owner chose to keep it until then. A
    disabled or not-allowed account is a refusal the server's operator can lift, so the phone keeps both.
    - **Rejected: ending the session on the phone at its stated expiry.** It locks the person out of data they could
      read and signs them out of a session the server may still accept (prd-012 SC-005).
    - **Rejected: keeping the refused credential and retrying it at the next start.** Each start would send a
      request bound to be refused, and would raise a prompt the person had already dismissed.
13. **A different account after a refused credential: the previous account's data is held until sign-in completes,
    then removed if the account differs** (prd-009 FR-051 to FR-055; prd-012 FR-053, FR-055, FR-057). **Waits on Q3: answered, default chosen (see [Open Questions](#open-questions)).**
    Each account's data is filed under its account slot. While the prompt is open, nothing is removed. Accounts
    are compared by identifier only, never by email.

    - **The identifier is known on both sides.** When a sign-in completes and its account identifier is learned, it
      is compared with the previous slot's identifier. If they match, the data is shown again. If they differ,
      everything filed under the previous slot is removed before anything of the new account is written.
    - **The new identifier is not yet known** (prd-009 FR-052, FR-053). The new sign-in's data is filed under a
      provisional slot named after the sign-in, so the dated workspace list and the dated copies it loads are kept
      (prd-009 FR-014). The previous slot's data is held: kept on the phone and shown nowhere. When the identifier is
      learned, the provisional slot is renamed to it in one write, and prd-009 FR-054 decides about the held data:
      the same identifier merges it back; another identifier removes it. prd-009 FR-054 says only that held data
      is shown again on a match; that the provisional data replaces any item with the same scope, as the newer one,
      is this record's proposal.
    - **The previous identifier was never learned** (prd-009 FR-054, second sentence). When a sign-in completes, the
      previous provisional slot is removed at once, with any data still held from an earlier sign-in, since its
      identifier can never be learned to confirm it.

    **Every removal or merge of a slot is marked owed in the write that decides it, and a start finishes it**
    (prd-009 FR-051, FR-054, FR-055). The write that compares the identifiers in the first case, the write that
    renames the provisional slot in the second, and the commit write of the sign-in in the third each record a
    "removal owed" mark for the slot to be removed, or a "merge owed" mark for the held slot whose items move into the
    learned slot. The items are then removed or moved one scope at a time, and the mark is dropped last. A start that
    finds such a mark finishes the removal or the merge before it shows anything, so the previous account's data is
    never left on the phone unseen, and never shown to the new account.
    - **Rejected: removing the previous account's data when the credential is refused.** A person who signs in again
      as the same account, the common case, would lose the dated copy they were reading (prd-012 FR-054).
14. **Every stored item belongs to one scope, is read only within it, and is written only if that scope is still
    current when the reply arrives** (prd-003 FR-071; prd-007 FR-031; prd-009 FR-018; adr-004 decisions 6 and 13).
    Every dated copy is filed under its server key, account slot and workspace identifier, and every item without a
    workspace under the first two. Two servers whose workspaces share names and identifiers therefore share no
    credential, content, refresh time or diagnostics. Each request records the scope it was sent in: the server key,
    the sign-in identifier and, for a workspace request, the workspace identifier. Its reply is written to storage only
    if the active server, the current sign-in and, for a workspace request, the chosen workspace still match. Otherwise
    it is discarded and changes nothing, on screen or on disk. A renewal keeps the sign-in (decision 3), so a load
    sent before a renewal answered is still written. A refusal, a sign-out, a completed change and a sign-in that
    replaces the account all end the sign-in, so a reply sent before any of them is not. A reply written while the
    account slot is provisional goes under that slot, and moves with it under decision 13.
    - **Rejected: write every reply, and filter on read.** A late reply for a workspace or server the person has left
      would land on disk under the old scope, and would come back as current data when the person switched back to
      it.
15. **One dated agents copy is kept for each workspace of the account, with no age limit** (prd-007 FR-021, FR-032;
    prd-012 FR-042; prd-009 FR-043). **Waits on Q5: answered, default chosen (see [Open Questions](#open-questions)).** A successful load of a workspace's agents replaces that
    workspace's copy and its time. The copy is kept until the workspace leaves a successful workspace list load,
    until sign-out, a completed change, a forgotten server or a different account. A person who switches workspace
    offline from the dated list (prd-007 FR-032) sees each workspace's own copy with its own time.
    - **Rejected: only the last workspace's copy.** A person switching offline would find every other workspace empty,
      though the app had loaded it before, which prd-007 FR-021 asks it to show. The cost of the chosen option is one
      copy per workspace, removed under the rules above.
    - **Rejected: removing a copy after a fixed age.** prd-012 FR-042 keeps the dated copy readable whatever time has
      passed. The time shown beside it (prd-007 FR-020) is how the person judges its age.

### Typed text and upgrades

16. **Text typed and not submitted is kept in the app store, scoped like the data around it** (prd-007 FR-052,
    FR-053; prd-005 FR-045, FR-057; adr-004 decision 13). The address typed on the first screen is kept outside any
    server key, because no server is remembered yet. The email typed on the sign-in screen, and the time a code was
    sent to it, are filed under the server being signed in to, the pending key during a change (decision 8). Text that
    adr-004 decision 13 keeps across a sign-in prompt is filed under the server, the account slot and the screen. A
    sign-in code is never kept.

    **Typed text is kept until its action succeeds and the screen moves on, not until it is submitted** (prd-007
    FR-052; prd-012 FR-017, SC-017; prd-003 FR-059; prd-005 FR-045). Each item is written as it changes, and stays
    through a submit, a running check, a failure and an end by the phone:

    | Text | Removed when |
    |---|---|
    | The address on the first screen | The server is remembered (prd-005 FR-038), when the address moves into the server record; or the person clears it |
    | The email on the sign-in screen, and the time a code was sent to it | The sign-in completes (prd-012 FR-011, FR-032); asking for a code does not remove either, so the email and the offer to enter the code already sent outlive the request |
    | Text kept across the sign-in prompt | It is restored after a sign-in as the same account (prd-012 FR-054) |

    Every item is also removed with the scope it belongs to (decisions 9, 11 and 13), and sign-out removes the email
    and the time a code was sent (prd-012 FR-062).
    - **Rejected: keeping typed text in memory only.** The phone ends the app while the person reads their mail, and
      an upgrade ends it too. Both lose the text that prd-007 FR-052 and FR-053 keep.
17. **Every stored format is versioned, and a newer app reads every format an older one wrote** (prd-007 FR-050 to
    FR-053). Each record in the app store carries a format version. A version that changes a format moves the old
    record forward on first read, in a single write, and keeps reading the old format until it has done so. A record
    that cannot be read is treated as absent for that one item: an unreadable dated copy shows as not loaded, and an
    missing credential opens the signed-out state of decision 12, with the dated copy readable, "sign in again" as
    its next step, and the account comparison of decision 13 when the person signs in. A credential whose read fails
    changes nothing and is read again later (decision 1, Q9). Neither removes anything else, and neither signs the
    person out of data they can still read. A format change that an older version could not read, if an update over the air is rolled
    back, is the release decision record's to allow or forbid. This record decides no part of signing or delivery.
    - **Rejected: clearing storage when the format changes.** Every upgrade that touched a format would sign the
      person out and empty the dated copies, which prd-007 FR-050 and FR-051 forbid.

### The server routes sign-in relies on

18. **Each route below carries the Multica release it first appeared in, in the form adr-006 decision 9 sets**
    (adr-006 decisions 9 and 13; prd-012 Assumptions). This table is a route table of an ADR, so it follows adr-006
    decision 9: a route present at the lower bound reads "at or before Multica v0.15.0". adr-004 decision 29 governs
    the client's own release record and its marks only; this table takes from it just the "unconfirmed" mark, for a
    row whose release adr-006 decision 9's search has not confirmed. That search was not run for these routes, so
    every route row is marked unconfirmed until it is. In a cell, "unconfirmed" applies to the release and clears when
    that search is run, except in the renewal row, which has no route for the search to find: there it reads
    "unconfirmed until a recorded exchange at `v0.5.0` and `v0.4.44` confirms it (adr-006 decision 13)" and clears
    when that exchange is recorded; "pending the owner's ruling on recording" applies to the fact it introduces and clears when
    the owner rules on recording (Sources); "pending the owner's ruling on the compose override" applies to a fact observed at `v0.4.44` or
    `v0.5.0` and clears when the owner rules on that override (Sources). The renewal row carries all three, the
    `GET /api/tokens` row the release and recording marks, and the others the release mark only. Its
    evidence is the black-box observation of 2026-12-20 (Sources), at the lower bound of the range file of adr-006
    decision 16, `v0.15.0` (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), and for renewal at `v0.4.44` and `v0.5.0`. That observation shows each route exists at the lower bound; it is not a
    published contract, and the recorded exchanges of adr-006 decision 13 are still owed for each, before code relies
    on the outcomes they record.

    | Route | Used by | Release |
    |---|---|---|
    | `GET /api/me`, the signed-in account request | Decision 4, the check of a pasted token; decision 11, the confirmation of a withdrawal; prd-009 FR-053, the account identifier | At or before Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), unconfirmed until the adr-006 decision 9 search confirms it; evidence: the black-box observation of 2026-12-20. Answers 200 with the account for a valid token; 401 `invalid token` for an unknown, revoked or non-`mul_` value and for an expired session; 401 `missing authorization` with no credential or no `Bearer ` scheme. Every 401 is sent as `text/plain; charset=utf-8` with a JSON body, so a client that maps errors by content type must not rely on the type |
    | `POST /auth/send-code`, send a code to an email | prd-012 FR-010 | At or before Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), unconfirmed until the adr-006 decision 9 search confirms it; evidence: the black-box observation of 2026-12-20. Answers 200, also for a malformed address (`not-an-email`), with the same success body; a second request within 60 seconds answers 429 with no `Retry-After` header |
    | `POST /auth/verify-code`, check a code, which returns the session | Decision 2; prd-012 FR-011 | At or before Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), unconfirmed until the adr-006 decision 9 search confirms it; evidence: the black-box observation of 2026-12-20. Answers 200 with the session as `token` and the account; a wrong code answers 400 |
    | Renew the session | Decision 3 | No renewal route was found. Recorded from the web app's requests, pending the owner's ruling on recording: it sends none. No permitted source names one. Observed only on `GET /api/me` at `AUTH_TOKEN_TTL=120s`: for a client that sends the session as the `multica_auth` cookie, the reply past half the session's lifetime carries a renewed session as a `Set-Cookie`, and nothing is re-issued for a bearer session. Seen at the lower bound, Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), which ran without the override; and from Multica v0.5.0 (`2df765a3c8f39789c9fb76316378bcffc20d22d9`), unconfirmed until a recorded exchange at `v0.5.0` and `v0.4.44` confirms it (adr-006 decision 13), and absent at v0.4.44 (`c7f259c70a60bff30011c403fada79ab382f608a`), both pending the owner's ruling on the compose override; evidence: the black-box observation of 2026-12-20; other requests not observed. Q10 holds what the phone does. This row records behaviour, not a route; it was seen at the lower bound and, for its first release, below it. It is not a route entry under adr-006 decision 9 |
    | `GET /api/tokens`, list the account's personal access tokens | Decisions 9 and 11, to find the identifier | At or before Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), unconfirmed until the adr-006 decision 9 search confirms it; evidence: the black-box observation of 2026-12-20. By direct request: answers 200 to the personal access token itself sent as a bearer credential, and lists each token's `id`, `name`, `token_prefix`, `scopes`, `workspace_id`, `expires_at`, `last_used_at` and `created_at`, never the full token. Recorded from the web app's requests, pending the owner's ruling on recording: `token_prefix` is 12 characters long |
    | `DELETE /api/tokens/{id}`, withdraw a personal access token | Decisions 9 and 11 | At or before Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), unconfirmed until the adr-006 decision 9 search confirms it; evidence: the black-box observation of 2026-12-20. Answers 204, also for an identifier already withdrawn or unknown (observed with a session as the bearer credential, not a personal access token); the withdrawn token is then refused on `GET /api/me` |

    Each row lists only the outcomes the observation saw. The full list of outcomes each route relies on, failures
    included, is still owed, with the recorded exchanges adr-006 decision 13 asks for. Failures the client's shared mapping tells (adr-004 decision 11) are recorded once for
    the client, not here.

## Consequences

- **Every screen stores through one layout.** A screen brief can say "kept as adr-014 states" and need no decision
  of its own about where or for how long its data lives.
- **The credential costs one extra read at start.** The protected store is read once for the active server's
  credential, alongside the app store. The dated copy does not wait on it, because the copy needs no credential to
  be shown.
- **A server change can hold two credentials.** From sign-in on the new server until the retired key is removed
  (decisions 8 and 9), both servers' credentials are on the phone, each under its own key. A withdrawal owed on the
  old server, with the phone offline, keeps the old token there until the next start that reaches the server or
  reports the warning. This is what lets a failed change leave the previous server intact, and a completed one never
  drop a token silently.
- **A pending change outlives an end by the phone.** The app can start with a change half done (decision 8). The
  previous server stays active, and it opens on the new server's sign-in, with the cancel, as the owner answered Q7; the server
  replacement requirements own the screens of a change.
- **Data can be filed before the account is known.** A provisional account slot (decision 13) costs one rename when
  the identifier is learned, and keeps the dated list and copies that prd-009 FR-014 asks for in the meantime.
- **A restored backup starts as a first install, if the proposed exclusion holds.** Leaving the app store out of the
  backup (decision 1) loses the dated copies on a new phone. They are of no use there without the credential, which
  the protected store is required never to restore.
- **A session from a code outlives sign-out on the server.** Sign-out removes the phone's copy only. Anyone who
  copied the session off the phone before then could use it until it expires, 30 days after its last renewal by
  default. prd-012 states this as a known limit.
- **A dated copy stays readable after its session has ended.** The previous account's dated copy stays on the phone
  until someone signs in or out (decision 12). It is readable only within this app.
- **One copy per workspace grows with the number of workspaces.** Each copy is removed when its workspace leaves a
  successful list load (decision 15), so storage follows the account's real list.
- **Late replies cannot corrupt storage.** Because writes are gated by scope (decision 14), a switch of workspace,
  account or server needs no cancellation logic on disk beyond adr-004 decision 6.
- **Formats become a compatibility surface.** Every change to a stored format ships with code that reads the old
  one (decision 17). prd-007 SC-004 checks that an upgrade keeps the person signed in, on the same server and
  workspace. Checks of the stored formats themselves belong to the automated releases
  requirements, which are not written yet.
- **adr-004 needs a revision of its own.** Its release record says that the client calls no sign-in route, and its
  decision 12 needs a note on `Retry-After` for the sign-in limits, which give the length of the window rather than
  the time left, and, Observed at `v0.15.0`, for the 429 that `POST /auth/send-code` answers to a second request
  within 60 seconds with no `Retry-After` header at all. Its decision 6 needs the one exception of decision 9, the owed withdrawal to a retired server in a
  scope of its own. Its decision 13 stamps a refusal with the credential it was sent under, and decision 12 of this
  record reads that stamp as the sign-in, so a late refusal of a session value that a renewal has replaced still
  counts. Read by the credential value, adr-004 would ignore that refusal. Decision 13 also needs the exception of
  decision 11: the requests of a token withdrawal never signal the sign-in service, and their refusal is read only as
  confirmation. Under the owner's answer to Q10 only, its decision 5, which has every request carry the credential as a bearer
  credential, needs the one exception of decision 3: the renewal's `GET /api/me` sent with the session as a cookie.
  All five change in a separate revision of adr-004, not here.
- **prd-012 needs a revision, proposed here for LNSD to accept, not decided.** It follows from the owner's answer to
  Q10 (decision 3). prd-012 FR-040 would read "the first request that carries the credential as a bearer credential
  is the check", and prd-012 FR-045's "a refused credential is handled by FR-050" would apply to that request, not
  to the cookie renewal, whose refusal is a renewal that fails. prd-012 FR-043 and FR-044 stay as written: the
  renewal is asked for at every start and return because no interval is stated, and a session the reply sets is
  kept without telling the person. Their checks SC-011 and SC-019 are revalidated, because under Q10 they pass
  whatever the phone's clock does. Under Q10 no interval is stored, so FR-043's clock clause has no case in this
  release; its check is pending until an interval is stored. SC-026 is revalidated with FR-045, since
  the cookie reply may not carry the account's state.
- **Capabilities are not kept across starts.** prd-007 FR-002's reading list makes prd-003 FR-081 inapplicable in this release. FR-081
  itself leaves keeping capabilities across a start to this feature, and this record proposes keeping none of it, so
  nothing learned from `GET /api/config` is stored.
- **The routes table must be confirmed before acceptance.** Each row of decision 18 carries its release, marked
  unconfirmed; the confirming method and the recorded exchanges are still owed. Code that calls a
  sign-in route waits for its row.


## Open Questions

Q1 to Q6 were put to the owner while the sign-in and workspace requirements were written. Q7 to Q10 arose while
this record was reviewed. The owner answered all ten, Q1 to Q10, on the project's tracker on 2026-12-21, each by
choosing its recommended default, so none is open. The decision a question touches states that default and is marked
**Waits on Q*n*: answered, default chosen**, pointing to the answer below.

- **Q1. Which credential the phone keeps after a code.** **Answered by the owner** on the project's tracker on
  2026-12-21: the session token, renewed, which was the default (decisions 2 and 3).
  Known limit: sign-out cannot withdraw it on the server. prd-012 FR-011 records this as an owner decision.
- **Q2. When a session ends.** **Answered by the owner** on the project's tracker on 2026-12-21, choosing the
  default: only a server refusal ends it, never the phone's clock; offline, the dated
  copy stays readable (decision 12). prd-012 FR-041 and FR-042 record this as an owner decision.
- **Q3. A different account after a refused credential.** **Answered by the owner** on the project's tracker on 2026-12-21, choosing the default: keep the
  previous data until sign-in completes, then remove it if the account differs (decision 13). prd-012 FR-053 and FR-055 record this as an owner decision.
- **Q4. Whether a completed server change, or forgetting a server, withdraws a pasted token of that server, as
  sign-out does.** **Answered by the owner** on the project's tracker on 2026-12-21, choosing the default: yes for both (decision 9). prd-012 FR-072 withdraws it on a completed change only
  where the server replacement requirements require it, and leaves that choice to them; forgetting a server that holds a pasted token removes the token from the
  phone as sign-out does.
- **Q5. One dated agents copy per workspace, or only the last workspace's.** **Answered by the owner** on the project's tracker on 2026-12-21,
  choosing the default: one per workspace (decision 15).
- **Q6. What an unknown email sees on a server that takes no new accounts.** **Answered by the owner** on the project's tracker on 2026-12-21,
  choosing the default: what the server says. It
  needs the closed sign-up check first. No decision of this record waits on it, because this record stores nothing
  for it. prd-012 FR-018 records it as an owner
  decision.
- **Q7. Which screen the app opens on after the phone ended it during a server change.** The pending change and the
  new server's sign-in email survive the end (decision 8). **Answered by the owner** on the project's tracker on 2026-12-21, choosing the default: the new
  server's sign-in, with the cancel of prd-012 FR-070 that returns to the previous server. The server replacement
  requirements own the screens of a change; the owner's answer is recorded here for them.
- **Q8. When a deleted account's data is removed.** prd-012 FR-045 tells a deleted account on the screen, with no
  prompt, and the account can never sign in again under the same identifier (prd-009 FR-051). **Answered by the owner** on the project's tracker on 2026-12-21, choosing
  the default: keep its dated copy readable until the next sign-in or sign-out, which removes it, as for any refused credential
  (decision 12). The alternative removes it at once, at the cost of the person losing data they were reading.
- **Q9. Whether a protected-store read that keeps failing may end a session.** prd-012 FR-041 ends a session only
  on the server's refusal. **Answered by the owner** on the project's tracker on 2026-12-21, choosing the default:
  never; a failed read changes nothing and is tried again at the next start or
  return, and the person can sign out by hand (decision 1). A missing item, which the protected store reports as
  absent, is not covered by this question and opens the signed-out state.
- **Q10. How a native client keeps its session once it passes half its lifetime.** No renewal route was found. The
  web app sends none (recorded from the web app's requests, pending the owner's ruling on recording), and no permitted source names one; on `GET /api/me`, the one request observed for
  renewal, the server renews a session only when it is sent as its browser cookie (decision 3, Observed at
  `AUTH_TOKEN_TTL=120s`; other requests not observed). This default depends on whether the owner counts recording the web app's
  requests as within the 2026-12-20 ruling (Sources), because the finding that the web app sends no renewal request rests on
  that recording alone. **Answered by the owner** on the project's tracker on
  2026-12-21, choosing the default: at every start and every return, send the one account request
  `GET /api/me` with the session as the `multica_auth` cookie, keep a session the reply sets under decision 14's write
  rule, and read every refusal of it as a renewal that fails, never as an ended session, as decision 3 states. This follows prd-012 FR-043's branch for no interval stated, and nothing decodes
  the session. The costs: it relies on server behaviour that rests on one observation and
  is not a published contract (adr-006 decision 8 asks the app to speak only the server's contract); it departs, for
  that one request, from adr-004 decision 5, which has every request carry the credential as a bearer credential, and
  so adds an item to the adr-004 revision; and whether requests other than a GET sent that way also need the
  browser's CSRF cookie and header is not observed, which is why the cookie path is limited to that one GET. If the
  cookie reply does not carry the account's state, prd-012 SC-026, which observes the renewal's reply, is met at the
  first bearer load right after it instead. That joins the prd-012 revision that Q10's answer proposes (Consequences). The
  alternatives: no renewal, so a person signs in again once a session's lifetime has passed since sign-in, 30 days
  by default, which prd-012 FR-043 and FR-044 would then need revised; or a personal access token made from the
  session, which prd-012 Non-Goals rule out by owner decision.

Also open, and not a decision:

- **The recorded exchanges.** The Observed facts rest on one black-box observation at `v0.15.0`. The recorded
  exchanges of adr-006 decision 13, at both bounds of the range, are still owed for each route of decision 18, and
  decisions 2, 3, 4, 9 and 11 may change once they are recorded. Not observed yet:
  - Multica Cloud;
  - an address refused when the server takes no new accounts (Q6);
  - an expired personal access token;
  - a refusal for too many requests on the check of a code;
  - whether a session stays valid until its own expiry after a newer one has been issued for the same sign-in,
    which bears on the late refusal of decision 12 and the reply gate of decision 14.
- **A correction to prd-007.** Its edge case "A pasted token bound to one workspace" says that the workspace list
  shows that one workspace. prd-012 FR-034's basis records, as a documented fact, that a token bound to one workspace
  serves the Multica tools for agents and cannot call the regular requests. prd-012 Assumptions records that the
  merged documents disagree here, with prd-009 reporting such a token answered with that one workspace, and leaves
  the answer to the token check. Decision 4 stores whatever
  the server accepts and nothing it refuses, so it holds under either reading.

## Requirement Coverage

| Requirement | Decision | Acceptance check |
|---|---|---|
| prd-012 FR-046, SC-025; prd-012 FR-011, FR-032, FR-040 (a revision proposed under Q10, Consequences), FR-041; prd-007 FR-048, FR-050, FR-051, NFR-004 | 1, 17 | prd-012 SC-025; pending: a restore from backup opens as a first install; a missing credential opens the signed-out state with the dated copy; a failed protected-store read signs no one out and is tried again; at start, the dated copy shows before the protected store has answered; an end between the credential write and the commit leaves an orphan that is removed at start, checked for a first sign-in, for the sign-in that completes a change, and for a sign-in in the prompt after a refused credential, where the next start shows the signed-out state with the previous account's dated copy and sends nothing with the new credential |
| prd-012 FR-011; prd-012 Non-Goals, "Making a personal access token from the session" | 2 | prd-012 SC-009, which tests only that no other credential is made (the Non-Goal) and that sign-out shows no warning; pending: after a code, the stored credential is the `token` from the reply body |
| prd-012 FR-040 and FR-045 (a revision proposed under Q10, Consequences), FR-041, FR-043, FR-044, FR-050; prd-003 FR-017, FR-019; prd-007 NFR-004 | 3, 12 | prd-012 SC-005; SC-011, SC-019 and SC-026, each revalidated under Q10's answer as the Consequences item on the prd-012 revision states, since SC-019 and SC-011's interval clause pass whatever the phone's clock does; prd-012 FR-043's clock clause has no case in this release, since under Q10 no interval is stored, and its check is pending until an interval is stored; at a start or return with a renewal due, the dated copy shows before the renewal answers (prd-007 NFR-004); pending, under the owner's answer to Q10: a session past half its lifetime is renewed by the cookie `GET /api/me` of decision 3, and the stored session is replaced with no message; a reply that sets a session after the sign-in it was sent under has ended is discarded and leaves storage unchanged, and a 401 or a 403 on the cookie request signs no one out and is tried again at the next start, while a 401 on the next bearer load raises decision 12 |
| prd-012 FR-030 to FR-034, FR-050, FR-057; prd-009 FR-052, FR-053 | 4 | prd-012 SC-002, SC-024; pending, after adr-004's HYP-001: a token the server refuses as not covering use from the app keeps nothing and shows the FR-034 message where it was pasted (prd-012 FR-034); pending: a token pasted with a trailing line break is accepted (prd-012 FR-030, decision 4); pending: after a pasted-token sign-in, the stored account slot is the identifier `GET /api/me` returned, nothing is held under prd-009 FR-052 (prd-012 FR-057), and no further prd-009 FR-053 request is sent for it |
| prd-012 Non-Goals, "Extending a pasted token before it expires" | 5 | Pending: an expired pasted token is handled as a refused credential (prd-012 FR-050), and the server's request log shows no request to extend a token |
| prd-003 FR-001, FR-002; prd-005 FR-038, FR-041, FR-047, FR-066, FR-068 | 6, 9 | pending: with no other server named, the active server record is Multica Cloud's and every request goes to it (prd-003 FR-001); prd-005 SC-006, its first sentence (FR-038, FR-041) and its part after a server is forgotten (FR-066, FR-068); prd-005 SC-016, its run that closes the app after a passed preview without continuing (FR-038); pending: forgetting a server removes everything under its key and keeps the first connection and the app's settings; the way back from sign-in keeps the address, which comes back unchecked after the phone ends the app (prd-005 FR-047); forgetting a server that holds a pasted token withdraws it, or warns as prd-007 FR-044 states, before it is removed, an owner decision beyond prd-005 FR-068 whose basis is the owner's answer to Q4 |
| prd-012 FR-047, FR-071; prd-003 FR-002 | 7 | prd-012 SC-012 |
| prd-007 FR-043, FR-044, FR-048, FR-053; prd-012 FR-070 to FR-072; prd-003 FR-007, FR-071; prd-009 FR-052, FR-055 | 8, 9 | prd-007 SC-020; prd-012 SC-012, SC-017; prd-009 SC-025, its server-change half (FR-052, FR-055); pending, under the owner's answer to Q7: after the phone ends the app during a change, it opens on the new server's sign-in, with the cancel of prd-012 FR-070 (the server replacement requirements own the screens of a change, and the answer is recorded here for them); pending: a retired key's owed withdrawal ends within one request time limit (prd-003 FR-007); the phone ends the app on the new server's sign-in after a code is sent, and the code still signs in; the phone ends the app after a completed change before the withdrawal answers, and the next start withdraws or warns, an owner decision beyond prd-012 FR-072 whose basis is the owner's answer to Q4; with the old server reachable, the owed withdrawal is sent and confirmed, and no warning shows; a person who changes back to a server whose withdrawal is still owed waits for it, keeps the new sign-in there, and only the old token is withdrawn |
| prd-009 FR-014, FR-018, FR-019, FR-021, FR-022, FR-043; prd-007 FR-032 | 10 | prd-009 SC-003, SC-004, SC-009, SC-015, SC-016, SC-017, SC-019, SC-021; pending: on one server, two workspaces with the same name each keep their own place in the dated list and their own agents copy, and choosing one never restores the other |
| prd-007 FR-040, FR-041, FR-043, FR-044; prd-012 FR-051, FR-060 to FR-062; prd-009 FR-052, FR-055; prd-003 FR-007, FR-059 | 11 | prd-007 SC-011 (FR-040, FR-041), SC-026; prd-012 SC-009, SC-010; prd-009 SC-025, its sign-out half (FR-052, FR-055); pending: a submit on the sign-in screen while a sign-out is owed shows at once that it is running (prd-003 FR-059); the `token_prefix` listed for a personal access token equals that token's first 12 characters; with the token list served in more than one part and a token sharing the prefix on the first part, no `DELETE` is sent until every part is read, and the other token stays valid; the 401 that confirms a withdrawal opens no prompt and writes no signed-out mark; the whole withdrawal ends within one request time limit; pending: a person who signs in, by pasted token or by code, while an owed sign-out is still withdrawing the old token on a slow network keeps the new sign-in, and the server's request log shows only the old token withdrawn; pending: the phone ends the app part-way through sign-out, after the credential is gone and before the dated copies are, and the next start finishes the sign-out, withdrawing a pasted token or warning, and shows the empty sign-in screen with no data of the account |
| prd-012 FR-042, FR-050, FR-056; prd-003 FR-016; prd-007 FR-021, FR-024; prd-009 FR-051, FR-052 | 12 | prd-012 SC-004, SC-006, SC-008; prd-009 FR-051 and FR-052 are checked on decision 13's row, by prd-009 SC-024 and SC-025; pending: a failed refresh over a dated copy loaded in an earlier run keeps the copy readable with its time and shows the failure and its next step beside it (prd-007 FR-024); after a refusal, a restart sends no request with the refused credential; after a disabled-account reply, the next start still sends the credential; pending, under the owner's answer to Q8: after a deleted-account reply, the dated copy stays readable until the next sign-in or sign-out, which removes it |
| prd-009 FR-014, FR-051 to FR-055; prd-012 FR-053 to FR-055, FR-057 | 13, 14 | prd-012 SC-007, SC-027; prd-009 SC-024, SC-025; pending: the phone ends the app part-way through removing another account's data, after the provisional slot is renamed and before the held slot is gone, and the next start finishes the removal before showing anything; pending: the phone ends the app part-way through a merge owed for the same identifier, and the next start finishes the merge before showing anything, with no item lost or shown twice |
| prd-007 FR-031; prd-009 FR-018; prd-003 FR-071 | 14 | prd-007 SC-010 (FR-031, FR-032); pending: a check with two servers whose workspaces share a name and an identifier; a reply from the previous server that arrives after a change completes writes nothing; a load sent before a renewal answers is still written |
| prd-007 FR-020, FR-021, FR-032; prd-012 FR-042; prd-009 FR-043 | 15 | prd-007 SC-010 (FR-032); prd-007 SC-002, which covers FR-020: offline, the reopened app shows the agents with the time they were loaded, in words; pending: an offline switch shows each workspace's own copy and time |
| prd-007 FR-052, FR-053; prd-012 FR-011, FR-017, FR-032, FR-054, FR-062; prd-003 FR-059; prd-005 FR-038, FR-045, FR-057 | 16 | prd-012 SC-017, which tests that the typed email survives the phone ending the app; pending: a submit shows at once that it is running, and the typed text stays on screen through it (prd-003 FR-059); prd-012 SC-010, which tests only that sign-out removes it (prd-012 FR-062), not that typed text is kept; prd-007 SC-013: in both upgrade paths, an unsent address on the first screen and an unsent sign-in email are shown again (prd-007 FR-052); prd-007 SC-014: after the phone ends the app and after a swipe away, the same text is shown again (prd-007 FR-053); pending, since no prd-005 check covers them: the app ended during a check reopens on the address screen with the address and no check running (prd-005 FR-045); the app ended on the address screen reopens with the typed text, unchecked (prd-005 FR-057); prd-012 FR-054's typed-text clause has no case in this release (prd-012 Assumptions); pending: after a completed sign-in, the next sign-in screen opens with no email and no offer of the earlier code (prd-012 FR-011, FR-032) |
| prd-007 FR-050 to FR-053 | 17 | prd-007 SC-004 (FR-050, FR-051); prd-007 SC-013 (FR-052); prd-007 SC-014 (FR-053), with prd-012 SC-017 on decision 16's row; pending, owned by the automated releases requirements once written: a stored format changed by a later version is read and moved forward on first read |
| adr-006 decisions 9 and 13; prd-012 FR-010, FR-011; prd-009 FR-053 | 18 | Five routes observed at the lower bound `v0.15.0` on 2026-12-20, each unconfirmed, bearer renewal not found; pending: the recorded exchanges of adr-006 decision 13 at both bounds for each route and each outcome decision 18 lists |
| prd-003 FR-081; prd-007 FR-002 | None (Consequences) | none: FR-081 does not apply in this release |
| prd-012 FR-018 | None; the basis of Q6 | Pending on the closed sign-up check, under Q6's answer: an email with no account, on a server that takes no new accounts, is told what the server says, and no credential and no account data is written. The typed email stays as decision 16 states |

## Checklist

- [ ] The protected store holds one item per server key with the credential value and its kind, and nothing else
- [ ] The app store is left out of the phone's backup, and a credential missing beside a committed sign-in opens
  the signed-out state of decision 12
- [ ] A failed read of the protected store changes nothing in storage, removes no item, and is tried again at the
  next start or return
- [ ] A sign-in writes the protected store first and commits with one app-store write; a protected store item with
  no committed sign-in, or beside the signed-out mark, is removed at start and never used
- [ ] A refused credential removes its sign-in identifier with it, keeping only the account slot and the signed-out
  mark
- [ ] Every stored item other than the first connection, the app's settings and the first-screen address is filed
  under a server key
- [ ] No code path reads a credential without the server key of the request it is for
- [ ] A server change writes the new server as pending, and switches the active server in one write only after
  sign-in on it succeeds
- [ ] A start never removes a pending server change; only a cancel or a failure does
- [ ] A retired key with a withdrawal owed is withdrawn, or reported under prd-007 FR-044, before anything under it
  is removed, at completion and again at start
- [ ] The owed withdrawal runs in a short-lived scope of its own for the retired key, and is the only request sent
  to a retired server
- [ ] At start, anything filed under a server key that is neither active, nor pending, nor retired is removed
- [ ] Data loaded before the account identifier is known is filed under a provisional slot, renamed or removed when
  prd-009 FR-054 decides
- [ ] A pasted token is written to the protected store only after the server accepts it, and a value without the
  `mul_` prefix is never sent
- [ ] A renewal is asked for only at start or on a return to the foreground, and never on a timer
- [ ] No stored item is removed because of the phone's clock or a stated expiry
- [ ] A refused current credential, a deleted account included, is removed from the protected store, and the
  account's data stays; a disabled or not-allowed account changes nothing in storage
- [ ] A reply is written to storage only if its server, sign-in and workspace are still current, and a renewal does
  not end the sign-in
- [ ] Typed text is removed when its action succeeds and the screen moves on, never when it is submitted
- [ ] Dated copies and the chosen workspace are keyed by workspace identifier, never by name or slug
- [ ] Sign-out and every removal or merge of an account slot record an owed mark in the write that starts them,
  remove in a fixed order, drop the mark last, and are finished by a start before it shows anything
- [ ] No sign-in commits on a server while its sign-out is owed, and no pending record is written under a server
  key while it is retired
- [ ] A withdrawal finds the token by its 12-character prefix over the complete token list, sends no `DELETE` unless
  exactly one token matches, and counts as confirmed only when the token is then refused
- [ ] A withdrawal runs within one request time limit in total, and none of its requests signals the sign-in service
- [ ] Under the owner's answer to Q10, only the renewal's `GET /api/me` carries the session as a cookie, a session it sets is kept
  only under decision 14's write rule, and no reply to it, a 401 included, ends the session
- [ ] Sign-out withdraws a pasted token before removing it, and removes what decision 11 lists in every outcome,
  the signed-out mark and every account slot included
- [ ] Every record in the app store carries a format version, and a format change reads the previous format

## References

- [prd-007](prd-007-first-release-agents.md) - Source: The release scope, sign-out and withdrawal, the dated copy,
  the server change and the upgrades this record stores for
- [prd-012](prd-012-sign-in-session-recovery.md) - Source: The credential, its renewal, the pasted token check, the
  prompt, sign-out and the sign-in step of a server change
- [prd-009](prd-009-workspace-selection.md) - Source: The chosen workspace, the dated workspace list, workspace
  identifiers and the comparison of accounts
- [prd-005](prd-005-welcome-screen.md) - Source: When a server is remembered and forgotten, the first connection,
  and text restored on the first screen
- [prd-003](prd-003-server-connection.md) - Source: One server for every request, a refused credential, and what a
  server change stops
- [adr-004](adr-004-multica-client.md) - Builds on: The scope owned by the current server, the one sign-in prompt,
  the diagnostics record, and the form of a recorded release
- [adr-006](adr-006-clean-room-compatibility.md) - Builds on: The permitted sources, and how each route and outcome
  is recorded at the bounds of the range
- [adr-013](adr-013-welcome-screen.md) - Related: The welcome screen that remembers the server, and the decision
  records it names for the address and the check
- The release decision record - Leads to: Signing and delivery, and whether a stored format may change in an update
  that can be rolled back
- The server replacement requirements - Leads to: What text typed during a change is kept, and the withdrawal of a
  pasted token at a completed change, which the owner's answer to Q4 asks them to require
