---
name: "adr-004-multica-client"
description: "How selectrica's client for the Multica server is built: one Effect HttpClient with hand-written calls and schemas, one shared mapping from replies to the failure kinds of prd-003, a request budget with repeats limited to repeat-safe requests, capabilities read from the server's declarations, one paging interface, a supervised live connection, @effect/atom-react as the way screens reach it, a record of the Multica release that introduced, deprecated or removed each part of the server's contract the client relies on, and the list of outcomes and compared request headers the recorded-exchange check reads for the client's routes. Load when writing or reviewing code that talks to the Multica server, maps its failures, pages its lists, holds the live connection, runs a client call from a screen, records the Multica release of a part of the server's contract, or records or checks an exchange for the client's routes or its shared failures."
type: "adr"
status: "proposed"
---

# The Multica Client

> [!NOTE]
> Amendment, 2026-12-20, not yet accepted: decision 30 lists, for the two routes the client calls and for the
> failures of its shared mapping, the outcomes the recorded-exchange check of
> [adr-006](adr-006-clean-room-compatibility.md) stores and the request headers it compares. Each statement in it
> carries its own basis; those marked Proposed wait for the owner. Its open points are under Open Points of
> Decision 30. The rest of this record is unchanged, apart from the entries that point to decision 30: a pointer in
> decision 5, Consequences, the DEF-002 row of Deferred, the HYP-001 and HYP-011 rows, coverage, Checklist and
> References.

> [!NOTE]
> Amendment, 2026-12-21, not yet accepted: decision 30's OUT-004 row, a guest's entry in the workspace list, stays
> owed at both bounds with its method unknown, and now says which steps can be produced, which requests are
> missing, which account of accepting an invitation it follows, and what a method would need. Each new statement
> carries its basis, and those marked Proposed wait for the owner. It changes the OUT-004 row and what depends on
> it: the sources and observations of decision 30, one entry of Consequences and two of Open Points of Decision 30.
> One of those, the parent clause of "What the public sources leave open", states the same reading of adr-006
> decision 1 for the OUT-006 and OUT-010 items as for OUT-004.

## Context

[prd-003](prd-003-server-connection.md) states what every screen shows while it waits on the Multica server, when
a request fails, when the server is older or newer than the app, and when the live connection drops. It leaves
the design to this record: the time limit for the user's wait, how often and how soon a failure is repeated, how
a silent live connection is noticed, and whether the live connection is kept in the background (prd-003
Non-Goals). This record says how the client meets each of its requirements, so that a builder does not choose
again.

The forces:

- **One module serves every screen.** A reply decoded wrongly, or a failure told wrongly, is wrong on every
  screen at once (prd-003 Problem).
- **Two kinds of server.** Multica Cloud, at `https://api.multica.ai`, and a self-hosted server whose address the
  user names (FR-001, FR-002, NFR-006). Either may be older or newer than the app.
- **A phone on a poor connection.** Requests hang, the network changes under a running request, and the
  operating system suspends the app in the background.
- **The server's contract is partly public.** The public documentation covers authentication, the rate limit
  and its headers, the self-host settings and the CLI. Failure bodies, capability declarations and the live
  connection's messages are known from the server's source at one fixed version, not from a public promise.
- **The framework is Effect** (`effect@4.2.1`). Every `http` and `socket` module this design uses is marked
  `@stability unstable`; `Stream.paginate` and `Effect.timeout` are stable.

### Evidence and its grades

Every fact this record rests on carries one of the grades below:

- **Contract**: stated in public documentation or a published type declaration.
- **Observed**: seen in an experiment. The experiments ran on Linux against local stubs on 127.0.0.1, with
  Node 22, the `multica` CLI v0.17.0 and `effect@4.2.1` as published, except where Multica Cloud is named; the
  Cloud observations were made without a credential.
- **Reported**: read in the Multica server's source at `multica-ai/multica@be5fae2`, and not yet observed
  against a running server. Reported facts count as contract evidence for this record. A reported fact that
  rests on one reading of the source and has not been checked against the evidence record is marked
  **Reported, on one reading, not checked**. A fact marked **Reported, upstream `9a9818f`** was read in the same
  source at the later version `multica-ai/multica@9a9818f` and written down in the project's evidence record, "How
  the Multica API works", section "403 replies: what the body says", revision 2. It rests on that one reading:
  it is not checked against a second reading, and not observed against a running server. A fact marked
  **Reported, upstream `9a71bcf`** was read in the git history of the server's `server/` directory at
  `multica-ai/multica@9a71bcf` and written down in the same evidence record, section "Which release introduced a
  thing", revision 5, on the same terms. The same grade covers facts read in the server's source at each release
  tag up to `9a71bcf` and written down in sections "Releases of the parts ADR-004 relies on" and "Parts other
  ADR-004 decisions name", revision 9. The rows the first section marks as spot-checked, and every release in the
  second except the points it marks as not checked or as "by", were read a second time at the tags on either side of their
  release, so they rest on two readings; this record marks the points not checked as unverified. Three
  live-connection end frames, `access_not_allowed`, `account_deleted` and `membership lookup failed`, are
  confirmed by the server's source alone; the conditions that make a server send them, an access allow list, a
  deleted account and a failed membership lookup, are not observed. The public release notes, which list commit
  titles, are silent on `X-Client-Capabilities` and on the deprecation of the `api` autopilot trigger kind, and
  consistent with the other releases this record cites without naming their strings; so each release rests on
  the reading of the source, not on a published statement.
- **Reported from published metadata**: read in a package's published manifest or code on npm, not run.
- **Hypothesis**: an inference not yet checked. Each design point that rests on one is marked **HYP-nnn** and
  listed under [Hypotheses to Confirm](#hypotheses-to-confirm).

The CLI's behaviour is evidence of one client's practice, never a requirement.

| Source | What it covers | Version |
|---|---|---|
| Multica docs, "Authentication and tokens" | Bearer tokens, workspace header, rate limits | <https://www.multica.ai/docs/auth-tokens.md>, read 2026-12-19 |
| Multica docs, "Environment variables" | Self-host defaults, health check, rate-limit settings, origin check | <https://www.multica.ai/docs/environment-variables.md>, first 40k characters |
| Multica docs, "Using the CLI" | Idempotency keys, paging of agent tasks and issues | <https://www.multica.ai/docs/cli.md>, first 40k characters |
| `multica` CLI | `--help` text and observed requests | v0.17.0 |
| `effect` | Type declarations of `http`, `socket`, `Schema`, `Stream`, `Effect`, `Schedule`, `ManagedRuntime`, `FiberHandle`, `reactivity/AsyncResult` | 4.2.1 |
| `@effect/atom-react` | Package description, peers and hooks | 4.2.1 |
| Expo, `expo-network` reference | Network state listener | SDK 58, <https://docs.expo.dev/versions/latest/sdk/network/> |
| React Native, `AppState` reference | Foreground and background changes | 0.88, <https://reactnative.dev/docs/appstate> |
| Multica server source | Failure bodies, capabilities, live connection, allowed headers | `multica-ai/multica@be5fae2` (Reported) |
| Multica server source | The `code` of each 403, and which routes of this record can send one | `multica-ai/multica@9a9818f` (Reported, upstream `9a9818f`), as recorded in "How the Multica API works", section "403 replies: what the body says", revision 2 |
| Multica server history | How the release that introduced a part of the contract is recovered, the limits of that method, the first release of each `GET /api/config` field the client reads, where the server marks a deprecation, and the first release holding each mark | `multica-ai/multica@9a71bcf` (Reported, upstream `9a71bcf`), as recorded in "How the Multica API works", section "Which release introduced a thing", revision 5 |
| Multica server source at each release tag | The method that confirms a first release and recovers a removal release, the first release of each part this record relies on, what an older server does instead, and the parts removed; the releases of the parts other decisions name, and whether the client relies on them | `v0.1.8` to `v0.17.0`, up to `multica-ai/multica@9a71bcf` (Reported, upstream `9a71bcf`), as recorded in "How the Multica API works", sections "Releases of the parts ADR-004 relies on" and "Parts other ADR-004 decisions name", revision 9 |

### Corrections to the contract as first summarised

The contract was first summarised for this design before the public documentation was read. Four points of that
summary differ from the evidence, and this record follows the evidence:

1. **Rate-limit headers.** The summary named `X-RateLimit-*`. The public documentation names
   `X-RateLimit-Requests-Limit`, `-Remaining` and `-Reset`, with Reset in UTC epoch milliseconds (Contract,
   "Authentication and tokens"; Reported, agreeing).
2. **Health check.** The summary named `GET /healthz`. The public self-host documentation names `GET /readyz`,
   answering `{"status":"ok","checks":{…}}` (Contract). Multica Cloud answers `/healthz` with the same body
   (Observed), and the two paths are one handler, both from Multica v0.2.16 (Reported, upstream `9a71bcf`, read at
   v0.2.15 and v0.2.16).
3. **Paging styles.** The summary named two styles, `limit` and `offset`, and a cursor with `next_cursor` and
   `has_more`. The server pages lists in five body-based styles (Reported), and the agent-tasks list returns its
   next cursor in the `X-Agent-Tasks-Next-Cursor` response header, capped at 200 (Contract, "Using the CLI").
4. **Client headers.** The summary named three `X-Client-*` headers. The CLI also sends
   `X-Client-Capabilities: stable_attachment_urls,workspace-guests-v1` (Observed), a comma-separated list of
   reply forms the caller can process (Reported; see decision 4).

## Alternatives Considered

Each alternative is described as the user would meet it, where the user would meet it at all.

**Decided before this record, and restated here with what each rejected:**

- **Multica Cloud only in the first release.** The user of a self-hosted server could not use the app at all, and
  the compatibility check against a self-hosted server would have no target. Rejected: self-hosted servers are
  supported from the first release, and the server address is a parameter of the transport from the start.
- **Calls derived from an `effect/http-api` declaration** (`HttpApi` with `HttpApiClient.make`). The user would
  see no difference. The derived client wants errors declared per status and fails any other status as an
  undeclared status code, while Multica returns one error body for every status; `HttpApiEndpoint` imports the
  server router into the phone bundle; and the declaration is built to be shared by a server and its client,
  while selectrica owns only the client. Both paths are `@stability unstable`, so stability does not separate
  them. Rejected for calls written by hand over `HttpClient`.
- **Schemas generated from the server.** The only OpenAPI file in the server's source describes the Plugin API on
  another host, not `/api/*` (Reported). Generating from the server's Go types would need a tool of the project's
  own and would read as a copy of the server rather than a statement of what the app relies on. Rejected for
  schemas written by hand, one resource at a time.
- **A minimum server version.** Multica Cloud reports no version (Observed), so the user of Cloud would be
  refused everything or nothing. Rejected for gating on the capabilities the server declares.
- **Another resource as the end-to-end proof.** The workspace list, `GET /api/workspaces`, needs authentication
  and no workspace header, and choosing a workspace needs it first. Chosen as the proof.
- **The live connection named by workspace short name** (`workspace_slug=`). An unknown short name is refused
  before the connection opens, with no reason the app can read (Observed), so the app would reconnect without
  end and the user would see "paused" forever. Rejected for the workspace identifier.

**Settled for this record:**

- **Phone platform header: omit it, or send `web`.** Omitting it hides the app from the operator's logs, so a
  self-hosted operator cannot tell phone traffic apart; `web` misdeclares the client. Rejected for `mobile`
  (decision 3).
- **Device signals: none.** Without them the user waits out the back-off or the silent-connection check after a
  network change or a return from the background before live updates resume. Rejected for `expo-network` and
  `AppState` as hints (decision 21).
- **React binding: hand-written hooks over `ManagedRuntime`.** The user would see the same screens, but the
  subscription, the cancellation on leaving and the refresh would be written by the project, and those are the
  parts where a mistake shows as a result from a screen the user already left. Kept as the fallback if the
  binding fails on a device (DEF-001). **`effect/ui`**: its own experimental framework, not a React binding.
  Rejected for `@effect/atom-react` (decision 24).
- **Time limits and back-off: deferred to the first build.** SC-005 and SC-006 could not be tested against this
  record, and each builder would pick numbers. Rejected for named parameters with starting values
  ([Parameters](#parameters)).
- **`retryTransient` with its defaults.** It repeats 408, 429 and 5xx replies, transport errors and timeouts
  whatever the method, and it honours `Retry-After` as a minimum delay that `times` does not bound (Contract).
  The user would have an action applied twice, and a refusal for too many requests repeated after its wait,
  against FR-011 and FR-069. Rejected for a repeat policy of the client's own (decision 8).
- **A 403 with a `code` the client does not recognise told as a feature turned off.** The server also sends coded
  403s that refuse the user, such as a member limit, a role that may not run an agent, or a disabled account on
  Google sign-in (Reported, upstream `9a9818f`). The user would read that a feature is off when they are the one
  refused, and FR-020 keeps "feature turned off" for a feature that is off. Rejected, by the owner's decision, for
  "not allowed" (decision 11).
- **Feature-off codes recognised by their ending**, such as `_disabled` or `_not_configured`. No ending separates
  the two groups: `account_disabled`, on Google sign-in, refuses the user and `plugin_api_disabled` is a feature
  turned off (Reported, upstream `9a9818f`). Rejected for a named list of codes (decision 11).
- **The feature-off list filled now with every feature-off code read from the server's source.** It would copy
  about twenty codes for routes the app never calls, read from source and never recorded live; the list would go
  stale with each server release, and nothing in the build could test it. Meanwhile the user would see no
  difference, since an unlisted code gets the same next step, none. Rejected, as a proposal pending the owner's
  approval, for a list that starts empty and grows with the routes (decision 11).
- **One attempt limit for every request.** A change that is never repeated would be cut at the attempt limit, so
  the user would meet "may not have been saved" sooner, in the case where an unknown outcome costs most, and the
  app would have two user-wait limits. Rejected for an attempt limit that applies only to requests that will be
  repeated (decision 8).
- **Making an action uninterruptible so that it outlives its screen.** `Effect.timeout` waits for an
  uninterruptible region to finish and then discards its result (Contract), so a hung action would hold the user
  past the time limit of FR-007. Rejected for running actions in a scope the screen does not own (decision 25).
- **The resume time of SC-005 as two figures**, one with a device signal and one without. The test would have no
  single pass mark. **A longer resume time alone**, about 46 s with the earlier ping timing: the user would sit on
  stale data that long without being told. Rejected for an immediate ping on every device signal, a shorter
  silent-connection check, and one guaranteed bound (decisions 21 and 22, PAR-010).
- **The live connection in the background.** Each choice as the user meets it:
  - *Close it at once on `background`.* Least battery. Every system picker, share sheet or browser sign-in, which
    sends the app to the background, costs a redial on return, a fresh read of the server's capabilities, and two
    screen-reader announcements, "connecting" then "running".
  - *Keep it open.* No churn on return, but the phone receives live updates nobody sees for as long as the system
    lets the app run, at a cost in battery and data.
  - *Close it after a grace period.* A short trip out of the app costs one ping instead of a redial; a long one
    costs what closing at once costs. One more parameter. Every return still shows connecting until the server
    answers (decision 23).

  Chosen: the grace period (decision 23, PAR-012). The owner accepts or strikes it by accepting this record.
- **Showing running on a short return from the background, and asking for the PRD scenario to change.** It would
  hold this record on a PRD change to save a state that usually lasts under a second, and it would show running
  before the app knows the connection is alive. Rejected for connecting until the `pong` (decision 23).
- **A refused credential left to the next request while the live connection's error frame may be lost.** A user
  idle on one screen would see the app reconnect with a dead credential every 30 s without end, against FR-050
  and SC-009. Rejected for a classifying request after repeated failed connects (decision 20).
- **No record of the Multica release behind a part of the contract.** A field missing from a reply, or a route
  that answers 404, reads the same whether the server is too old or the client is wrong, and nobody can tell when
  a fallback kept for older servers may go. The user meets the result as a bug that takes longer to tell apart
  from an old server. Rejected, by the owner's decision, for a recorded release (decision 29).
- **A release on every field.** Every property of every reply would need its own read of the server's history,
  most of them giving the release of the shape they belong to. Rejected, as a proposal, for a release on each
  part the client relies on, and on a field only when it arrived later than its shape (decision 29).
- **The release of a removed part left out, or kept in a separate list of removed parts.** Left out, a part
  missing from a newer server is as hard to read as one missing from an older server. A separate list splits one
  part's history across two places. The server also blurs deprecation and removal: the `api` autopilot trigger
  kind was marked deprecated and refused in the same release, Multica v0.3.2, with 400 and the body
  `{"error":"kind must be schedule or webhook"}`, and is still named in the source (Reported, upstream
  `9a71bcf`), so an entry that could only say "deprecated" would misdescribe it.
  Rejected, as a proposal pending the owner's explicit approval, for a removal
  release in the same entry (decision 29).
- **A first release that cannot be established recorded as "unknown", as "not earlier than" a release, or held
  until it is confirmed.** A search of one server file's history finds the first release in which a name appears
  there; a rename, or a move from another file, makes the true first release earlier, never later (Reported,
  upstream `9a71bcf`). Until the stronger method of decision 29 confirms it, that is all an entry holds.
  "Unknown" discards the bound the evidence holds; "not earlier than" states the bound the wrong way round; holding
  the record would make each feature wait on a read of the server's history for a record that decides nothing.
  Rejected, as a proposal, for "present by" the earliest verified release, marked unconfirmed (decision 29).
- **A deprecation whose mark names no release recorded as "release unknown", or left out until its release is
  confirmed.** "Release unknown" discards the bound the server's history holds, as it would for an introduction;
  leaving it out hides a deprecation the server states. Rejected, as a proposal, for "deprecated by" the first
  release that holds the mark, marked unconfirmed (decision 29).
- **The record kept in one registry, or in the evidence record only.** A registry is a second place to keep in
  step with the code, and a reader looks each part up by name instead of reading the release where the part is.
  The evidence record is kept outside the repository, so a check in the build cannot depend on it. Rejected, as
  a proposal, for a record beside each part (decision 29).
- **Showing the recorded release to the user**, as in "needs Multica v0.13.0 or later" where the app says a server
  is too old. Multica Cloud reports no version to compare it with (Observed), support is decided from the
  server's declarations (FR-031, decision 15), and a release the user reads would need more certainty than an
  unconfirmed entry gives. It would need a requirement of its own in prd-003. Deferred, as a proposal, with "not
  shown" as the default (DEF-007).

## Decision

Every decision below is proposed. It becomes the project's decision only when the owner accepts this record.
Each names the prd-003 requirements it answers.

### Transport and server address

1. **One `HttpClient` layer over `FetchHttpClient`, with the server's base URL from a server service.** The base
   URL is `https://api.multica.ai` until the user names a self-hosted server, and that server's address after.
   Every request and the live connection go to that one address and to no other Multica server (FR-001, FR-002).
   How the address is entered and checked belongs to the feature that owns it.
2. **Trace propagation is off on every build** (`HttpClient.TracerPropagationEnabled` set to false). With it on,
   `FetchHttpClient` adds `b3` and `traceparent` (Contract), and the server's allowed request headers do not
   include them (Reported, on one reading, not checked), so a browser preflight would fail. Every build turns it off, so no build depends on
   a header the server does not allow (NFR-006).
3. **Every request carries the client's identity.** `X-Client-Platform: mobile`, `X-Client-Version` with the app's
   version, and `X-Client-OS` with `ios` or `android`; the live connection sends the same three as the query
   parameters `client_platform`, `client_version` and `client_os`. The server knows `mobile` as a platform, and
   these headers never gate access (Reported, on one reading, not checked). The app does not call
   `POST /api/client-usage`, which refuses any platform but `web` and `desktop` (Reported), because no requirement
   needs it. **This decision answers no prd-003 requirement.** Its basis is the operator's view: a self-hosted
   operator can tell phone traffic apart in the server's logs.
4. **The transport owns `X-Client-Capabilities`, and its list starts empty** (FR-033, SC-002, and prd-003's Edge
   Case on a credential limited to one workspace). The header names the reply forms the caller can process.
   Authorisation never depends on the header (Reported). Without a token the server keeps its older reply
   (Reported for the invitation list; as a general rule, Reported, on one reading, not checked). A feature that can process a newer form adds its token to the list when it lands; while
   the list is empty, the header is not sent. The workspace list needs no token (Reported):
   - `workspace-guests-v1` is read by one check, used only by the workspace member list and the invitation list;
     the invitation list leaves out guest invitations when the token is absent.
   - The workspace list does not read the header. It returns every workspace the user belongs to, with the user's
     role, guests included.
   - A guest's entry is narrowed: its `context` is null, its `repos` is empty and its `settings` keeps only an
     allow-listed set of keys. The fields stay present, so one schema decodes both kinds of entry.
   - A credential bound to one workspace, a task token or a personal access token made for a workspace, lists only
     that workspace, as prd-003's Edge Cases state.
5. **Credential and workspace come from services** (FR-002, and prd-003's Edge Cases on a workspace the user is
   not a member of and on a missing workspace). Every request carries `Authorization: Bearer <token>` from
   the credential service, the same personal access token or session token for HTTP and the live connection. A
   request inside a workspace names it by `X-Workspace-ID`, never by `X-Workspace-Slug`: on HTTP the short name
   wins over the identifier when both are sent (Reported), and the live connection must use the identifier
   (decision 18). Obtaining the credential and choosing the workspace belong to the features that own them.
   Neither `GET /api/config` nor `GET /api/workspaces` carries `X-Workspace-ID`, even with a workspace chosen
   (decision 30, Proposed).
6. **The client's work runs in a scope owned by the current server** (FR-071, FR-082). Requests are made through
   `HttpClient.withScope` on that scope. When the user changes server, the scope closes: pending requests and
   open bodies are aborted, and a request issued after the close is aborted before it starts (Contract). The
   live connection to the old server closes, every stop of the live connection ends, the capabilities are read
   again (decision 15), and no result from the old server reaches a screen.

### Calls, time limits and repeats

7. **Each call is a small hand-written function over `HttpClient`** (FR-012, FR-013): build the request, run it, read the body,
   decode it with its `Schema`, and pass every failure through the one shared mapping of decision 11. A call
   states whether it only reads data or changes it, and, for a change, whether the server recognises a repeat
   of it (decision 9).
8. **The whole call has one budget, and only repeat-safe requests are repeated** (FR-007, FR-011, NFR-001,
   SC-006).
   - The **wait limit** (PAR-001) bounds the whole call with `Effect.timeout`: every attempt, every repeat, the
     delays between them, the body read and the decode. `HttpClient.timeout` stops when the response headers
     arrive and does not cover a body read outside it (Contract), so the budget sits around the call, not around
     the client. It is the app's one limit on the user's wait.
   - A request is **repeat-safe** when it only reads data, or when it changes data on a route that recognises a
     repeat and carries the same `Idempotency-Key` on every attempt (decision 9).
   - The **attempt limit** (PAR-002) bounds each attempt of a repeat-safe request, with `HttpClient.timeout` placed
     before the repeat step, where it gives each attempt its own budget (Contract). A request that is not
     repeat-safe has one attempt, bounded by the wait limit alone.
   - A repeat-safe request is repeated only after a transport failure, an attempt that hit the attempt limit, or
     a reply of 408, 500, 502, 503 or 504. A 429 is never repeated by the client (FR-069), and no other status is.
   - It is repeated at most as often, and after the delays, that PAR-003 sets, with the jitter of
     [Parameters](#parameters). Three attempts and both delays fit inside the wait limit. `Retry-After` on a reply
     other than 429 is ignored, so no repeat sleeps past the budget.
   - Nothing inside a call is made uninterruptible, since `Effect.timeout` waits for an uninterruptible region
     before it ends (Contract).
9. **An action whose outcome is unknown is told so, and its repeat is applied once where the server allows it**
   (FR-009, FR-010, FR-057, FR-058).
   - **Unknown outcome.** The outcome of a change is unknown when no reply came, when a limit ended it, when the
     reply was a 5xx or could not be read, or when the reply was one of two 4xx exceptions:
     - a 409 to a request carrying an `Idempotency-Key` (Reported; see below);
     - a 408. It says the request timed out, not that it was refused, and from a proxy it can arrive after the
       request was passed on, so the app cannot know whether the change was applied. **HYP-011**: a proxy may answer
       408 after passing the request on; whether the Multica server itself ever answers 408 is not checked. A wrong
       "may not have been saved" costs the user one check; a wrong "not accepted" can cost a duplicate.

     Counting 5xx and unreadable replies as unknown is the cautious reading; the server's contract does not say
     whether a 5xx can follow an applied change. An unknown outcome shows FR-010's message; after a 408, as after
     any limit, it says that the change may not have been saved and that the server took too long. Try again
     resends with the same key on a keyed route (FR-057); on a route without one, the check-first warning applies
     (FR-058). A 408 on a read stays "took too long" and may be repeated (decisions 8 and 11).
   - **Known refusal.** Any other 4xx means the change was not applied. **HYP-008**: no route answers a 4xx after
     applying a change, other than the keyed 409 and the 408 above. A 422 to a keyed request means the key was
     already used for another target, and is a known refusal (Reported).
   - **The key is bound to the exact payload.** Where the route recognises a repeat, the client creates one
     `Idempotency-Key` when the user starts the action, for what the user entered, keeps it with that input
     (FR-009), and sends it on every attempt and on the user's try again of the same input. **This is why an edit
     takes a new key**: the server fingerprints a key by issue, parent and type, not by the body (Reported), so a
     key reused for an edited body is replayed as the first comment, with no refusal, and the edit is lost
     silently. The server does not catch it; the client must.
   - **A key lives at most as long as the server's receipt**, which is kept for 7 days (Reported). The client
     keeps a key no longer than that; a try again of an unknown outcome older than 7 days is treated as on a route
     that does not recognise a repeat, with the check-first warning of FR-058.
   - **An edit is a new action.** When the user changes the input after an unknown outcome, the edited action gets
     a new key. Where the route offers a lookup by key, the client first asks it with the old key:
     - **200, the first action landed.** The app says that the earlier, unedited version was saved, and sends
       nothing. It keeps the user's edited input (FR-009), so the user can act on it, such as editing what was
       saved, and does not present the edit as saved.
     - **404, or a lookup that itself fails** by a limit, a 5xx or an unreadable reply: the check-first warning of
       FR-058 applies before the edited action is sent. A 404 cannot prove that the first will never land, since the
       server puts no bound on an in-flight repeat's wait (Reported). A 404 more than 7 days after the first attempt
       is the same case as the key lifetime above, and the two agree.
     - **No lookup on the route**: the check-first warning applies.

     Comment creation is reported to offer one, `GET /api/issues/{id}/comments/idempotent`, answering 200 with the
     saved comment or 404 (Reported, on one reading not yet checked; DEF-005). Until DEF-005 runs, comment creation
     counts as offering no lookup, so an edit after an unknown outcome gets the check-first warning.
   - **A known refusal always gets a new key.** For a refusal other than the 422, the reason is that the refusal
     stores nothing against the key (Reported on one reading, not checked). For the 422, the key is stored, but
     against another target (Reported), so it can never serve this action; the rule holds either way.
   - **What the server does with a repeat of a keyed comment.** A retry with the same key returns the comment
     already posted instead of posting it again (Contract, the CLI's help text). In detail (Reported):
     - a repeat that arrives after the first has committed is answered as a replay before any write: 200 with
       `Idempotent-Replayed: true`;
     - a repeat that arrives while the first is still running waits for it on the server, with no server-side bound
       beyond the first request's own run, and then normally ends in the same 200 replay; if the first rolled back,
       the repeat creates the comment itself;
     - a 409 "still being processed; retry" is sent only when the repeat lost the race and no receipt can be read
       yet; it is an unknown outcome, and try again sends the same key;
     - a 409 "has been deleted" is sent when the comment was made and has since been deleted; it is an unknown
       outcome here too, a known limit (Consequences);
     - a 422 means the key was already used on another issue, thread or type: a known refusal, and the next try
       gets a new key;
     - a 500 means the server could not read the receipt or the comment: an unknown outcome.

     The CLI sends the same key on a resend (Observed). A route the server does not document as honouring the key
     is treated as not recognising a repeat.
   - Where the route does not recognise a repeat, the try again of an unknown outcome first tells the user to
     check whether it was saved (FR-058).
   - Where FR-007 also applies, the failure is told as "the server took too long" with the "may not have been
     saved" message (FR-010).
10. **A running action cannot be started twice** (FR-059). The action's state shows it running at once, and a
    second tap while it runs starts nothing, including from a screen the user has left and opened again
    (decision 25).

### Failures in the user's terms

11. **One shared step maps every outcome to one failure kind of FR-012, with the next step of FR-056.** The
    result is a tagged failure; no status code, server wording or reply content passes it (FR-013, FR-027). The
    order:
    1. **No reply.** An `HttpClientError` `TransportError` whose cause is a `TimeoutError`, or the end of the
       wait limit, is "the server took too long". Any other `TransportError` is "the server cannot be reached"
       (FR-015). A timeout and a transport failure carry the same reason tag (Contract; Observed), so the
       mapping inspects the cause.
    2. **A reply with a failure status.** The body is read as JSON whatever its `Content-Type`: `response.json`
       succeeds on a JSON body labelled `text/plain`, and the status stays readable when the body is an HTML page
       (Observed). Where the body carries `code`, the code decides, matched only against the rows of the reply's
       own status: a code that a row of another status names is not recognised there (for a 403, see the
       paragraph under the table). Otherwise the status, and for the rows below that share a status, the server's
       error sentence, decides. A body that cannot be read leaves the status
       alone to decide (FR-027).
    3. **A success reply whose body does not decode** is "the reply could not be read", with try again.
    4. **Any status the table does not name** is told by its class: another 4xx as "the request was not
       accepted", another 5xx as "the server had a problem".

    | Reply (Reported unless marked; *rule* marks a design rule, not a reported fact) | Kind (FR-012) | Next step | Requirement |
    |---|---|---|---|
    | No reply, or no reply within a limit (*rule*; Contract and Observed for the error shape) | Cannot be reached; took too long | Try again | FR-015, FR-007 |
    | 408 (HYP-011) | Took too long; on a change, also "may not have been saved" (decision 9) | Try again; on a change, with the same key on a keyed route, else after the check-first warning | FR-007, FR-010, FR-057, FR-058 |
    | 401 `missing authorization` or `invalid token` | Signed out | Sign in again | FR-016 |
    | 401 with `code` `account_deleted` | Not allowed, account deleted | None | FR-017 |
    | Any other 401, including one with a body that cannot be read (*rule*, author's choice accepted in review) | Signed out | Sign in again | FR-016 |
    | 403 for a disabled account (HYP-001) | Not allowed, account disabled | None | FR-019 |
    | 403 with `code` `access_not_allowed` | Not allowed on this server | None | FR-019 |
    | 403 for a credential that does not cover use from the app (HYP-001) | Not allowed, credential not covering the app | None | FR-019 |
    | 403 whose `code` is on the feature-off list (*rule*; whether the list starts empty is the owner's pending choice, see below) | Feature turned off | None | FR-020 |
    | Any other 403: a `code` the client does not recognise, or no `code` and no other row matching (*rule*, owner's decision) | Not allowed | None | FR-056 role row; FR-019, and FR-020 until a code is listed (see below) |
    | 404, for a missing item, a workspace the user is not a member of, or an unknown route (Observed) | Not found | None | FR-021 |
    | 409 to a request carrying an `Idempotency-Key` | Outcome unknown, told by its cause under decision 9 | Try again with the same key | FR-010, FR-057 |
    | 400, 409, 422 and other 4xx (*rule*: fallback by status class) | Not accepted | Try again where the user entered something; else none | FR-022 |
    | 429, including the refusal after repeated failed sign-ins | Too many requests | Wait (decision 12) | FR-023 to FR-025 |
    | 503 `pat lookup unavailable` or `failed to verify account access` | Server had a problem | Try again | FR-018 |
    | Any other 5xx, or a proxy's page with a 5xx status (*rule*: fallback by status class; the proxy page Observed) | Server had a problem | Try again | FR-026, FR-027 |
    | 2xx whose body does not decode (*rule*) | Reply could not be read | Try again | FR-027 |

    *Author's choice, not among the settled answers*: any other 401 is told as signed out, because 401 is the
    server's status for a credential it does not accept, and asking the user to sign in again is the step that can
    help. A 401 from a proxy would then ask for a sign-in that does not help; the recorded-reply check (DEF-002)
    shows whether the server sends other 401 sentences.

    How the disabled-account and app-credential 403s are told apart from each other and from the role refusal is
    **HYP-001**: the evidence names these replies but not the code or sentence that distinguishes them; for the
    disabled account it reports a sentence (below), not a recorded live reply. Until the recorded-reply check pins
    them (DEF-002), a 403 that matches no row is told as "not allowed", with no next step, which never asks the user
    to sign in again; FR-019's "which of these applies" is unmet until then.

    **A 403 that carries a `code` has one reading** (owner's decision). A code is matched only against the 403
    rows, and the codes they recognise are `access_not_allowed` and those on the feature-off list.
    `access_not_allowed` is "not allowed on this server". A code on the feature-off list is "feature turned off".
    Any other code is "not allowed", with no next step, whether or not it looks like a feature turned off, and
    including a code recognised under another status, such as `account_deleted` on a 403. Neither the code's
    ending nor the error sentence makes a 403 "feature turned off". A `code` alone says nothing about the kind of
    refusal: the server sends coded 403s that refuse the user as well as coded feature-off replies, and no ending
    tells the two apart (Reported, upstream `9a9818f`).

    **HYP-001 stays as it is.** The disabled-account 403 on a signed-in request is reported with no code and the
    sentence `account disabled`; `account_disabled` is reported only on Google sign-in, a route this record does not
    call (Reported, upstream `9a9818f`). Neither gives the disabled-account row a code or a sentence. That row and
    the app-credential row adopt no code and no sentence until the recorded-reply check (DEF-002) records one, so
    until then a 403 with `code` `account_disabled`, and a 403 `{"error":"account disabled"}` with no code, are both
    "not allowed". A HYP-001 row can later match a coded 403 only through a code that DEF-002 records and this
    record adds to that row, never through the error sentence, because the code decides wherever a body carries one.

    **The client reads the feature-off list from one place, as decision 27 reads the parameters, and the work that
    adds a route adds that route's codes to it.** That work names every feature-off 403 the route can return, or
    "none", with the server source revision it was read at, and gives for each reply its `code` or says that it
    carries none. Only coded 403 replies go on the list, in the same pull request. A feature-off 403 with no code is
    recorded in the issue for that work and is not matched: the error sentence never makes a 403 "feature turned
    off". A feature-off reply on any other status is recorded there in the same way and is not matched either, since
    the list belongs to the 403 rows. That issue raises each such reply with the owner when one is found. Two
    feature-off 403s with no code are reported, for workspace creation on the instance and for a Lark integration,
    and neither is on a route of this record (Reported, upstream `9a9818f`); other routes may have more, and nobody
    has looked. A test may supply a list of its own in place of the app's (decision 27). A refused live connection
    is told by decision 20, not by this row.

    **The app's own list starts empty.** *Proposal, not among the settled answers; it is the owner's pending
    choice.* Neither HTTP route this record calls, `GET /api/config` and `GET /api/workspaces` with the middleware
    in front of them, can return a feature-off code (Reported, upstream `9a9818f`). `GET /api/config` is public and
    answers only 200, `GET /api/workspaces` answers 200, or 500 on a failed query, once authenticated, and the
    middleware sends one coded 403, `access_not_allowed`, while its other 403s carry no code (Reported, upstream
    `9a9818f`). Comment creation is outside this claim: this record describes its key handling
    (decision 9) but builds no call for it, and its endpoints, with the feature-off codes they can return, arrive
    with the feature for comments under decision 28 and the rule above. While the list is empty, FR-020's message
    cannot be reached: a feature-off reply is told as "not allowed", with the same next step, none.
12. **A refusal for too many requests carries the time the user may try again** (FR-023 to FR-025, FR-069,
    FR-070, FR-083).
    - Only `Retry-After`, in seconds, states a wait (Contract). The failure carries the time it ends. A 429
      without `Retry-After` carries none (FR-025): five refusals carry none (Reported), and a self-hosted server
      has no limit on personal access tokens by default (Contract).
    - `X-RateLimit-Requests-Reset` is not read as a stated wait. It describes the quota window, and whether it is
      present on the refusals without `Retry-After` is not recorded (DEF-002).
    - The screen that met the refusal holds its end time. Until it passes, a refresh or try again on that screen
      is not sent and the time is shown again (FR-083). When it passes, the screen offers try again and sends
      nothing by itself (FR-069). With no time, try again is offered at once beside the advice to wait (FR-070).
13. **A refused credential raises one sign-in prompt, and the screen is still there after it** (FR-009, FR-016,
    FR-050, FR-073, FR-074).
    - **One signal per credential.** Every request and the live connection signal a refused credential to one
      sign-in service, stamped with the credential they were sent under. A signal stamped with a credential that is
      no longer current, such as a late 401 to a request sent before the user signed in again, is ignored. Signals
      for the current credential that arrive while a prompt is pending join it, so the user is asked once (FR-074).
    - **What the user entered is kept in a store**, the same one that keeps input under FR-009, keyed by screen and
      action, not in the state of a mounted component, so it survives the screen being unmounted. Keeping it across
      the app being ended by the system while the user signs in elsewhere belongs to the feature for the data kept
      on the phone; until it lands, that input is lost in that case.
    - **After signing in**, the user is on the screen they were on (FR-016). Its failed reads are run again, so the
      workspace list of the PRD's scenario loads; what the user entered is restored (FR-073); a failed action is not
      sent again by itself, and the user taps try again. A stop of FR-050 or FR-076 ends and the live connection
      dials.
    - **When the user dismisses the prompt**, the screen shows its signed-out failure with "sign in again" as its
      next step, which opens the prompt again; live updates stay stopped as signed out (FR-050); and further signals
      for the same credential raise no new prompt until the user taps "sign in again".
    - **Constraint on the sign-in feature**, which owns the prompt and its content: it keeps the current screen and
      its input in place while the user signs in; while the prompt is open, focus moves into it and the screen
      behind it is hidden from the screen reader; when it closes, focus returns to the screen.
14. **The last failure is kept for diagnostics** (FR-054, FR-003, FR-072). The client keeps one record, replaced
    by each failure of a request or of the live connection: its kind, the time, the server's address, and the
    status the server answered, or "none". It never holds the credential or reply content. The diagnostics view
    also shows the server's address and one of three values for its version: the `server_version` it reports,
    that it reports none, or that its declarations could not be read (decision 15). The diagnostics view is
    reached from settings; that screen belongs to the app's settings.

### Capabilities

15. **The client reads `GET /api/config` and exposes the server's capabilities as a service** (FR-028 to FR-032,
    FR-063, FR-064, FR-081, FR-003).
    - The route needs no credential (Contract). On Cloud it returns seven `*_supported` flags, a
      `feature_flags` map and no `server_version` (Observed); an unstamped self-hosted build omits
      `server_version` too (Reported). It is the same code on Cloud and on a self-hosted server (Reported, on one reading, not checked; DEF-003
      checks it live).
    - It is read when the app starts, when the app returns to the foreground, when the user changes server, and,
      after a failed read, when a feature that depends on it is next used (FR-063). The earlier decision to read it
      once per server stands as prd-003 FR-063 refines it; this is that refinement, not a new decision.
    - **A flag that is absent counts as unsupported**, for every flag (FR-029). The server states this rule for
      four of the seven (Reported); the app applies it to all.
    - A feature whose flag is false or absent is refused before any request is sent, with "this server is too old
      for <feature>"; its entry stays visible (FR-028). A flag that covers an option inside an action disables
      that option only (FR-064). Every other feature keeps working (FR-030).
    - Support is never decided from `server_version` (FR-031), which only the diagnostics view shows.
    - A failed read that follows a successful read from the same server keeps the last result while the app runs
      (FR-081). A failed read with nothing learned before tells the dependent feature the failure kind of
      decision 11, never "too old" (FR-032), and diagnostics shows that the declarations could not be read.
    - The `feature_flags` map is not interpreted by this record. A feature turned off is told by the server's 403
      (decision 11, FR-020).
    - `GET /readyz` is the documented health check (Contract) and no requirement of prd-003 needs it; the
      capability read is the client's first contact with a server.

### Schemas and a newer server

16. **Schemas are written by hand, one resource at a time, and decoded at the edge**
    ([principle-validate-at-edge](../code/principle-validate-at-edge.md)). Shared shapes, such as identifiers,
    timestamps and actor references, are written once. For a newer server:
    - **Unknown properties are dropped.** `Schema` ignores excess properties by default (Contract; Observed), so a
      reply with an added property decodes as it would without it (FR-033).
    - **Every value set a screen shows is open.** A closed literal union fails the whole decode on an unknown
      value (Observed), so each is decoded as its known literals plus a fallback member that keeps an unknown
      string as an unknown value, which the screen shows with a neutral label (FR-034).
    - **List items are decoded one by one.** An item that fails to decode becomes a placeholder that the list shows
      as "could not be shown", and the other items show (FR-035). A reply whose envelope fails to decode is "the
      reply could not be read". **HYP-002**: no built-in tolerant array decode exists in `effect@4.2.1`'s
      `Schema`, so the per-item decode is written once by the project and shared.

### Long lists

17. **Every long list pages through one interface, with one adapter per server paging style** (FR-036 to FR-041,
    FR-084).
    - The interface loads the first part, and loads the next part from the state the last part returned; each
      part yields its items and whether more remain.
    - An adapter turns one server style into that interface: `limit` and `offset`; a cursor in the body with
      `next_cursor` and `has_more`; the other body styles the server uses (Reported); a cursor in a response
      header such as `X-Agent-Tasks-Next-Cursor` (Contract). Each adapter is added by the resource that first needs
      it. The workspace list pages in no style and needs none.
    - **The list state lives outside any stream**: the loaded items, the state for the next part, and the end
      state, which is loading, failed or complete. A stream ends at its first failure (Contract), and FR-039 keeps
      the loaded items and tries again from the same point. **HYP-003**: `Stream.paginate` is therefore not the
      holder of the list state.
    - The next part loads when the user reaches the end of the loaded items, with no separate action (FR-037),
      shows that more is loading at the end (FR-038), offers try again at the end on failure and loads again only
      on that tap (FR-039), and asks for nothing more once complete (FR-040).
    - Items are kept unique by identifier, so a shifted offset never shows an item twice (FR-041). The skipped item
      after a deletion in an offset list is accepted (prd-003 Edge Cases).
    - A refresh discards the loaded parts and loads the first part again, and the list shows its start (FR-084).

### Live connection

18. **The live connection is one `Socket` from `effect/socket`, dialled per workspace by identifier** (FR-042,
    FR-049, FR-052, and prd-003's Edge Case on a live connection opened for a workspace that does not exist).
    - `makeWebSocket` with the global constructor dials again each time its reader is acquired, and its URL can be
      an effect (Contract), so each dial reads the current server and workspace:
      `/ws?workspace_id=<id>&client_platform=mobile&client_version=<v>&client_os=<os>`, on `wss` for an `https`
      server and `ws` for an `http` one. Never `workspace_slug` (Alternatives Considered).
    - The global constructor cannot send handshake headers (Contract), so the first frame authenticates:
      `{"type":"auth","payload":{"token":"<token>"}}`, due within 10 s (Reported). The server accepts it with
      `{"type":"auth_ack"}` (Reported).
    - The **connect limit** (PAR-004) bounds the time from the dial to `auth_ack`. Reaching it counts as a drop.
    - The socket sets a **buffer high-water mark** (PAR-011). A runtime without pause buffers without limit unless
      it is set; above it, the socket fails and closes with 1008 (Contract), which counts as a drop.
    - Frames other than `auth_ack`, `pong` and an error frame go to the consumer of live updates, which belongs to
      the feature for the data kept on the phone.
19. **The connection has four states, and only the server's acceptance makes it running** (FR-042, FR-043,
    FR-046, FR-049, FR-067, FR-068).

    | State | Entered when | Shown as |
    |---|---|---|
    | Connecting | A dial starts with no connection accepted since the app closed it (decision 23), the workspace was chosen or the server changed; or the app returns to the foreground (decision 23) | Connecting |
    | Running | `auth_ack` arrives; or, on a return to the foreground with a connection that looks open, the `pong` to the immediate ping (decision 23) | Running |
    | Paused | A running or connecting connection drops, or ends with a reason that reconnects (decision 20) | Paused, once the pause delay (PAR-008) has passed with no `auth_ack`; until then, the state shown before the drop |
    | Stopped | The connection ends with a reason that stops (decision 20, decision 13) | Stopped, with the reason and its next step |

    **FR-068 and FR-049 do not overlap.** FR-068 covers a running connection that drops in the foreground and is
    accepted again within the pause delay: no change is shown. Every return to the foreground is FR-049's case,
    whatever the time away: the state is connecting until the server accepts the connection, by `auth_ack` on a
    new dial or by the `pong` to the immediate ping on a connection kept through the grace period (decision 23).

    No indication covers or blocks the screen, and every request that does not need the connection keeps working
    (FR-044). The connection is kept while the app is in the foreground with a workspace open (FR-042).
20. **An end is classified by the last error frame received before it** (FR-045, FR-050, FR-051, FR-065, FR-066,
    FR-076, FR-077).
    - The socket does not classify closes: any close code fails the reader (Contract). A text frame sent just
      before an abrupt drop reaches the reader before the 1006 failure (Observed, on Node's `WebSocket`).
      **HYP-004**: the same order holds on React Native's `WebSocket` (DEF-001). Every row of the table below rests
      on it.

    | Last error frame (Reported) | State | Reconnects | Ends on | Requirement |
    |---|---|---|---|---|
    | `invalid token`, `invalid claims` | Stopped: signed out; the sign-in prompt of decision 13 | No | Signing in again, a change of server | FR-050 |
    | `not a member of this workspace` | Stopped: "live updates are not available to you in this workspace", in its own wording, no next step | No | App start, choosing a workspace (the same one included), a change of server | FR-066 |
    | `account disabled` | Stopped: the reason of FR-019, no next step | No; a switch of workspace on the same server does not end it | App start, signing in again, a change of server | FR-076 |
    | `code` `account_deleted` (since Multica v0.14.1) | Stopped: the reason of FR-017, no next step | No; a switch of workspace on the same server does not end it | App start, signing in again, a change of server | FR-085 |
    | `code` `access_not_allowed` (since Multica v0.14.0) | Stopped: the reason of FR-019, no next step | No; a switch of workspace on the same server does not end it | App start, signing in again, a change of server | FR-086 |
    | `membership lookup failed`, `failed to verify account access`, `auth timeout or read error` | Paused, no reason | Yes | `auth_ack` | FR-065 |
    | Any other frame, or none | Paused, no reason | Yes | `auth_ack` | FR-045, FR-077 |

    - **How a reason is recognised.** An error frame is `{"error": <sentence>}`, and the last two rows carry a
      `code` beside it (Reported). A frame with a `code` is recognised by its code first, as decision 11 reads a
      reply; a frame whose code the app does not know is recognised by its sentence, and failing that is an
      unrecognised reason.
    - **A classifying request catches a lost frame** (FR-050, FR-076, SC-009). After the number of consecutive ends
      before `auth_ack` that PAR-013 sets, and at every such number after that, the client makes one authenticated
      request, the workspace list, and maps its reply with decision 11. Signed out, account deleted and not
      allowed on this server stop live updates with that reason, as the rows for `invalid token`, `account_deleted`
      and `access_not_allowed` would. Account disabled does so only once the recorded-reply check
      (DEF-002) records the reply that tells it (HYP-001); until then the request finds "not allowed". Any other
      result, success included, leaves them paused and reconnecting. A lost "not available to you in this workspace" frame (FR-066) cannot be found
      this way, because the ordinary requests of a guest succeed; that case keeps reconnecting at the back-off cap
      until DEF-001 shows whether frames are lost at all.
    - A first frame over 64 KiB closes with 1009 and no frame (Reported); the app's first frame is far below it.
      The frame `expected auth message as first frame` (Reported) would mean a fault in the app, and is told as an
      unrecognised reason.
21. **Reconnecting backs off, and device signals cut the wait** (FR-045, FR-047, FR-048, FR-053, SC-005).
    - While paused, the client reconnects after the **back-off** of PAR-005: doubling to a cap, with jitter and no
      attempt limit, reset by `auth_ack`. The socket has no reconnect or back-off of its own (Contract).
    - A **network change** from `expo-network`'s `addNetworkStateListener`, a **return to the foreground** from
      React Native's `AppState` change to `active`, and the user's **reconnect now** (FR-053, offered only while
      paused) each act at once, unless live updates are stopped:
      - on a connection that looks open, the client sends `{"type":"ping"}` at once, and a missing `pong` within the
        pong limit (PAR-007) counts as a drop (decision 22);
      - on a connection that is down, the client dials at once, unless a dial is already in flight;
      - on a return to the foreground, decision 23 sets the state shown while it does so.
    - A signal does not reset the back-off. Several signals in a burst, common during a network switch, start at
      most one dial.
    - The signals are hints. `expo-network` documents that its listener fires when the network state changes and
      reports `type`, `isConnected` and `isInternetReachable`, which on iOS always equals `isConnected` (Contract);
      `AppState` reports `active`, `background` and, on iOS, `inactive` (Contract). Neither documents firing on a
      switch between Wi-Fi and mobile data, on lock, or on wake. **HYP-005**: the network listener fires on a switch
      between Wi-Fi and mobile data. With a signal, live updates are expected back within a few seconds; that is an
      expectation, not a limit. Without one, the silent-connection check and the back-off bring them back within the
      guaranteed bound of PAR-010.
    - `expo-network` is a new dependency.
22. **A silent connection is noticed by the app's own ping** (FR-045, SC-005). App code cannot see protocol pings.
    Every ping interval (PAR-006) while running in the foreground, the client sends `{"type":"ping"}`, which the
    server answers with `{"type":"pong"}` (Reported). No `pong` within the pong limit (PAR-007) counts as a drop.
    - The app's ping only tells the app that the connection is dead; it does not keep the connection alive. The
      server sends a protocol ping every 54 s and holds a 60 s read deadline that only a protocol pong moves; a text
      `{"type":"ping"}` is answered with `pong` but does not extend it (Reported). As read, a client whose
      `WebSocket` does not answer protocol pings is dropped about 60 s after its last pong, or after the connection
      starts, whatever text frames it sends.
    - **HYP-009**: React Native's `WebSocket` answers the server's protocol pings by itself, so the connection stays
      up. Until DEF-001 checks it, the design is unchanged: if it does not, the server drops the connection every
      60 s, and the app reconnects each time, showing paused only when the reconnect takes longer than the pause
      delay (PAR-008). The device check finds it as repeated reconnects.
23. **The connection follows the app, the workspace and the server** (FR-042, FR-048, FR-049, FR-052, FR-066,
    FR-076, FR-082).
    - **Background: close after a grace period.** On `background`, the client records the time, stops its pings and
      starts the grace timer of PAR-012; when it fires, the client closes the connection. `inactive` on iOS does
      nothing.
    - **Return: the wall clock decides.** On `active`, the client cancels the timer. If live updates are stopped,
      nothing is dialled. Otherwise:
      - if at least PAR-012 has passed since `background` by the wall clock, the connection counts as closed,
        whether or not the timer fired: the client closes the old socket if it is still open, drops any frame it
        still delivers, and only then dials, shown as connecting until `auth_ack` (FR-048, FR-049). Two sockets are
        never open for one workspace, so no frame from the old one reaches the consumer (FR-042 and prd-003's Key
        Entities, where one live connection serves one workspace at a time; FR-052 by analogy);
      - if the connection was closed or is down, the client dials, shown the same way;
      - if less than PAR-012 has passed and the connection looks open, the client shows **connecting**, sends the
        immediate ping of decision 21, and shows running when the `pong` arrives; that `pong` counts as the server's
        acceptance under FR-049. If no `pong` arrives within PAR-007, the client dials and the state stays
        connecting; it does not pass through paused.
    - **Why connecting on every return.** prd-003's scenario "The app comes back from the background" has no
      condition on the time away, and the app does not know that a kept connection is alive until the `pong`. The
      grace period still earns its place: a short trip costs one ping, not a redial, a new handshake and a read of
      `/api/config`.
    - **A stop outlives the background.** The background close does not end a stop of FR-050, FR-066, FR-076,
      FR-085 or FR-086,
      so a return to the foreground makes no connection attempt while stopped (SC-010).
    - **The design does not depend on the timer firing.** **HYP-010**: timers run while the app is in the
      background; no public documentation says so. Because the wall clock decides on return, a timer that does not
      run affects only battery: the connection stays open longer than PAR-012 while the system lets the app run.
    - A switch of workspace closes the connection and dials for the new identifier; frames from the old connection
      are dropped (FR-052). It ends a stop of FR-066 and not one of FR-076, FR-085 or FR-086.
    - A change of server closes it, ends every stop, and dials once a credential and a workspace for the new server
      are in place (FR-082).

### Reaching React

24. **Screens reach the client through `@effect/atom-react@4.2.1`** (FR-004, FR-006, FR-008, FR-062, FR-078 to
    FR-080). It is the published React binding for Effect's Atom modules, at the version of `effect`; its peers
    are `react >=19 <20`, `effect ^4.2.1` and `scheduler >=0.25 <0.29`, which the app's React Native release
    meets through its own `scheduler` dependency, and it imports no `react-dom` (Reported from published
    metadata). Whether it runs on that React Native release is DEF-001.
    - One `Atom.runtime` is built from the app's layer, once. A `RegistryProvider` holds the atoms.
    - A screen reads data with `useAtomValue` on an atom whose value is an `AsyncResult`: `Initial` is loading
      (FR-004); `Success` is content or, for an empty list, the empty state (FR-005); `Failure` without a previous
      success is the failure in place of the loading state (FR-006); `Failure` with `previousSuccess` keeps the
      content and shows the failure beside it (FR-062); the `waiting` flag over content is refreshing (FR-079).
    - A refresh is `useAtomRefresh`, offered by the platform's usual refresh action in every live-connection state
      (FR-078); a successful refresh replaces the content (FR-080).
    - **HYP-006**: when a screen leaves, its read atoms are disposed and disposal interrupts their requests, so no
      result or failure appears afterwards (FR-008). Interruption aborts a request in flight (Contract); whether
      React Native's `fetch` honours the abort is DEF-001. If it does not, the reply is still discarded.
    - The package is `@stability unstable`, as are the `http`, `socket` and `AsyncResult` modules. Running it on
      React Native is DEF-001; if it fails there, hooks written over `ManagedRuntime` replace it.
    - It is a new dependency, and it shapes how the feature for the data kept on the phone holds data.
25. **An action outlives the screen that started it** (FR-059, FR-060, FR-061, FR-009).
    - An action is an `Atom.fn` atom run with `useAtomSet`; its `waiting` state shows it running and blocks a
      second start (FR-059).
    - **An action atom is keyed by the action and its target**, such as "add a comment to this issue", so a screen
      that is left and opened again finds the same atom, still waiting, and cannot start the action twice.
    - **HYP-007**: an action atom kept alive, or forked into a scope the app owns (`FiberHandle`, `Effect.forkIn`),
      runs to its end after its screen leaves (FR-060). The `uninterruptible` option of `Atom.fn` is not used
      (Alternatives Considered).
    - **If HYP-007 fails**, actions run in one action service outside the binding: it forks each action into the
      app's scope through the app's runtime, keyed the same way, and the action atom only reads that service's state.
      The screen sees the same running, done and failed states.
    - An action that fails after its screen left posts a notice to one notice service, which the current screen
      shows; the notice names the action and leads back to it, with what the user entered kept (FR-061, FR-009).
26. **One set of shared components shows every state of this record** (FR-005, FR-014, FR-055, NFR-002 to
    NFR-005). They render the loading, empty, failure, end-of-list and live-connection indications from the
    client's values, so each screen shows them the same way. Every state is told in text (NFR-004). The failure
    says what failed, the next step and, where the user entered something, whether it was kept (NFR-002); a failure
    with no next step says that none applies (FR-014). Each try again and sign in again is one tap on a control no
    smaller than the platform's minimum touch target (NFR-005). A failure shows within the screen and leaves its
    ordinary way back working (FR-055). The screen reader announces a failure, a change of live-connection state
    and the end of a list when they appear, and a loading state or a user's refresh once it has lasted the
    announce delay (PAR-009) (NFR-003).

### Testing and proof

27. **Tests replace the transport, not the client** (SC-001 to SC-013).
    - A test `HttpClient` built from a plain function serves recorded or written replies with no network
      (Contract), and a fake `WebSocketConstructor` service drives the live connection (Contract). Both paths ran
      against local stubs (Observed).
    - Each failure kind of decision 11 has a test that drives it and finds the message and next step (SC-001).
      No kind is exempt. The feature-off kind is driven with a list the test supplies, holding a test-only code,
      and a 403 carrying that code. A second test drives a 403 with a code that is neither `access_not_allowed`
      nor on the app's own list, and finds "not allowed", with no next step.
    - Replies recorded from a real server, with one property added and one unknown value, decode and show
      (SC-003); the recorded live-connection ends drive decision 20 (SC-012).
    - Timing is tested against a never-answering stub for the wait limit (SC-006), and the parameters are read from
      one place so that tests and code use the same values.
    - SC-002 runs against Multica Cloud and a self-hosted server; SC-005 and SC-007 run on a device.
28. **The workspace list is the end-to-end proof, and the pattern for every resource** (SC-002). The endpoints of each other
    resource arrive with the feature that first needs them, in the same shape: a call per decision 7, a hand-written
    schema per decision 16, and a paging adapter per decision 17 where the list pages.

### Recorded server releases

29. **The client documents the Multica release in which each functionality, field or other part of the server's
    contract was introduced, and the release since which it is deprecated.** The owner has decided this much.
    Limiting it to the parts the client relies on, and to the deprecations the server marks, is proposed, as is
    everything else in this decision; removal releases need the owner's explicit approval. **This decision answers no prd-003 requirement.** Its basis is the reader's view: someone
    reading a call, a schema or a fallback can tell, where the record allows it, whether something absent is an
    old server or a defect, and when a fallback for older servers may be removed.
    - **What carries a release.** Each part of the contract the client relies on: a route, a request shape, a
      reply shape, a capability flag, a header, a failure code, a live-connection message. A field inside a shape
      carries a release of its own only when it arrived in a later release than the shape; otherwise the shape's
      release covers it. An enum value follows the same rule within the value set it belongs to, and a query or
      path parameter within the route it belongs to.
    - **What the release means.** The first tagged Multica release, `vX.Y.Z`, in which the server behaves as
      the client relies on it: it serves, sends or reads the part with the effect the client depends on. A literal
      that appears earlier, read only for another kind of caller or with no effect on the client's requests, does
      not set the release. Tags of the desktop app, `desktop-v*`, are not releases of the server (Reported, upstream `9a71bcf`). The
      release is always written with the product name, "Multica v0.13.0", so that it cannot be read as a release
      of selectrica.
    - **Confirmed and unconfirmed entries.** Upstream publishes no API changelog and marks no release in the
      server's source, so the release is recovered from the server's history (Reported, upstream `9a71bcf`). A
      first release is confirmed by the method the evidence record describes: the part's exact wire literal is
      searched for across the whole server tree of every release, the first hit is read to see that it is the
      wire use the client relies on, and the release before is read to see what an older server does instead (Reported, upstream
      `9a71bcf`). A confirmed entry reads "since Multica vX.Y.Z", with no mark. Where the method has not been
      applied, or cannot be, as for a literal built at run time, the entry records the earliest release in which
      the part is verified, as "present by Multica vX.Y.Z", marked unconfirmed, with the evidence it rests on.
      Each part of this record the evidence record lists is confirmed, the `GET /api/config` fields the client
      reads included: `issue_blockers_supported` reads "since Multica v0.13.0", the app's `ping` answered by
      `pong` "since Multica v0.2.16", and the `membership lookup failed` frame "since Multica v0.6.3".
      `X-Client-Capabilities` reads "since Multica v0.4.2", the first release that honours a token for app
      clients, the chat draft restore; the server reads the header from Multica v0.3.28, but there only for a
      daemon's token, with no effect on an app's request, so v0.3.28 does not set its release. Each token carries
      its own release when the client adds it: `stable_attachment_urls`, the second token, reads "since Multica
      v0.4.15" (Reported, upstream `9a71bcf`).
    - **Parts named in other decisions.** Each is marked by whether the client relies on it (Reported, upstream
      `9a71bcf`):
      - *Relied on:* `Retry-After` on a 429 (decision 12) reads "since Multica v0.17.0", for the general API
        limit, which applies to every route and carries `Retry-After` in whole seconds with the `X-RateLimit-*`
        headers when an operator sets a limit. Every such limit is off by default, and an unset limit sends no
        429. Before Multica v0.17.0 no limit applies to every route, and the signed-in routes that already
        refused with 429 are none the client calls. What Multica Cloud sends stays DEF-002.
      - *Context, not affecting any route the client calls:* the sign-in limits carry no entry, since the client
        calls no sign-in route. The per-address limit on sending a code, verifying a code and Google sign-in
        sends `Retry-After` from Multica v0.3.2; it needs Redis, so a self-hosted server without Redis never
        sends that 429, and its `Retry-After` is the length of the limit's window, not the time left in it. The
        refusal for too many failed code checks, from Multica v0.14.0, sends the time left; the refusal for
        asking for another code too soon sends none. If the client ever calls a sign-in route, a `Retry-After`
        that gives the window's length would make decision 12 hold the user back longer than the server
        requires (FR-083), and that conflict must be recorded then.
      - *Not relied on:* the health check paths `/healthz` and `/readyz` (decision 15) both first appear in
        Multica v0.2.16, one handler answering both, read at v0.2.15 and v0.2.16; older servers serve `/health` only.
        Noted here as the documented check; no entry in the client, since the client does not call them.
      - *Not relied on yet:* paging (decision 17) has no single server release, since each list route adopted its
        style on its own. The figures below are context, not entries: each route gets its own entry, under the rule
        for confirmed and unconfirmed entries, when a feature first calls it. The earliest found anywhere in the
        server: `limit` and `offset` in Multica
        v0.1.8; `next_cursor` in Multica v0.2.26, paired there with `has_more_before` and `has_more_after`;
        `has_more` in a reply in Multica v0.3.15. Unverified: that the CLI read `has_more` before any server
        reply carried it.
      - *Not matched:* the 403 `token scope does not allow REST API access`, with no `code`, sent from Multica
        v0.15.0 to a personal access token whose scopes do not cover REST use. The client matches nothing
        specific to it: it is told as "not allowed" under HYP-001 until DEF-002, and no row is added. Unverified:
        that a token with no scopes, every token made before Multica v0.15.0, is unaffected, and that a scoped
        token ends the live connection with the frame `invalid token`.
      - `X-Workspace-Slug` needs no entry: decision 5 already states that the client never sends it.
    - **Deprecation.** Recorded only when the server marks the part deprecated, where a mark is a deprecation
      note in the server's source, since the server publishes no other (Reported, upstream `9a71bcf`). The entry
      gives the release since which the part is deprecated and what replaces it, or "no replacement" when the
      evidence names none. The client keeps accepting a deprecated form the server sends for as long as it
      supports servers that send it. Recording a deprecation does not by itself change what the client sends: a
      deprecated form the client sends stays in use until the work that moves the client off it lands. The
      server's mark names no release (Reported, upstream `9a71bcf`), so the release is recovered from the server's
      history as for an introduction: the first release whose server holds the mark. A reworded or moved mark
      makes the true release earlier, never later, so until an earlier form is ruled out the entry reads
      "deprecated by Multica vX.Y.Z", marked unconfirmed, with its evidence, and once it is ruled out, "deprecated
      since Multica vX.Y.Z": the same rule and the same wording as an introduction. As worked examples, from the
      two marks found in the server's handlers: the `api` autopilot trigger kind, if the client relies on it,
      would read "deprecated since Multica v0.3.2", confirmed because the deprecation arrives with the
      refusal and Multica v0.3.1 still accepts the kind, replaced by `schedule` or `webhook`, and the `agents_archived` key of the runtime removal reply, if the client relies on
      it, "deprecated by Multica v0.4.17, unconfirmed", replaced by `agents_unbound`
      (Reported, upstream `9a71bcf`).
    - **Removal, pending the owner's explicit approval.** A part is removed when the server no longer serves or
      accepts it, whether or not its name is still in the server's source. A removal is recorded only while the
      client still carries the part for older servers, as a removal release in the same entry as its introduction
      and deprecation. When the client drops the part, the entry goes with it. The removal release is recovered
      as the evidence record describes: the release after the last one that holds the part's wire literal, when
      every later release lacks it; for a part still named in the source but refused, the literal scanned is the
      one that accepts it (Reported, upstream `9a71bcf`). The scan alone can miss a literal built at run time, so
      a removal found only by the scan reads "removed in Multica vX.Y.Z", marked unconfirmed, with its evidence.
      It is confirmed once the removing release is read to see the part refused or absent there, and the release
      before is read to see it still served or accepted; it then reads "removed in Multica vX.Y.Z", with no mark.
      As a worked example, if the owner approves removal releases, the `api` autopilot trigger kind, if the
      client relies on it, would also read "removed in Multica v0.3.2": Multica v0.3.1 accepts the kind and
      v0.3.2 refuses it with 400 (Reported, upstream `9a71bcf`). The client carries none of the removed parts
      found so far, so no removal entry is written today. If the
      owner declines, removal is deferred with "not recorded" as its default, and nothing else in this decision
      changes.
    - **Documentation only.** A recorded release never decides support, never gates a request, and is never
      compared with `server_version` by the client at run time. Decision 15 and FR-031 stand: support is decided
      from the server's declarations, and Multica Cloud reports no version (Observed). Until DEF-007 is decided,
      no screen, diagnostics included, shows a recorded release.
    - **Where the releases come from.** The project's evidence record, "How the Multica API works", filled from
      the server's history ahead of each feature. The document or the work that adds a part of the contract to
      the client carries its releases; a builder does not look them up. The research for each part finds its
      first release, and also searches the whole server tree for a deprecation note on it and, if the owner
      approves removal releases, for its removal. The evidence record stays the source, and the code holds the
      copy.
    - **Where the record sits.** Beside the call, schema or flag it describes, where someone reading that part
      reads it, and written so that the check below can read it without running the client. The notation is not
      settled by this record.
    - **Kept true.** An automated check enumerates each call, request or reply schema, capability flag, header,
      failure code and live-connection message the client defines, and fails when one has no recorded release. It
      passes an unconfirmed entry. It does not check that an entry names its evidence. A field, an enum value or a
      parameter that carries its own release, and the evidence an unconfirmed entry names, are checked in review,
      not by the check. The parts the client already relies on are researched and recorded before the check is
      turned on, so it never fails on a part that landed before this decision.

### Outcomes and headers for the recorded-exchange check

30. **The client's two routes have one list of the outcomes they rely on and the request headers that are
    compared** (REQ-COMPAT-005, REQ-COMPAT-008 of [adr-006](adr-006-clean-room-compatibility.md)). adr-006
    decision 13 has the feature's document list every outcome the feature relies on, failures included, the
    headers the check compares, and each outcome that is absent at the lower bound or cannot be produced at a
    bound, with a reason. For `GET /api/config` (decision 15) and `GET /api/workspaces` (decision 28), and for the
    failures of the shared mapping (decision 11), that document is this record, and the list is this decision.
    Each statement below carries its basis: **Owner decision** or **Advisor-settled, accepted by the owner** where
    it restates a rule adr-006 already settled, **Proposed, adr-006 decision N** where it rests on a decision
    adr-006 itself only proposes, and **Proposed** where this amendment proposes it. Where a fact the list needs is
    in no source this record uses, the list says **unknown**. The sources it uses are this record, adr-006 at
    `f12000a9c81484e8fd6c8974cc0451e38fbb30d6`, the range file, and the public sources S1 to S8 below, read at the
    two bound commits. For the OUT-004 row and the reading of decision 1 in Open Points it also reads adr-006 decision 1 on `main` at
    `9fa4302b700647730a3fb80a3dbb707aa8c0b5e9`. It read no upstream source code, tests or implementation notes.
    - **Public sources read for decision 30** (Proposed), each read on 2026-12-20 at both bounds, and read again on
      2026-12-21 for the OUT-004 row. S1 to S7 are
      files of `multica-ai/multica@2e230d5e40549caa4ccafa71fb444274dfaccfbd` (v0.15.0) and
      `multica-ai/multica@1d0a81802feb37dd60091fd7c365a6035c1ed99e` (v0.17.0); S8 is the CLI released at each. A fact taken from S1 to S7, public documentation, is graded Contract, as Evidence and its
      grades defines it. A fact taken from S8 is graded CLI help text: it says what one client offers, never a
      requirement, as Evidence and its grades says of the CLI. Each is cited by its ID; the line numbers are given
      as v0.15.0 / v0.17.0.
      - S1: `apps/docs/content/docs/delete-account.mdx`, the page on deleting an account.
      - S2: `apps/docs/content/docs/auth-tokens.mdx`, "Authentication and tokens".
      - S3: `apps/docs/content/docs/environment-variables.mdx`, "Environment variables".
      - S4: `apps/docs/content/docs/auth-setup.mdx`, the page on setting up sign-in.
      - S5: `SELF_HOSTING_ADVANCED.md`.
      - S6: `apps/docs/content/docs/members-roles.mdx`, the page on members and roles.
      - S7: `apps/docs/content/docs/multica-mcp.mdx`, the page on Multica MCP.
      - S8: the `multica` CLI's help text, from the published release archive for Linux at each bound, its checksum
        matched to the release's checksum list; it reports `0.15.0 (commit: 2e230d5e4)` and `0.17.0 (commit:
        1d0a81802)`.
    - **Observed, black-box** (Proposed) marks behaviour seen on 2026-12-20, or on 2026-12-21 where a row says so, on a disposable server at each bound, set up as
      adr-006 decisions 22 and 23 state, by requests sent to it, with no upstream source read. It shows what that
      server did on that day. It is not contract evidence, and no owed row rests on it alone: adr-006 decision 23
      forbids a live run as evidence for the claim. Where a row cites it, it shows that a method works, or narrows
      an unknown.
    - **What the list is for** (Owner decision, adr-006 decision 13). An exchange is stored only for an outcome
      listed here, and only the headers listed here are compared. An outcome this list names as absent at the
      lower bound or not producible at a bound is shown beside the claim wherever the claim is read. The review of
      this record accepts each reason; difficulty of triggering an outcome is not one.
    - **Each bound is a release** (Advisor-settled, accepted by the owner, adr-006 decision 13), and the range
      covers three lines (Owner decision, adr-006 decision 15).
    - **The bounds are read from the range file** (Proposed, adr-006 decision 16), `multica-releases.json`, and
      today are Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`) and Multica v0.17.0
      (`1d0a81802feb37dd60091fd7c365a6035c1ed99e`).
    - **The server at a bound is the disposable server of adr-006 decision 22**, with the settings stated there
      (Proposed, adr-006 decision 22, an amendment not yet accepted). If adr-006 decisions 22 to 24
      change, every row or bullet whose reason cites one of them is read again.
    - **The list is complete for these two routes** (Proposed). An outcome of either route, or of the shared
      mapping, that this decision does not name is not relied on, and no exchange is stored for it.
    - **What the reviewer checks before an exchange is stored** (Proposed). Credentials are not compared and
      several outcomes share one request and one schema, so the check cannot tell them apart. The reviewer of the
      change that adds a recording confirms that the stored reply shows the outcome its row names, by the
      criterion in the row's last column, before it is stored under that row.

    **Outcomes specific to each route** (Proposed, each row). Every row is owed at both bounds. A method marked
    unknown means no source this record uses names the requests; such a row is still owed (see Consequences).

    | ID | Route | Outcome | What the client does with it | How it is produced | Criterion before storing |
    |---|---|---|---|---|---|
    | OUT-001 | `GET /api/config` | `200` with the server's declarations: the `*_supported` flags, the `feature_flags` map and, when the server reports one, `server_version` | Exposes the capabilities (decision 15) and shows the reported version in diagnostics (decision 14) | A request with no other state; the route needs no credential (Contract) | A `200` that decodes with the declarations schema |
    | OUT-002 | `GET /api/workspaces` | `200` with an array of the caller's workspaces, each with the caller's role | The workspace list (decision 28), and the classifying request of decision 20 | After the four steps of adr-006 decision 23, with the sign-in token or the `mul_` token, both observed to work there (Proposed, adr-006 decision 23) | At least one entry, holding the workspace the run made |
    | OUT-003 | `GET /api/workspaces` | `200` with an empty array | The list's empty state (decision 24, FR-005) | Steps 1 and 2 of adr-006 decision 23 only, then the request with the sign-in token from step 2. The token was observed to work on this route only after a workspace existed; the empty case was not observed | An empty array |
    | OUT-004 | `GET /api/workspaces` | `200` with a guest's entry among the caller's workspaces: `context` null, `repos` empty, `settings` narrowed | One schema decodes both kinds of entry (decision 4) | **Unknown** (Proposed). Read at both bounds, v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`) and v0.17.0 (`1d0a81802feb37dd60091fd7c365a6035c1ed99e`). Four requests are needed: making a project, inviting the other account as a guest with that project, accepting the invitation, and listing. Making a project is offered by the CLI's `project create` at both bounds (CLI help text, S8) and is expected to be producible on a server under adr-006 decision 22 (Proposed); it has not been run, so its request is not observed. Inviting a guest is a role an owner or admin picks, with the projects the guest may see, documented only as a step in the web app (Contract, S6, lines 36 and 50 / 36 and 58). An invitation must be accepted to join the workspace (Contract, S4, line 169 / 171). S6 says the invitee accepts by signing in with the invited address (Contract, S6, line 40 / 40), and that the invitation link is only in the email, with no place in the product to view or copy it (Contract, S6, line 42 / 42). Observed, black-box, at both bounds, on 2026-12-20: `POST /api/workspaces/{id}/members` with `{"email","role":"guest"}` answers `400` `{"error":"a guest needs at least one project"}`, and signing in as the invitee does not accept a pending invitation. The CLI help says an invitation stays pending until the invitee accepts it (CLI help text, S8), and on 2026-12-21 a member invitation sent by the CLI answered `201` with `status` `pending` (Observed, black-box, at both bounds); neither shows whether signing in accepts. **S6 line 40 and the observation conflict:** S6 line 40 says signing in accepts, and a server under adr-006 decision 22 did not accept that way. This record follows the observation (Proposed); that choice stores no exchange and decides no method. The CLI invites only as `member` or `admin`, has no option that names a guest's projects, and has no command that accepts, lists or declines an invitation (CLI help text, S8); on 2026-12-21, `multica workspace member invite <address> --role guest` exited with an error before any request reached the server (Observed, black-box, at both bounds). With no email service the backend log carries the invitation link (Contract, S4, line 74 / 76; S3, line 24 / 24). On 2026-12-21, with `FRONTEND_ORIGIN` unset, that link started with `https://multica.ai` (Observed, black-box, at both bounds), although S3 documents the setting's default as empty (Contract, S3, line 73 / 74). The link carries only the invitation's `id`, which the invite reply already holds (Observed, black-box, at both bounds, on 2026-12-21). So the link names no missing request (Proposed). **Missing:** the field that names a guest's projects in an invitation, the request that accepts an invitation, and whether a guest's entry has the same shape at both bounds. For this row, a source this record may use means the sources decision 30 lists, S1 to S8, and none of them names the two requests. Upstream `server/`, which adr-006 decision 1 admits as evidence of paths and request shapes, is not read for this amendment. No change to adr-006 is known to give a method on its own (Proposed). A method through the web app would need each of these, none of them checked: a change to adr-006 decision 22 that runs the web app at each bound with `FRONTEND_ORIGIN` set; a permission under adr-006 decision 1 to record the web app's requests, where decision 1 as written is read as not granting it (Proposed, adr-006 decision 1), or a change to adr-006 decision 23 that lets test setup use the screens; and a web image published at both bounds | The entry for the other account's workspace has `context` null and `repos` empty |
    | OUT-005 | `GET /api/workspaces` | `200` to a credential bound to one workspace, listing only that workspace | prd-003's Edge Case on a credential limited to one workspace (decision 4) | Two workspaces, then `POST /api/tokens` with `workspace_id` for one of them. adr-006 decision 23 observed that request answering `201`, not that the server enforces the binding | Exactly one entry, the bound workspace, while the account belongs to both |

    - **Neither route has a failure of its own** (Proposed). `GET /api/config` answers only `200`, and
      `GET /api/workspaces` answers `200`, or `500` when its query fails (Reported, upstream `9a9818f`, decision
      11). That `500` gets the same kind and next step as every other 5xx, so it is a shared failure under the
      rule row OUT-022, not a route outcome.
    - **The guest's entry has no first release in this record** (Proposed). Until one is recorded, OUT-004 is owed
      at both bounds. If that release is later than the lower bound, the row moves to absent there by a further
      change to this record.
    - **A reply variant is not an outcome of its own** (Proposed). Which optional properties a `200` from a bound
      carries, such as `server_version` or a given `*_supported` flag, is recorded in that bound's exchange. The
      client also relies on the readings of a property that is absent: an absent flag counts as unsupported, and
      an absent `server_version` reads as "reports none" (decisions 14 and 15). If neither bound's reply lacks the
      property, no exchange shows that reading. It is tested with a written reply (decision 27), and named beside
      the claim as not recorded at either bound.
    - **`analytics_environment` is not read** (Proposed). The one difference adr-006 decision 24 observed between a
      test-configured and a production-configured server is that field of `GET /api/config`. The client reads
      no `analytics_environment` (decision 15), so the difference adds nothing to name beside the claim.

    **Shared failures** (Proposed, each row). Each is recorded once for the client, as adr-006 decision 13 states
    (Owner decision), and not per route. The exchange for a shared failure is a request to `GET /api/workspaces`,
    the one route the client calls today that needs a credential, unless the row says otherwise.

    | ID | Reply (decision 11 row) | Kind | At the lower bound, v0.15.0 | At the upper bound, v0.17.0 | How it is produced, or why no exchange is owed |
    |---|---|---|---|---|---|
    | OUT-006 | `401` `invalid token` | Signed out | Owed | Owed | **Method, observed, black-box, at both bounds:** a `mul_` token never issued, sent on `GET /api/workspaces`, gets `401` `{"error":"invalid token"}`; a string that is not a token and an altered sign-in token got the same reply. Decision 11's row needs no particular kind of refused token. A deleted token is not the method: revoking a token is documented only as a step in the web app's settings, with no request named (Contract, S2, lines 78 / 107), and no CLI command revokes one (CLI help text, S8), so the revoke request is unknown (Open Points of Decision 30). Criterion: a `401` whose body reads `invalid token` |
    | OUT-007 | `403` with no `code` that matches no row, told by the fallback row: `token scope does not allow REST API access` | Not allowed | Owed | Owed | A `mul_` token whose scopes do not cover REST use. Decision 29 has the reply from Multica v0.15.0 (Reported, upstream `9a71bcf`). Tokens scoped to `mcp:read`, or to `mcp:read` and `mcp:write` and bound to one workspace, cannot reach REST routes (Contract, S2, line 30 at both bounds; S7, lines 70 / 72); the documentation places their creation in the web app's settings and names no request. **Method, observed, black-box, at both bounds, and not named in the documentation:** `POST /api/tokens` with `{"name","scopes":["mcp:read"]}` answers `201`, and that token on `GET /api/workspaces` gets `403` `{"error":"token scope does not allow REST API access"}` with no `code`. `"scopes": []` is not the method: it was observed to give a token with `"scopes":["full"]`, which gets `200`. Criterion: a `403` with that sentence and no `code` |
    | OUT-008 | `503` `pat lookup unavailable` or `failed to verify account access` | Server had a problem | Owed | Owed | Stopping the database container after step 4 of adr-006 decision 23; the run owns that container (adr-006 decision 22). Observed, black-box, at both bounds: with the database stopped, the `mul_` token got `503` `{"error":"pat lookup unavailable"}` on every try, and the sign-in token got the `500` of OUT-022. `failed to verify account access` was not produced, and no public source names what triggers it. One sentence is enough for the row; if the run gets both, both are stored. The stored exchange records the action, the database stopped after step 4, and the credential sent, the `mul_` token, the one observed to get the `503` (the sign-in token got OUT-022's `500`), so the exchange can be repeated, as adr-006 decision 13 requires of a triggering action. Criterion: a `503` with one of the two sentences |
    | OUT-009 | `429`, from the general API limit | Too many requests | Absent | Not producible | Absent at the lower bound: no limit applies to a route the client calls before Multica v0.17.0 (`1d0a81802feb37dd60091fd7c365a6035c1ed99e`), the first release that has the general limit (decision 29). At v0.15.0 the environment-variables page names no general API limit, only the sign-in and invitation limits (Contract, S3, lines 178–195), which agrees with absent. At the upper bound the limit is off by default and needs an operator setting (decision 29): the `RATE_LIMIT_API_*_PER_HOUR` settings default to `0`, unlimited, and the API limiter needs `REDIS_URL`, without which it is disabled (Contract, S3, lines 194–198 and 206 at v0.17.0). adr-006 decision 22, as proposed, gives the server neither a limit nor Redis, **by choice**, and accepting this row accepts that choice. Adding the limit setting alone would not make the row producible; adr-006 decision 22 would have to add Redis too, and then the row is owed at the upper bound. At v0.17.0 the documented refusal is a `429` with `Retry-After`, the `X-RateLimit-Requests-*` headers and a body such as `{"error": "Rate limit exceeded: ...", "code": "RATELIMITED"}` (Contract, S2, lines 95–98); how decision 11 matches that `code` is an open point (Open Points of Decision 30) |
    | OUT-010 | `401` with `code` `account_deleted` | Not allowed, account deleted | Not producible | Not producible | It needs a deleted account. Deleting an account is documented at both bounds: the user deletes it from the profile settings of the web or desktop app, confirmed by a six-digit code sent by email (Contract, S1, lines 8 and 30–33). No public source names the request it uses, and the CLI has no command for it (CLI help text, S8). Its confirmation needs an emailed code, and adr-006 decision 22, as proposed, gives the server no email service, **by choice**; accepting this row accepts that choice, and a decision 22 that added a mail service would leave only the unnamed request in the way. Personal access tokens and CLI credentials are deleted with the account (Contract, S1, lines 14–15), which bears on which credential could carry `account_deleted`; this record draws no conclusion from it. Separately, the other way of reaching the state, writing the server's database, needs the server's schema, which a builder may not read (adr-006 decision 3). This reason is provisional until the review accepts it; if a way to delete an account without email is found, the row is owed |
    | OUT-011 | `403` with `code` `access_not_allowed` | Not allowed on this server | Not producible | Not producible | It needs an access allow list on the server. The setting and its reply are documented at both bounds, v0.15.0 included: with `ACCESS_ALLOWED_EMAILS` set, every authenticated API request from an account not on the list answers `403` with `code` `access_not_allowed` (Contract, S3, lines 132 / 133; S4, lines 186–189 / 188–191; S5, lines 124 / 125). adr-006 decision 22, as proposed, gives the server no such setting, **by choice**, and accepting this row accepts that choice |
    | OUT-012 | `403` for a disabled account | Not allowed, account disabled | Not recordable | Not recordable | It rests on HYP-001: the row adopts no code and no sentence, so no reply can be stored for it. Until DEF-002 records one, a disabled account's reply is told as not allowed by the fallback row. A disabled account also has the reason of OUT-010 |
    | OUT-013 | `403` for a credential that does not cover use from the app | Not allowed, credential not covering the app | Not recordable | Not recordable | It rests on HYP-001, as OUT-012 does |
    | OUT-014 | `408` | Took too long | Not recordable | Not recordable | It rests on HYP-011. A `408` from a proxy is not part of the Multica server's contract, which is all a recorded exchange proves (Proposed, adr-006 decision 8), so no exchange is owed for it, and the tests of decision 27 drive it. Whether the server itself ever answers `408` is not checked |

    - **Owed at both bounds** means an exchange from each bound is stored for the outcome. "Absent" and "not
      producible" each mean that no exchange is owed there, and the outcome is shown beside the claim with the
      reason in the row (Owner decision, adr-006 decision 13); adr-006 decision 13 calls such an outcome not
      proven at that bound. "Not recordable" means the same for a row that rests on a hypothesis not yet settled, or
      on no server reply at all: as the row stands, no reply can be stored for it. That is a category adr-006
      decision 13 does not name, and this decision adds it (Proposed).
    - **The sentences of OUT-006 and OUT-008 at the lower bound** (Proposed). `invalid token` and `pat lookup
      unavailable` were each seen at v0.15.0 and at v0.17.0 (Observed, black-box; OUT-006 and OUT-008). That
      narrows the unknown; it is not the basis of either row, which rests on decision 11 and on the exchanges once
      recorded. `failed to verify account access` was not produced, and its release stays unknown. One sentence is
      enough for OUT-008. The rule stays: a sentence the recording at a bound does not produce is reported as
      below, and if it turns out to have arrived after v0.15.0, the row reads absent at the lower bound with its
      first release, by a further change to this record, and the claim there does not cover that failure.
    - **The lower bound of OUT-010 and OUT-011** (Proposed). The HTTP reply `403` `access_not_allowed` is
      documented at v0.15.0 (OUT-011, S3, S4, S5), so OUT-011 reads not producible there. For `account_deleted`
      this record gives a release only for the live-connection frame, since Multica v0.14.1 (decision 20); S1
      documents deleting an account but not the reply, so the release of the HTTP reply is **unknown**, and decision
      29 owes one for each failure code the client relies on. If it arrived after v0.15.0, OUT-010 reads absent at
      the lower bound, with its first release, rather than not producible. No exchange is owed there in either
      case, so only the reason shown beside the claim changes.
    - **OUT-007 is the fallback row, not the HYP-001 row** (Proposed). Decision 29 matches nothing specific to the
      scope refusal, adds no row for it, and tells it as "not allowed" until DEF-002. What the client relies on
      today is the fallback row of decision 11, a `403` with no `code` that matches no other row, and this reply is
      its one known instance on these routes. OUT-013 is the row HYP-001 would give a code or a sentence to. If
      DEF-002 shows that the scope refusal is the reply OUT-013 names, OUT-013 adopts it by a further change to
      this record, and OUT-007 then needs another instance or becomes a design rule.
    - **The hypotheses** (Proposed). The rows that rest on HYP-001 (OUT-012, OUT-013) and on HYP-011 (OUT-014) are
      listed as not recordable until their hypothesis is settled, never as relied on. The DEF-002 points that bear on
      this list, other `401` sentences and the headers on a `429`, are covered by OUT-020 and OUT-009. When DEF-002
      settles one of them, the row changes by a further change to this record, as below. Settling them is outside
      this decision.
    - **How the hypotheses can be settled** (Proposed). Whether DEF-002's recorded-reply check is adr-006's
      recorded-exchange check is not stated in either record. This decision reads them as two things. The
      recorded-exchange check proves a claim from exchanges at the bounds. DEF-002 is an observation: it records a
      reply once, from any server that can reach the state, Multica Cloud included, and the recording is a fixture
      under adr-006 decision 4, which stands for no bound and is no part of the claim. So HYP-001 is settled by
      DEF-002 recording a disabled account's reply and an app-uncovered credential's reply, and HYP-011 by
      DEF-002 recording whether the server answers `408`. Neither waits on the rows above being owed. Who supplies
      the account and the server for DEF-002 stays the owner's open decision (Deferred).
    - **`missing authorization` is not relied on** (Proposed). Decision 5 sends a credential on every request, so
      the client never sends `GET /api/workspaces` without one. That sentence gets the same kind and next step as
      OUT-006, and no exchange is owed for it.

    **Failures that no route the client calls today can return** (Proposed, each row). No exchange is owed for
    these while the client calls only these two routes. They are rows of the shared mapping, which adr-006 decision
    13 has recorded once for the client (Owner decision), so this record holds them: when the first route that can
    return one lands, this record makes that row owed, by a change to decision 30 (Proposed).

    | ID | Reply (decision 11 row) | Why neither route returns it |
    |---|---|---|
    | OUT-015 | `404` | Neither route takes an identifier or a workspace. Both routes answered at both bounds: `GET /api/config` in the comparison of adr-006 decision 24, and `GET /api/workspaces` in adr-006 decision 23 (Observed there). That is evidence the routes exist at the bounds, not a compatibility claim, which adr-006 decision 23 forbids a live run to be. The route-arrival entries adr-006 decision 9 asks for are not recorded (Open Points of Decision 30) |
    | OUT-016 | `400`, `409`, `422` and other 4xx, told as not accepted | Neither route takes a body or a parameter to refuse |
    | OUT-017 | `409` to a request carrying an `Idempotency-Key` | Neither route is a keyed change |
    | OUT-018 | `403` with a `code` on the feature-off list | The list starts empty, and neither route can return a feature-off code (Reported, upstream `9a9818f`, decision 11) |

    **Rows with no server reply to store** (Proposed, each row). Each is driven by a test with no network
    (decision 27), and is named beside the claim as not recordable at either bound. Of these rows only
    OUT-022 can ever have an exchange stored, as its row says.

    | ID | Reply (decision 11 row) | Why no exchange is owed |
    |---|---|---|
    | OUT-019 | No reply, or no reply within a limit | No reply comes back, so there is nothing to store |
    | OUT-020 | Any other `401`, including one with a body that cannot be read | The case is a proxy's reply, which is not part of the Multica server's contract (Proposed, adr-006 decision 8). Whether the server itself sends other `401` sentences is DEF-002 |
    | OUT-021 | A proxy's page with a 5xx status | A proxy's reply is not part of the Multica server's contract (Proposed, adr-006 decision 8) |
    | OUT-022 | Any other 5xx | The one other 5xx known on these routes is the `500` of a failed query on `GET /api/workspaces`. It is never owed: the server sends it only when the query fails after the credential checks have passed, and no setting of adr-006 decision 22 or step of the run separates the two. If OUT-008's run at a bound gets this `500`, it is stored for OUT-022 at that bound only, and shown in the claim as proven there. OUT-008 is still owed at that bound: a bound that gave the `500` and no `503` has not produced OUT-008, which is then reported as below |
    | OUT-023 | A `2xx` whose body does not decode | A server at a bound sends the reply the client is built to decode. A reply that does not decode is what the check would find, not an outcome to store |

    **Compared request headers** (Proposed, each row). These are the headers the check compares, on both routes.
    "Absent" means that the check fails when the request the client builds carries the header.

    | ID | Header | Compared | What the check expects | From |
    |---|---|---|---|---|
    | HDR-001 | `X-Client-Platform` | Yes | `mobile` | Decision 3 |
    | HDR-002 | `X-Client-OS` | Yes | The value stored with the exchange, `ios` or `android` | Decision 3 |
    | HDR-003 | `X-Client-Capabilities` | Yes | Absent while the list is empty, which it is today. Once a feature adds a token, the value the client builds from its list, matched in full | Decision 4 |
    | HDR-004 | `X-Workspace-ID` | Yes | Absent, with or without a chosen workspace | Decision 5, and the rule below |
    | HDR-005 | `X-Workspace-Slug` | Yes | Absent: the client never sends it | Decision 5 |
    | HDR-006 | `Idempotency-Key` | Yes | Absent: both routes only read | Decisions 8 and 9 |
    | HDR-007 | `traceparent`, `b3` | Yes | Absent: trace propagation is off | Decision 2 |

    - **Neither route carries the workspace header** (Proposed). Decision 5 says a request inside a workspace
      names it by `X-Workspace-ID`; it does not say how the transport decides. This decision adds the rule:
      neither `GET /api/config` nor `GET /api/workspaces` ever carries `X-Workspace-ID`, even while a workspace is
      chosen, the classifying request of decision 20 included. A transport that adds the header whenever a workspace
      is chosen breaks this rule.
    - **The excluded kinds are not on this list** (Owner decision, adr-006 decision 13). The headers adr-006
      decision 13 excludes by name are not compared, and this list names none of them.
    - **A header the list does not name is not compared** (Owner decision, adr-006 decision 13), whatever its
      value, including one the platform's `fetch` adds by itself.
    - **Adding a capability token fails the request part on purpose** (Proposed). When HDR-003 changes from absent
      to a value, every exchange for both routes no longer matches until it is recorded again from a server. That
      is intended: the token can change the form of the reply.
    - **Query and body** (Proposed). Neither route takes a query parameter, so the check expects none. Neither
      route sends a body, so no varying field is named, and the list is complete for the check.

    - **An outcome found not producible while recording** (Proposed). The work that records the exchanges
      reports it with what was tried. It enters this list only by a further change to this record, reviewed like
      this one, and never in the change that adds the recordings. Until then the outcome stays owed, and the
      claim for these routes is not met at that bound.
    - **When a bound moves** (Proposed). An outcome listed as absent at the lower bound becomes owed there once
      the lower bound reaches its first release, unless another reason in its row still holds. OUT-009 keeps its
      operator-setting reason at every bound until adr-006 decision 22 gives the server that setting.

### Parameters

Every number of this design is a named parameter, set in one place. None has a source beyond its rationale; each
is a starting value, to be tuned on a device.

| ID | Parameter | Value | Rationale | Requirement |
|---|---|---|---|---|
| PAR-001 | Wait limit: the whole call, repeats included | 30 s | The CLI's default (Observed). The server sets no read or write limit of its own (Reported). A request with no repeat has this as its one attempt | FR-007, NFR-001, SC-006 |
| PAR-002 | Attempt limit: one attempt of a repeat-safe request, to its response headers | 9 s | Three attempts and both delays at their longest fit inside PAR-001: 3 × 9 + (0.5 + 1) × 1.2 = 28.8 s | FR-007, FR-011 |
| PAR-003 | Repeats of a repeat-safe request | At most 2, after 0.5 s then 1 s, with jitter | Fits inside PAR-001. A 429 is never repeated | FR-011, FR-069 |
| PAR-004 | Connect limit: dial through `auth_ack` | 8 s | Keeps PAR-010 for a first dial that succeeds. The server's 10 s deadline for the first frame (Reported) binds how soon the app sends that frame, which it sends on open, so PAR-004 need not equal it | FR-049, SC-005 |
| PAR-005 | Live back-off | 1 s, doubling to a cap of 30 s, with jitter, no attempt limit, reset by `auth_ack` | A device signal acts at once (decision 21) | FR-045 |
| PAR-006 | Ping interval, foreground only | 15 s | With PAR-007, notices a dead connection within 20 s, so PAR-010 holds with no signal | FR-045, SC-005 |
| PAR-007 | Pong limit | 5 s | A pong missing for 5 s means a dead path | FR-045, SC-005 |
| PAR-008 | Pause delay before "paused" shows | 2 s | Long enough for one reconnect on a network switch | FR-068, FR-043 |
| PAR-009 | Announce delay for a loading state or a refresh | 1 s | prd-003 uses one phrase, "short delay", for this and PAR-008; they are separate | NFR-003 |
| PAR-010 | Live updates resume, from a working connection: the guaranteed bound, with no device signal | 30 s | Counted, as SC-005 counts, from the moment the phone has a working connection again, and holding when the first dial succeeds: 15 + 5 to notice the drop, 1.2 s of back-off with jitter, then up to 8 s to connect, 29.2 s. A return after a minute in the background, SC-005's second case, takes the wall-clock path of decision 23: the client dials at once and shows running within 8 s (PAR-004) once the dial succeeds. A return within PAR-012 through the immediate ping that gets no `pong`: 5 + 1.2 + 8 = 14.2 s. A first dial that fails means the server did not accept the connection in time; the back-off continues, and no limit bounds that. With a signal, a few seconds are expected; that is not a second limit | SC-005 |
| PAR-011 | Live buffer high-water mark | **Pending** (DEF-006): set by the first build that adds the live connection, from the size of the frames it records | No source states the frame sizes | FR-045 |
| PAR-012 | Grace period in the background before the connection closes | 30 s | A picker, a share sheet or a browser sign-in costs one ping, not a redial; a longer stay costs what closing costs | FR-042, FR-048 |
| PAR-013 | Consecutive ends before `auth_ack` that trigger a classifying request | 3, then at every third after | At the back-off cap, one extra request about every 90 s, and only while the connection keeps failing | FR-050, FR-076, SC-009 |

**Jitter**, for PAR-003 and PAR-005: each delay is the base value multiplied by a factor drawn uniformly between
0.8 and 1.2. Doubling applies to the base value, not to the jittered one, and the cap applies after the jitter, so
no back-off delay exceeds 30 s. *Author's detail, not among the settled answers.*

## Consequences

- **Every screen inherits one behaviour.** A failure is told once, by one mapping, with one set of components;
  a screen that shows a status code or the server's wording is a defect in the shared step, not in the screen.
- **The app has one limit on the user's wait.** A change that is not repeated has one attempt of up to PAR-001; a
  repeat-safe request has up to three attempts of PAR-002 inside it.
- **The client repeats less than `retryTransient` would.** A change on a route without idempotency is never
  repeated by itself, and a 429 never is; the user taps try again instead.
- **An edit after an unknown outcome costs a check.** Where the route offers a lookup by key, the app asks it;
  elsewhere the user is told to check whether the first attempt was saved.
- **Known limit: a deleted comment's 409.** A keyed comment that was made and then deleted answers 409, which is
  told as an unknown outcome; the "may not have been saved" message is slightly wrong there, and try again meets
  the same 409.
- **The failure table rests on the server's source, not a promise.** The server publishes no general error format
  and no compatibility promise (Contract), so a server update can change a sentence the mapping reads. A changed
  sentence degrades to the status class of decision 11, never to a status code on screen, and the recorded-reply
  check is where the change shows.
- **Live updates come back within 30 s with no signal at all, once the first dial succeeds.** After a running connection drops, the first delay
  is PAR-005's 1 s, since the back-off resets on `auth_ack`. The cost is an app ping every 15 s while in the
  foreground.
- **Known limit until the device check: a lost "not available in this workspace" frame.** If such frames are
  lost on React Native, a guest's live updates reconnect at the 30 s cap instead of stopping, until DEF-001 runs.
- **Known limit until the device check or the recorded-reply check: a lost "account disabled" frame.** If such
  frames are lost on React Native, a disabled account's live updates reconnect at the 30 s cap instead of
  stopping, until DEF-001 shows that frames are not lost or DEF-002 records the disabled-account reply. A received
  frame stops them through decision 20's table, so the limit holds only when both the frame is lost and the reply
  is not yet recorded.
- **Every return from the background shows connecting, then running.** A short trip costs one ping; after more
  than PAR-012, the return costs a redial, and the feature for the data kept on the phone decides what is refreshed
  then. Either way the screen reader makes two announcements per return, "connecting" then "running" (NFR-003). If
  they prove a nuisance on a device, the remedy is a change to prd-003's scenario, not to this record.
- **Known limit: an authenticating proxy loops the sign-in prompt.** A self-hosted server behind a proxy that asks
  for its own credentials (`WWW-Authenticate: Basic`) answers 401 with a body that cannot be read, which decision 11
  tells as signed out. After each sign-in, the failed reads run again (decision 13) and meet a fresh 401 for the new
  credential, so the prompt returns; the user leaves the loop only by dismissing it. DEF-002 does not cover
  proxies.
- **Two new dependencies**, `expo-network` and `@effect/atom-react`, both kept on the versions of the Expo SDK and
  of `effect`. The second is `@stability unstable` and shapes how data is held; its fallback is hooks over
  `ManagedRuntime`.
- **Every API this design uses from `http`, `socket` and Atom is `@stability unstable`.** An `effect` release can
  change them; the shared steps of decisions 7, 11, 18 and 24 are where such a change lands.
- **A guest's live updates stay stopped.** The server gives one reason for a guest, a non-member and a missing
  workspace (prd-003 FR-066), so a guest sees the stopped state for as long as they use that workspace, with text
  that says screens update when opened or refreshed.
- **A credential limited to another workspace asks the user to sign in again on the live connection**, which does
  not help; this is prd-003's known limit, and the feature for choosing the workspace can prevent it.
- **"Feature turned off" is not shown until a feature-off code is listed.** If the owner accepts the proposal
  that the list starts empty (decision 11), FR-020's message cannot be reached until a later route adds a code,
  as FR-019's "which of these applies" cannot under HYP-001. The list grows with the routes: a route whose work
  does not add its feature-off codes tells a feature turned off as "not allowed", with the same next step, none.
- **Known limit: a feature-off 403 with no code is told as "not allowed".** Decision 11 matches feature-off
  403s by `code` only, so such a reply gets "not allowed", next step none, and FR-020 is unmet for it. This is
  the existing default for a 403 with no code that matches no row (DEF-002), so no reading changes. Two such
  replies are reported, on no route of this record (Reported, upstream `9a9818f`); the work that adds a route
  records any it finds, and any feature-off reply on another status, and raises it with the owner.
- **The X-Client-Capabilities list grows with the features.** A feature that relies on a newer reply form must add
  its token, or the server keeps sending the older form.
- **Each part of the contract costs a read of the server's history before it lands.** The evidence record carries
  the release; the work that adds the part waits for it, but not for its confirmation, since an unconfirmed entry
  passes the check.
- **An absent part becomes readable, within limits.** On a server at or past the recorded release, an absent part
  is a defect, or, if the owner approves removal releases, a removal at or past its removal release. Below a
  confirmed release it is an old server. Below an unconfirmed release it is undetermined, since the true first
  release may be earlier. On Multica Cloud, which reports no version, or on a self-hosted server older than Multica v0.4.2, which
  reports none either (Reported, upstream `9a71bcf`), the record cannot place an absence.
- **Known limit: the live connection on an older self-hosted server.** Each live-connection part carries its
  release under decision 29, and the rules of decisions 20 to 23 are unchanged for a server older than it. What
  the user gets there, read from those rules and from what an older server does (Reported, upstream `9a71bcf`),
  not observed:

  | Server | What the user gets |
  |---|---|
  | Older than Multica v0.1.28 | The dial is refused before the connection opens, with no frame: paused, reconnecting without end. Ordinary requests work |
  | Older than Multica v0.2.16 | The connection authenticates, but no `pong` ever arrives, so the app's own ping declares it dead and redials, again and again. The server's protocol-level control pings, since Multica v0.1.35, are not the app's `ping`: the connection stays alive at protocol level, but the app's own ping still gets no `pong` |
  | Older than Multica v0.6.3 | A passing failure of the server's membership lookup arrives as `not a member of this workspace` and stops live updates until the app starts or the workspace is chosen again (FR-066) |

  No minimum server version is set: the client cannot tell these servers apart without deciding support from the
  version, against FR-031 and the alternative rejected above. Whether prd-003 names an oldest release is open
  (DEF-008).
- **The client's compatibility claim covers fewer failures than its mapping handles** (decision 30, Proposed). At both bounds it
  covers the two routes' replies and three shared failures: a refused credential, a `403` with no code and a
  failed lookup. A refusal for too many requests, a deleted account, an account not allowed on the server, the
  replies that rest on HYP-001 and HYP-011, and the rules over no reply are shown beside the claim as not proven
  or not recordable.
  Their behaviour still has its tests with no network (decision 27); what is missing is a reply recorded from a
  server at a bound.
- **A method that fails holds the first release behind a change to this record** (decision 30, Proposed). Three
  of the eight owed outcomes rest on a method nobody has observed: OUT-003 and OUT-005, and OUT-004, whose method
  is unknown. The methods of OUT-006, OUT-007 and OUT-008 were observed, black-box, at both bounds, which shows only that
  they worked on that day. Each one that cannot be recorded stays owed until a further reviewed change
  to this record names it not producible or absent. Until then the claim is not met at that bound, and under
  adr-006 decision 13 no build on a semver tag that carries the client's routes is published. Accepting decision
  30 accepts that the first release can wait on such a change and on the owner's review of it. OUT-004 holds
  the first release until, at each bound, either its exchange is recorded, or LNSD has merged a change to this
  record that reads it absent or not producible there with a reason. Accepting a method alone does not end the
  hold. The counts in this entry, three of eight, hold on that same condition.
- **The list changes only by a change to this record** (decision 30, Proposed). A capability token, a new route or a settled hypothesis
  changes decision 30 first, and the recordings follow it.
- **A recorded release can be wrong without changing what the user sees.** It decides nothing, so an error in it
  misleads a reader, not a screen, and the unconfirmed entries say where it may be wrong.

## Deferred

Each item below is open until its check runs. This record does not wait for it; the behaviour stated is what holds
until then. Whether a test account or a self-hosted test server is supplied for these checks is the owner's
decision, and is open.

| ID | What is open | Check | Requirements | Behaviour until the check runs |
|---|---|---|---|---|
| DEF-001 | On React Native: `fetch` honouring an abort; the frame-then-drop order on `WebSocket` (HYP-004); its answer to the server's protocol pings (HYP-009); timers in the background (HYP-010); what the app receives on wake; `@effect/atom-react` running | On a device, in the first build: repeat the abort, frame-then-drop and binding experiments; hold a connection idle for more than 60 s and count reconnects; background the app past PAR-012 and watch for the close, which only battery depends on; measure SC-005 after a network switch and a minute in the background | FR-004, FR-006, FR-008, FR-045, FR-048, FR-050, FR-051, FR-059 to FR-062, FR-065, FR-066, FR-076, FR-077, FR-078 to FR-080, SC-005, SC-009, SC-010 | An unaborted reply is discarded. A lost error frame is caught by the classifying request of decision 20, except two, which reconnect at the back-off cap: a lost FR-066 frame, and a lost FR-076 frame until DEF-002 records the disabled-account reply. Unanswered protocol pings show as repeated reconnects. A timer that does not run costs battery only, since the wall clock decides on return. After a wake with the app in the foreground, a dead connection is found by decision 22's ping within PAR-006 plus PAR-007; a wake that returns the app through `AppState` follows decision 23. A failed binding is replaced by hooks over `ManagedRuntime` |
| DEF-002 | Replies to a signed-in user, the 403 discriminators of HYP-001, other 401 sentences, a 4xx after an applied change (HYP-008), whether the server answers 408 (HYP-011), and Cloud's rate-limit headers, recorded live | The recorded-reply check of the build, read as decision 30 proposes (Proposed): a one-off observation from any server that can reach the state, Multica Cloud included, kept as a fixture under adr-006 decision 4; it stands for no bound and is no part of adr-006's recorded-exchange check | FR-010, FR-016 to FR-025, FR-033, FR-034, FR-057, FR-058, FR-076, SC-003, SC-012 | Unknown properties are dropped; a 403 with an unrecognised `code`, or with none, that matches no row is "not allowed"; any other 401 is signed out; any 4xx other than a keyed 409 or a 408 is a known refusal; a 408 on a change is an unknown outcome; a 429 without `Retry-After` gives no time |
| DEF-003 | `GET /api/config` from a default self-hosted build, live | The same check against a self-hosted server | FR-003, FR-029, NFR-006, SC-002 | Every absent flag is unsupported |
| DEF-004 | The frame for a malformed workspace identifier after a valid token | The recorded-reply check of the build (DEF-002) dials once with a malformed identifier and records the frame. Until then it is an accepted assumption: the app dials only with an identifier from the workspace list, so the case should not arise | FR-077 | An unrecognised reason pauses and reconnects |
| DEF-005 | The comment lookup by key, `GET /api/issues/{id}/comments/idempotent`: whether it exists, its replies, and whether it applies the same issue, parent and type fingerprint as the key check | A read of the server's contract by the Researcher, before the feature for comments is built | FR-057, FR-058 | Comment creation counts as offering no lookup; an edit after an unknown outcome gets the check-first warning (FR-058) |
| DEF-006 | The live buffer high-water mark (PAR-011) | The first build's device run, which records the size of the frames it receives and sets the value from them | FR-045 | With no value, the socket buffers without limit on a runtime that cannot pause it; the build must not ship with no value |
| DEF-007 | Whether a recorded release (decision 29) is shown to the user, as in "needs Multica v0.13.0 or later" where the app says a server is too old | The owner's decision; showing it needs a requirement of its own in prd-003 | None; FR-031 stands | No screen shows a recorded release |
| DEF-008 | The oldest self-hosted release NFR-006 holds against. NFR-006 names none. On a server older than Multica v0.2.16, FR-045 and SC-005 cannot be met; on a server older than Multica v0.6.3, a passing membership failure stops live updates where FR-065 asks for paused with reconnecting (Consequences, the live connection on an older self-hosted server). Combined with DEF-007's default and no minimum server version, a user on a server older than Multica v0.2.16 sees "Paused, no reason" with no way out, and no screen tells them that upgrading the server would fix it; on Multica v0.2.16 to v0.6.2, a passing membership failure shows "live updates are not available to you in this workspace", and recovery needs an app restart or a new workspace choice, which nothing points them to | The owner's decision; naming one needs a change to prd-003 | NFR-006, FR-045, FR-065, SC-005 | No oldest release; the older servers are a known limit, and no minimum server version is set |

## Open Points of Decision 30

Each is open until the owner or the review settles it. Decision 30 does not choose for them.

- **The two-way citation.** The corpus rule for cross-references has a document name what it builds on, and none of
  those name it back (`docs/__meta__/arch.md`, Cross-References). Decision 30 must name adr-006, since adr-006
  decision 13 makes this record the document that holds the list. adr-006, at
  `f12000a9c81484e8fd6c8974cc0451e38fbb30d6`, already names this record in seven places: its Context, twice (the
  proposed records it must fit); decision 9 ("adr-004 (proposed)", on the failure class of a 404); decision 13 ("the
  client's one shared mapping (adr-004, proposed)"); Consequences (support decided from declarations, as adr-004
  proposes); Alternatives Considered (the minimum server version adr-004 rejects); Follow-ups, not decisions of this
  record (adr-004 decision 16); and References. Two ways out, and the choice is the owner's:
  - *(a) A recorded exception, in this record's amendment callout.* Nothing outside this record changes, and decision
    30 can merge as it is. The corpus keeps one pair of records that name each other, against its own rule, and a
    reviewer of either record has to know the exception is deliberate. A later change to either record that relies
    on the other's wording has no rule telling which one leads.
  - *(b) A separate change to adr-006*, which removes every one of those seven names: it drops this record from its
    References, and rewrites each of the six places in its text in terms of the behaviour it describes, such as "the
    client's shared mapping" in decisions 9 and 13, with no name of this record. Leaving any one of them keeps the
    cycle. The direction is restored, with this
    record building on adr-006. That change edits text in adr-006 decision 13 that is marked Owner decision, so the
    owner reviews it as its own change. If it is to land first, decision 30 waits for it; if after, the corpus
    breaks the rule between the two merges.
- **The route-arrival entries of adr-006 decision 9.** Decision 9 has each feature's document record when each
  route it uses arrived: "at or before" the lower bound, or its first release, found by searching the route's wire
  literal in the server tree. This record does not record that for `GET /api/config` or `GET /api/workspaces`.
  Decision 30 cites only that both routes answered at both bounds (OUT-015). Recording the entries needs the search
  decision 9 names, which was not run for this amendment. The entries are still owed under decision 9, and this
  amendment does not record them.
- **What the public sources leave open.** The documentation and CLI help S1 to S8 were read at both bound commits
  for decision 30. These remain open, and each needs a public source that names it, or the request recorded while
  the web app is used as a user in a browser, or upstream `server/` (adr-006 decision 1), not read for this
  record. Whether adr-006 decision 1 grants a request recorded in a browser is open: this record
  reads decision 1 as written, which defines observing the web app as a user as what the screen shows, as not
  granting it (Proposed, adr-006 decision 1); adr-006 itself only proposes the definition this reading rests on.
  The same reading holds for the OUT-006 and OUT-010 items:
  - the request that revokes or deletes a token, which a deleted-token method for OUT-006 would need, and the
    request that deletes an account (OUT-010);
  - the field that names a guest's projects and the request that accepts an invitation (OUT-004). The request that
    makes a project is not unknown in the same way: `project create` offers the step at both bounds (S8), and its
    request can be observed by running it (Proposed), which has not been done;
  - what triggers `failed to verify account access` (OUT-008);
  - the release of the HTTP reply with `code` `account_deleted` (OUT-010), which decision 29 owes;
  - the release of the sentences `invalid token` (OUT-006) and `pat lookup unavailable` (OUT-008), which decision
    29 owes. The black-box observation shows only that both exist at v0.15.0; decision 29 recovers a first release
    by its own method, which has not been applied to them.
- **How a coded `429` is matched under decision 11, step 2.** At v0.17.0 the general limit's refusal carries `code`
  `RATELIMITED` (OUT-009, S2). Step 2 lets a `code` decide, matched only against the rows of its own status, and
  otherwise lets the status decide. No `429` row names a code. This amendment's proposed reading (Proposed), which
  decision 11's wording does not settle, is that a coded `429` reaches the `429` row: "too many requests", with the
  wait from `Retry-After` under decision 12. Three reasons:
  - step 4 covers only a status the table does not name, and the table names `429`;
  - the `429` row has no code condition, so it is the one row of that status a coded `429` can reach;
  - the one coded case decision 11 spells out works the same way: an unrecognised code on a `403` goes to "Any
    other 403", a row of the same status.

  Changing decision 11 is outside this amendment, and the owner may still wish to state the rule there. No exchange
  is owed for OUT-009, so no row changes today; the rule decides what the client shows once a server has the limit
  on.
- **The unknown method.** OUT-004 is owed with no complete method (Consequences). Its row names what is missing:
  the field that names a guest's projects, the request that accepts an invitation, and whether the entry has the
  same shape at both bounds. Decision 30 reads only S1 to S8; upstream `server/`, which adr-006 decision 1 admits
  as evidence of paths and request shapes, is not read for this amendment. No change to adr-006 is known to give a
  method on its own (Proposed).

## Hypotheses to Confirm

Each is a design point that rests on an inference. A review may challenge any of them; each names what settles it.

| ID | Hypothesis | Rests on | Settled by |
|---|---|---|---|
| HYP-001 | The 403s for a disabled account, an app-uncovered credential and a role refusal can be told apart by `code` or sentence | Decision 11, FR-019 | The recorded-reply check (DEF-002), read as decision 30 proposes (Proposed) |
| HYP-002 | `effect@4.2.1`'s `Schema` has no built-in tolerant array decode, so per-item decoding is the project's | Decision 16 | The builder of the first resource, the workspace list: a read of `Schema`'s declarations or a small probe, before its schema lands |
| HYP-003 | `Stream.paginate` cannot hold list state across a failed part | Decision 17 | The builder of the first paged list: a probe of a failing page, before its adapter lands |
| HYP-004 | React Native's `WebSocket` delivers the last frame before reporting an abrupt drop | Decision 20; FR-050, FR-051, FR-065, FR-066, FR-076 | DEF-001 |
| HYP-005 | `expo-network`'s listener fires on a switch between Wi-Fi and mobile data | Decision 21; the expected time of SC-005, not its bound | DEF-001 |
| HYP-006 | Disposing a read atom when its screen leaves interrupts its request | Decision 24, FR-008 | The first build: a read of `@effect/atom-react`'s declarations before the first screen lands, then DEF-001. If false, the screen interrupts its reads itself when it leaves, through the same hooks; failing that, hooks over `ManagedRuntime` replace the binding (decision 24) |
| HYP-007 | A kept-alive action atom, or an action forked into an app scope, runs to its end after its screen leaves | Decision 25, FR-060 | The build that adds the first action: a read of `@effect/atom-react`'s declarations and a test, before that action lands. If false, the action service of decision 25 |
| HYP-008 | No route answers a 4xx after applying a change, other than a 409 to a keyed request and a 408 | Decision 9, FR-010 | The recorded-reply check (DEF-002) |
| HYP-009 | React Native's `WebSocket` answers the server's protocol pings by itself | Decision 22, FR-045 | DEF-001 |
| HYP-010 | Timers run while the app is in the background, so the grace period closes the connection; only battery depends on it | Decision 23 | DEF-001 |
| HYP-011 | A proxy may answer 408 after passing a request on, so a 408 on a change leaves its outcome unknown; whether the Multica server answers 408 is not checked | Decisions 9 and 11, FR-010 | The recorded-reply check (DEF-002), read as decision 30 proposes (Proposed), for the server; for proxies, an accepted assumption with no check |

## Requirement Coverage

Every requirement of [prd-003](prd-003-server-connection.md) and the decision that meets it.

| Requirement | Decision | Requirement | Decision |
|---|---|---|---|
| FR-001 | 1 | FR-036 to FR-041 | 17 |
| FR-002 | 1, 5 | FR-033 | 4, 16 |
| FR-071 | 6 | FR-084 | 17 |
| FR-003 | 14, 15 | FR-042 | 18, 19, 23, PAR-012 |
| FR-004, FR-006 | 24 | FR-043, FR-046, FR-067, FR-068 | 19, PAR-008 |
| FR-005 | 24, 26 | FR-044 | 19 |
| FR-007 | 8, 11, PAR-001 | FR-045 | 20, 21, 22, PAR-005 to PAR-007 (HYP-009) |
| FR-008 | 24 (HYP-006, DEF-001) | FR-047 | 21 (HYP-005), 22, PAR-006, PAR-007, PAR-010 |
| FR-060 | 25 (HYP-007) | FR-048 | 21, 23, PAR-012 (DEF-001) |
| FR-061 | 25 | FR-049 | 18, 19, 23, PAR-004 |
| FR-062, FR-078 to FR-080 | 24 | FR-050 | 13, 20, PAR-013 (HYP-004) |
| FR-083 | 12 | FR-051 | 20 (HYP-004) |
| FR-009 | 9, 13, 25 | FR-065, FR-066 | 20 (HYP-004) |
| FR-010 | 9 (HYP-008, HYP-011) | FR-076 | 20, PAR-013 (HYP-004, HYP-001, DEF-002) |
| | | FR-085, FR-086 | 20, PAR-013 (HYP-004) |
| FR-057, FR-058 | 9 (HYP-011), DEF-005 | FR-077 | 20 |
| FR-011 | 8, PAR-002, PAR-003 | FR-082 | 6, 23 |
| FR-059 | 10, 25 | FR-052 | 18, 23 |
| FR-012, FR-013 | 7, 11, 26 | FR-053 | 21 |
| FR-014, FR-056 | 11, 26 | NFR-001 | 8, PAR-001 |
| FR-054 | 14 | | |
| FR-072 | 14 | NFR-002, NFR-004, NFR-005 | 26 |
| FR-055 | 26 | NFR-003 | 26, PAR-009 |
| FR-015 to FR-018, FR-021, FR-022, FR-026, FR-027 | 11 | NFR-006 | 1, 2, DEF-003, DEF-008 |
| FR-019 | 11 (HYP-001, DEF-002) | SC-001, SC-003, SC-006, SC-012 | 27 |
| FR-020 | 11 (feature-off list; its empty start is the owner's pending choice) | | |
| FR-016, FR-073, FR-074 | 13 | SC-002 | 4, 27, 28, DEF-003 |
| FR-023 to FR-025, FR-069, FR-070 | 12 | SC-004 | 15, 27 |
| FR-028 to FR-032, FR-063, FR-064, FR-081 | 15 | SC-005 | 21, 22, 23, PAR-004, PAR-010, DEF-001 |
| FR-034, FR-035 | 16 | SC-007 | 26, 27 |
| Edge Cases | 4, 5, 18 | Not a requirement | 3 (operator's view) |
| | | SC-008 | 17, 27 |
| | | SC-009 | 13, 20, 27, PAR-013 |
| | | SC-010 | 20, 23, 27 |
| | | SC-011 | 24, 27 |
| | | SC-013 | 12, 15, 17, 23, 27 |

Decision 30 answers no requirement of prd-003; it is the list adr-006 decision 13 asks of this record
(REQ-COMPAT-005, REQ-COMPAT-008).

Decision 29 answers no requirement of prd-003; its basis is the reader's view. It cites FR-031 only to keep it
from deciding support, and FR-083 only as a conflict to record if the client ever calls a sign-in route.

## Checklist

- [ ] Every request goes to the one server address of the server service, and none carries `traceparent` or `b3`
- [ ] Every request carries the three `X-Client-*` identity headers with `mobile` as the platform, and a workspace
  request names its workspace by `X-Workspace-ID` only
- [ ] Every call decodes its reply with a hand-written `Schema` and passes every failure through the one shared
  mapping; no status code, server wording or reply content reaches a screen
- [ ] The wait limit bounds the whole call, repeats, body read and decode included; the attempt limit applies only
  to repeat-safe requests; nothing inside a call is uninterruptible
- [ ] Only repeat-safe requests are repeated, never after a 429; an `Idempotency-Key` is bound to one payload,
  reused only for that payload, and replaced after a known refusal or an edit
- [ ] A refused-credential signal stamped with a credential that is no longer current raises no prompt
- [ ] A 403 whose `code` is neither `access_not_allowed` nor on the feature-off list is told as not allowed, with
  no next step; the feature-off list is read from one place, and a test can supply its own
- [ ] The work that adds a route names every feature-off 403 the route can return, or "none", with the server
  source revision it was read at, gives each reply's `code` or says it carries none, and adds only the coded 403
  replies to the feature-off list; a feature-off 403 with no code, or a feature-off reply on another status, is
  recorded in the issue for that work and raised with the owner
- [ ] A feature whose capability flag is false or absent is refused before any request is sent; `server_version`
  decides nothing
- [ ] Every value set a screen shows is decoded as an open union, and list items are decoded one by one
- [ ] Every long list pages through the one paging interface, with list state outside any stream and items unique
  by identifier
- [ ] The live connection dials by `workspace_id`, authenticates with the first frame, is running only after
  `auth_ack`, classifies each end by the table of decision 20, and makes no connection attempt while stopped
- [ ] A device signal pings an open-looking connection, dials a down one only when no dial is in flight, and does
  not reset the back-off
- [ ] An action atom is keyed by its action and target
- [ ] Every number of the design is read from the parameters set in one place
- [ ] Each part of the server's contract the client relies on carries a recorded Multica release, written with
  the product name; a field, an enum value or a parameter carries its own only when it arrived later than the
  shape, value set or route it belongs to; an entry reads "since" a confirmed release, or "present by" the
  earliest verified release, marked unconfirmed
- [ ] A deprecation is recorded only where the server's source carries a deprecation note, with what replaces it
  or "no replacement", and reads "deprecated by" the first release holding the note, marked unconfirmed, until
  an earlier form is ruled out, and "deprecated since" that release once it is; the client still accepts a deprecated form the server sends from servers it
  supports
- [ ] Each recorded release sits beside the call, schema or flag it describes, and the check reads it without
  running the client
- [ ] No recorded release decides support or gates a request, and until DEF-007 is decided none reaches a screen
- [ ] An automated check fails for a call, schema, capability flag, header, failure code or live-connection
  message with no recorded release, and passes an unconfirmed one; it is turned on only once the parts the client
  already relies on are recorded
- [ ] An exchange for the client's routes or shared failures is stored only for an outcome decision 30 lists as owed
  at that bound, and the check compares only the headers decision 30 lists, finding each "absent" header absent
- [ ] An outcome found not producible while recording enters decision 30 by a change to this record, not by the
  change that adds the recordings

## References

- [prd-003](prd-003-server-connection.md) - Source: The requirements this design answers
- [principle-validate-at-edge](../code/principle-validate-at-edge.md) - Related: The rule for decoding every reply
  at the edge
- [adr-006](adr-006-clean-room-compatibility.md) - Source: The recorded-exchange check, what a feature's
  document lists for it (decision 13), and the disposable server at each bound (decisions 22 to 25), which
  decision 30 answers
- [AGENTS.md](../../AGENTS.md#the-goal-the-experience-on-a-phone) - Source: The goal for the experience on a phone,
  which the alternatives are argued from
