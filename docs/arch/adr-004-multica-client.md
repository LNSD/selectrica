---
name: "adr-004-multica-client"
description: "Shared Multica request handling and contract evidence. Load when changing transport, failures, capabilities, paging, live connections, the agent list, the runtime list, an agent's activity and runs, or recorded exchanges."
type: "adr"
status: "proposed"
---

# The Multica Client

## Context

[prd-007](prd-007-first-release-agents.md) needs the same reliable behaviour on Cloud and self-hosted
servers. Use one Effect client with hand-written schemas, a bounded wait, safe retries and one failure
mapping. Screens show progress, preserve data and input on failure, and offer a useful next step.
In the first release the agents, their tasks and the runtimes use the live connection below, to know when to reload their lists.
The workspace list reloads when that connection returns after a gap. Every other screen uses refresh.

For ordinary changes start at [Transport](#transport-and-server-address), [Failures](#failures-in-the-users-terms)
or [Parameters](#parameters). The numbered decisions remain stable for code and test references.
FR, NFR, US and SC citations in this technical record refer to the original connection draft
(`docs/arch/prd-003-server-connection.md` at `a49e5cf5fe3dc52b0315e97bf8afd90c6bb579f5`).
They describe the origin of the design, not additional release gates.

## Decision

Use the same client for every screen. Give a call 30 seconds in total and repeat only safe
requests. Decode at the boundary, page by identity and decide support from declarations.
[Evidence grades](#evidence-and-its-grades) distinguish published facts from observations.
For changes to the protocol, see [recorded releases](#recorded-server-releases) and
[exchange outcomes](#outcomes-and-headers-for-the-recorded-exchange-check).

### Transport and server address

1. **One `HttpClient` layer over `FetchHttpClient`, with the server's base URL from a server service.** The base
   URL is `https://api.multica.ai` until the user names a self-hosted server, and that server's address after.
   Ordinary requests and the live connection go to that one address and to no other Multica server. Only two kinds
   of request go to another: checking or signing in to a server that is not active yet, and withdrawing a token
   from a server being forgotten or retired (adr-014 decisions 8 and 9).
   Apply the following setup policy before sending anything.

   - Accept a host, IPv4 or bracketed IPv6 with optional port. Default names to HTTPS and IP
     literals to HTTP subject to the restriction below. Strip path, query and fragment and show
     the effective API root. Sub-path installations are unsupported.
   - Permit HTTP only for `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10`, `::1`,
     `fc00::/7`, `localhost` or names ending in `.ts.net`. Match the written host before DNS.
     Exclude link-local addresses. Warn about cleartext. A match proves nothing about network safety.
   - Bound anonymous redirects by the same deadline. Reject HTTPS downgrades, forbidden HTTP
     targets and changed paths before following. Show and use the final checked address.
   - Allow 10 seconds for setup including redirects. Check readiness after identifying Multica.
     Only an explicit unready answer fails readiness. If only readiness is outstanding at the
     deadline, continue. This proposed setup check needs its own recorded evidence before use.
     Cancel or edit invalidates all pending results.
2. **Trace propagation is off on every build** (`HttpClient.TracerPropagationEnabled` set to false). With it on,
   `FetchHttpClient` adds `b3` and `traceparent` (Contract), and the server's allowed request headers do not
   include them (Reported, on one reading, not checked), so a browser preflight would fail. Every build turns it off, so no build depends on
   a header the server does not allow.
3. **Every request carries the client's identity.** `X-Client-Platform: mobile`, `X-Client-Version` with the app's
   version, and `X-Client-OS` with `ios` or `android`; the live connection sends the same three as the query
   parameters `client_platform`, `client_version` and `client_os`. The server knows `mobile` as a platform, and
   these headers never gate access (Reported, on one reading, not checked). The app does not call
   `POST /api/client-usage`, which refuses any platform but `web` and `desktop` (Reported), because no requirement
   needs it. Its basis is the operator's view: a self-hosted
   operator can tell phone traffic apart in the server's logs.
4. **The transport owns `X-Client-Capabilities`, and its list starts empty**. The header names the reply forms the caller can process.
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
     that workspace.
5. **Credential and workspace come from services**. Authenticated API requests normally carry `Authorization: Bearer <token>` from
   the credential service, the same personal access token or session token for HTTP and the live connection. A
   request inside a workspace names it by `X-Workspace-ID`, never by `X-Workspace-Slug`: on HTTP the short name
   wins over the identifier when both are sent (Reported), and the live connection must use the identifier
   (decision 18). Obtaining the credential and choosing the workspace belong to the features that own them.
   Neither `GET /api/config` nor `GET /api/workspaces` carries `X-Workspace-ID`, even with a workspace chosen
   (decision 30, Proposed).
   Two kinds of request carry another credential (adr-014 decisions 3, 4 and 11). Renewal sends a code session
   as the `multica_auth` cookie on `GET /api/me` only, to the server that issued it, with no `Authorization`. The
   check of a pasted token before it is saved, and its withdrawal at sign-out, send that token as the bearer
   credential instead of the current one, and signal nothing to the sign-in service. The transport sends no
   cookie from the platform's store and keeps none it is sent, so no session lives outside the protected store.
6. **The client's work runs in a scope owned by the current server**. Requests are made through
   `HttpClient.withScope` on that scope. When the user changes server, the scope closes: pending requests and
   open bodies are aborted, and a request issued after the close is aborted before it starts (Contract). The
   live connection to the old server closes, every stop of the live connection ends, the capabilities are read
   again (decision 15), and no result from the old server reaches a screen.

### Calls, time limits and repeats

7. **Each call is a small hand-written function over `HttpClient`**: build the request, run it, read the body,
   decode it with its `Schema`, and pass every failure through the one shared mapping of decision 11. A call
   states whether it only reads data or changes it, and, for a change, whether the server recognises a repeat
   of it (decision 9).
8. **The whole call has one budget, and only repeat-safe requests are repeated**.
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
     a reply of 408, 500, 502, 503 or 504. A 429 is never repeated by the client, and no other status is.
   - It is repeated at most as often, and after the delays, that PAR-003 sets, with the jitter of
     [Parameters](#parameters). Three attempts and both delays fit inside the wait limit. `Retry-After` on a reply
     other than 429 is ignored, so no repeat sleeps past the budget.
   - Nothing inside a call is made uninterruptible, since `Effect.timeout` waits for an uninterruptible region
     before it ends (Contract).
9. **An action whose outcome is unknown is told so, and its repeat is applied once where the server allows it**
  .
   - **Unknown outcome.** The outcome of a change is unknown when no reply came, when a limit ended it, when the
     reply was a 5xx or could not be read, or when the reply was one of two 4xx exceptions:
     - a 409 to a request carrying an `Idempotency-Key` (Reported; see below);
     - a 408. It says the request timed out, not that it was refused, and from a proxy it can arrive after the
       request was passed on, so the app cannot know whether the change was applied. **HYP-011**: a proxy may answer
       408 after passing the request on; whether the Multica server itself ever answers 408 is not checked. A wrong
       "may not have been saved" costs the user one check; a wrong "not accepted" can cost a duplicate.

     Counting 5xx and unreadable replies as unknown is the cautious reading; the server's contract does not say
     whether a 5xx can follow an applied change. An unknown outcome shows a warning that the change may not have been saved; after a 408, as after
     any limit, it says that the change may not have been saved and that the server took too long. Try again
     resends with the same key on a keyed route; on a route without one, the check-first warning applies
    . A 408 on a read stays "took too long" and may be repeated (decisions 8 and 11).
   - **Known refusal.** Any other 4xx means the change was not applied. **HYP-008**: no route answers a 4xx after
     applying a change, other than the keyed 409 and the 408 above. A 422 to a keyed request means the key was
     already used for another target, and is a known refusal (Reported).
   - **A refusal does not settle an earlier try.** The server looks for the key only after it has checked who asks
     (Reported, upstream `server/internal/handler/comment.go` at `2e230d5e` and `1d0a8180`), so it can refuse the repeat
     of a change it made. When a try of a keyed request got no answer and a later one is refused, the outcome is unknown,
     and try again sends the same key. This holds for the client's own repeats and for the user's.
   - **Only the header makes a 409 unknown.** A route that recognises a repeat by something else can refuse with a 409:
     the send of a chat message does, for an archived agent (Observed, both bounds; OUT-107).
   - **The key is bound to the exact payload.** Where the route recognises a repeat, the client creates one
     `Idempotency-Key` when the user starts the action, for what the user entered, keeps it with that input
    , and sends it on every attempt and on the user's try again of the same input. **This is why an edit
     takes a new key**: the server fingerprints a key by issue, parent and type, not by the body (Reported), so a
     key reused for an edited body is replayed as the first comment, with no refusal, and the edit is lost
     silently. The server does not catch it; the client must.
   - **A key lives at most as long as the server's receipt**, which is kept for 7 days (Reported). The client
     keeps a key no longer than that; a try again of an unknown outcome older than 7 days is treated as on a route
     that does not recognise a repeat, with a warning to check whether the action was saved before retrying.
   - **An edit is a new action.** When the user changes the input after an unknown outcome, the edited action gets
     a new key. Where the route offers a lookup by key, the client first asks it with the old key:
     - **200, the first action landed.** The app says that the earlier, unedited version was saved, and sends
       nothing. It keeps the user's edited input, so the user can act on it, such as editing what was
       saved, and does not present the edit as saved.
     - **404, or a lookup that itself fails** by a limit, a 5xx or an unreadable reply: the check-first warning of
       Warn the user to check for a saved change before sending the edit. A 404 cannot prove that the first will never land, since the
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
     check whether it was saved.
   - **A chat message carries its key in the body.** Its route recognises a repeat by the `submission_id`, for the same
     text in the same conversation (Observed, both bounds; OUT-101). The app keeps that ID with the text after an unknown
     outcome and never sends by itself: when the person sends the same text again, it goes out under the same ID, and the
     server holds one message. A changed text gets a new ID, after the check-first warning. The ID is stored
     with the unsent text before the message goes out, so this holds over a restart too (adr-014 decision 15).
   - **A chat message that Stop handed back is the exception: it goes out under a new ID**, also unchanged and with no
     warning, as the server is known to have deleted it. The server keeps the ID of a message it deleted, and would answer a
     repeat under it as if it had the message, which the agent then never gets (Reported, upstream
     `server/internal/service/chat_submission.go` at `2e230d5e` and v0.19.2).
   - **Starting a chat has nothing to recognise a repeat by.** Each `POST /api/chat/sessions` makes another conversation, at
     once and empty, before any message, and lists it (Observed, both bounds; OUT-108). So the app asks for one only when
     the person sends the first message, never repeats it, and after an unknown outcome says to check Chats before the
     person may start another. When the
     server made the conversation and refused its first message, the app deletes the conversation again.
   - **Renaming, pinning, archiving and deleting a chat need no check first.** Each sets a state, so asking twice leaves
     what asking once does: a pin keeps its place, and a chat that is gone answers 404, which the app takes as deleted
     (Observed, both bounds; OUT-112, OUT-126 to OUT-128). Each is still sent once. The list changes when the server
     confirms, and loads again after any other end. A list asked for before a change does not undo it, nor does one
     whose `updated_at` for that chat is older than the change's reply, as the server may read lists from a replica.
     A pin does not move that time, so a list from a replica can hide it until the next load.
   - **Stopping a reply can be asked for twice, and only the first answer can hold a message.** `POST /api/tasks/{id}/cancel`
     stops that one piece of work and none that waits after it. When the agent had written nothing, the server takes the
     person's message out of the conversation and hands its text back in that answer alone: asked again, it answers without
     the text (Observed, both bounds; OUT-114 to OUT-116). So the app remembers the messages the work answers before it
     asks. When the answer is lost, it reads the conversation, and puts back each of them that is no longer there.
     The server ends the work before it takes the message out, so one that is still there with no reply is looked for again
     at each later read, until it has a reply or is gone. It tells of `task:cancelled` after both steps, which asks for
     such a read (Reported, `CancelTaskWithResult` in `server/internal/service/task.go`, at both bounds).
   - **The app does not declare `chat-draft-restore-v1`.** Without that capability the text comes back in the answer to the
     stop. With it, the server keeps the text for a later read, but only for work that had begun. The app now keeps
     unsent text beyond its own life (adr-014 decision 15), so declaring it is open again.
   - **A stopped reply is told by its text.** Once the agent wrote something, the server ends the reply with a message that
     says `Stopped.` and has no field for it. What the agent wrote is in `GET /api/tasks/{id}/messages` (Observed, both
     bounds; OUT-117 to OUT-119).
   - **The phone's network layer repeats no change.** OkHttp by itself sends a request again when a connection it had kept
     breaks before the reply. The app marks every body as one to write once, which stops that, and gives a deletion an
     empty body for it.
   - When the wait limit expires, the failure is told as "the server took too long" with the "may not have been
     saved" message.
10. **A running action cannot be started twice**. The action's state shows it running at once, and a
    second tap while it runs starts nothing, including from a screen the user has left and opened again
    (decision 25).

### Failures in the user's terms

11. **One shared step maps every outcome to one failure kind and its next step.** The
    result is a tagged failure; no status code, server wording or reply content passes it to a screen. The
    order:
    1. **No reply.** An `HttpClientError` `TransportError` whose cause is a `TimeoutError`, or the end of the
       wait limit, is "the server took too long". Any other `TransportError` is "the server cannot be reached"
      . A timeout and a transport failure carry the same reason tag (Contract; Observed), so the
       mapping inspects the cause.
    2. **A reply with a failure status.** The body is read as JSON whatever its `Content-Type`: `response.json`
       succeeds on a JSON body labelled `text/plain`, and the status stays readable when the body is an HTML page
       (Observed). Where the body carries `code`, the code decides, matched only against the rows of the reply's
       own status: a code that a row of another status names is not recognised there (for a 403, see the
       paragraph under the table). Otherwise the status, and for the rows below that share a status, the server's
       error sentence, decides. A body that cannot be read leaves the status
       alone to decide.
    3. **A success reply whose body does not decode** is "the reply could not be read", with try again.
    4. **Any status the table does not name** is told by its class: another 4xx as "the request was not
       accepted", another 5xx as "the server had a problem".

    | Reply (Reported unless marked; *rule* marks a design rule, not a reported fact) | Kind | Next step | Requirement |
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
    | No request sent: decision 1 refuses the saved address (*rule*, the app's own) | Address not allowed | Sign out if signed in, then enter the address again | None |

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
    with the feature for comments under decision 28 and the rule above. While the list is empty, the feature-disabled message
    cannot be reached: a feature-off reply is told as "not allowed", with the same next step, none.
12. **A refusal for too many requests carries the time the user may try again**.
    - Only `Retry-After`, in seconds, states a wait (Contract). The failure carries the time it ends. A 429
      without `Retry-After` carries none: five refusals carry none (Reported), and a self-hosted server
      has no limit on personal access tokens by default (Contract).
    - `X-RateLimit-Requests-Reset` is not read as a stated wait. It describes the quota window, and whether it is
      present on the refusals without `Retry-After` is not recorded (DEF-002).
    - The screen that met the refusal holds its end time. Until it passes, a refresh or try again on that screen
      is not sent and the time is shown again. When it passes, the screen offers try again and sends
      nothing by itself. With no time, try again is offered at once beside the advice to wait.
    - The workspace list and the agents, once loaded, have no refresh control (prd-007) and are the exception. The autopilots
      and the squads can be pulled down, and are sent again in the same way. While
      live updates run, a reload that failed in a way that trying again can mend is sent again by the app, after 30 s,
      then ever later up to 5 min, and never before a stated time.
13. **A refused credential raises one sign-in prompt, and the screen is still there after it**.
    - **One signal per credential.** Every request and the live connection signal a refused credential to one
      sign-in service, stamped with the credential they were sent under. A signal stamped with a credential that is
      no longer current, such as a late 401 to a request sent before the user signed in again, is ignored. Signals
      for the current credential that arrive while a prompt is pending join it, so the user is asked once.
    - **A refusal of the current credential ends its sign-in** (adr-014 decision 12). The credential is removed,
      the account's copy stays readable, and the prompt is offered once for that sign-in. A request sent after
      that carries no credential, shows the signed-out failure and raises no prompt by itself. Renewal keeps the
      sign-in's ID and replaces its secret (adr-014 decision 14), so a late refusal of the secret it replaced is
      not of the current credential and changes nothing; the next ordinary request checks the renewed one. A
      network failure, a failed renewal or the phone's clock never ends a sign-in.
    - **What the user entered is kept in a store**, keyed by screen and
      action, not in the state of a mounted component, so it survives the screen being unmounted. Keeping it across
      the app being ended by the system while the user signs in elsewhere belongs to the feature for the data kept
      on the phone; until it lands, that input is lost in that case.
    - **After signing in**, the user is on the screen they were on. Its failed reads are run again, so the
      workspace list of the PRD's scenario loads; what the user entered is restored; a failed action is not
      sent again by itself, and the user taps try again. A stop for a refused credential or disabled account ends and the live connection
      dials.
    - **When the user dismisses the prompt**, the screen shows its signed-out failure with "sign in again" as its
      next step, which opens the prompt again; live updates stay stopped as signed out; and further signals
      for the same credential raise no new prompt until the user taps "sign in again".
    - **Constraint on the sign-in feature**, which owns the prompt and its content: it keeps the current screen and
      its input in place while the user signs in.
14. **A short record of what the client did is kept for diagnostics**. It is one list per server, the entry that
    ended last first, of at most 50 entries, in memory only. It starts empty when the app starts and when the
    server is changed or signed out of. It holds when it started.
    - **A request**, successes included: its name, start, duration, how it ended, and each try in order. A try
      holds when it was sent, how long it took, how it ended, the status the server answered or none when no reply
      came, and its request ID. An end is success, a kind of decision 11, or stopped by the app. A try that was
      answered lasts until its body is read, except in a server check. The number of tries is the length of the list,
      and the wait between two is read from their times. It also holds the phone's network and whether the app was in
      front when the request ended, or that the phone had not told its network yet.
    - **A server check** (decision 1): the step it ended at, its duration, and that it passed, was cancelled or why
      it failed. Its own requests are entries too, each ending when the reply's headers arrive: what the body said,
      or that it never came, is told by the check's entry.
    - **An end of the live connection**, with its reason; a connection the client closed itself says so. There is
      one entry per outage: until a dial is accepted, failed redials and the classifying requests of decision 20
      are counted on it and add none, so a server that stays away does not push out the request that first failed.
      What stops live updates comes once and has its own entry: the end that says why, or the classifying request.
      Choosing a workspace starts a new entry.
    - **A phone event**: a network change, with the network's type and whether the phone reported itself online, and
      a move to or from the background.

    The time of the last success is kept beside the list, so newer entries do not push it out. A server check's
    requests do not count for it, since they may go to another server. A check of the server in use counts once it has
    ended, by what it found, as the end of one request does; one that was stopped counts for nothing.

    The record can also be watched: how the last request ended and when one last succeeded, told each time one ends.
    The app's one word on its connection (decision 26) is read from there, so it needs no request of its own. A
    request the app stopped and a check of an address being set up say nothing of the server.

    **Every try carries a fresh random `X-Request-ID`.** The server takes it as the request's ID and writes it to its
    request log as `request_id`, so whoever runs the server can find a try there. It is random and says nothing about
    the person or the phone.

    A request's name comes from a fixed list in the code, never from its URL. No entry holds a credential, an
    emailed code, an account, a workspace, an address, an identifier from a URL, or anything the server wrote.
    The status and the request ID leave the client only through this record: the failure a screen receives
    carries neither (decision 11), and they are shown only in the diagnostics detail and its copied text.

    The diagnostics view also shows the server's address and one of three values for its version: the
    `server_version` it reports, that it reports none, or that its declarations could not be read (decision 15). It
    lists the capabilities as the last check of the connection read them, and sends no request for them. The view is
    reached from the connection to the server in use. It reads the record when it opens and when it is pulled down,
    so nothing moves while it is read; the copied text takes the record as it is when copied.

    The copied text names the server by scheme, host and port alone. What it is built from has no place for an
    account, a credential or a workspace, and the check's sign-in step, which names the account, is left out of it.

### Capabilities

15. **The client reads `GET /api/config` and exposes the server's capabilities as a service**.
    - The route needs no credential (Contract). On Cloud it returns seven `*_supported` flags, a
      `feature_flags` map and no `server_version` (Observed); an unstamped self-hosted build omits
      `server_version` too (Reported). It is the same code on Cloud and on a self-hosted server (Reported, on one reading, not checked; DEF-003
      checks it live).
    - Read on start, on server change and after a failure when a dependent feature is next used.
      The broader client design includes foreground reads. The first release requires only the
      workspace and agent refresh on return.
    - **A flag that is absent counts as unsupported**, for every flag. The server states this rule for
      four of the seven (Reported); the app applies it to all.
    - A feature whose flag is false or absent is refused before any request is sent, with "this server is too old
      for <feature>"; its entry stays visible. A flag that covers an option inside an action disables
      that option only. Every other feature keeps working.
    - Support is never decided from `server_version`, which only the diagnostics view shows.
    - A failed read that follows a successful read from the same server keeps the last result while the app runs
     . A failed read with nothing learned before tells the dependent feature the failure kind of
      decision 11, never "too old", and diagnostics shows that the declarations could not be read.
    - The `feature_flags` map is not interpreted by this record. A feature turned off is told by the server's 403
      (decision 11, FR-020).
    - `GET /readyz` is the documented health check (Contract). Setup checks readiness separately
      from the capability read.

### Schemas and a newer server

16. **Schemas are written by hand, one resource at a time, and decoded at the edge**
    ([principle-validate-at-edge](../code/principle-validate-at-edge.md)). Shared shapes, such as identifiers,
    timestamps and actor references, are written once. For a newer server:
    - **Unknown properties are dropped.** `Schema` ignores excess properties by default (Contract; Observed), so a
      reply with an added property decodes as it would without it.
    - **Every value set a screen shows is open.** A closed literal union fails the whole decode on an unknown
      value (Observed), so each is decoded as its known literals plus a fallback member that keeps an unknown
      string as an unknown value, which the screen shows with a neutral label.
    - **List items are decoded one by one.** An item that fails to decode becomes a placeholder that the list shows
      as "could not be shown", and the other items show. A reply whose envelope fails to decode is "the
      reply could not be read". **HYP-002**: no built-in tolerant array decode exists in `effect@4.2.1`'s
      `Schema`, so the per-item decode is written once by the project and shared.

### Long lists

17. **Every long list pages through one interface, with one adapter per server paging style**.
    - The interface loads the first part, and loads the next part from the state the last part returned; each
      part yields its items and whether more remain.
    - An adapter turns one server style into that interface: `limit` and `offset`; a cursor in the body with
      `next_cursor` and `has_more`; the other body styles the server uses (Reported); a cursor in a response
      header such as `X-Agent-Tasks-Next-Cursor` (Contract). Each adapter is added by the resource that first needs
      it. The workspace list and the agent list (decision 31) page in no style and need none.
    - **The list state lives outside any stream**: the loaded items, the state for the next part, and the end
      state, which is loading, failed or complete. A stream ends at its first failure (Contract), and FR-039 keeps
      the loaded items and tries again from the same point. **HYP-003**: `Stream.paginate` is therefore not the
      holder of the list state.
    - The next part loads when the user reaches the end of the loaded items, with no separate action,
      shows that more is loading at the end, offers try again at the end on failure and loads again only
      on that tap, and asks for nothing more once complete.
    - Items are kept unique by identifier, so a shifted offset never shows an item twice. The skipped item
      after a deletion in an offset list is accepted.
    - A refresh discards the loaded parts and loads the first part again, and the list shows its start.

### Live connection

18. **The live connection is one `Socket` from `effect/socket`, dialled per workspace by identifier**.
    - `makeWebSocket` with the global constructor dials again each time its reader is acquired, and its URL can be
      an effect (Contract), so each dial reads the current server and workspace:
      `/ws?workspace_id=<id>&client_platform=mobile&client_version=<v>&client_os=<os>`, on `wss` for an `https`
      server and `ws` for an `http` one. Never `workspace_slug`.
    - The global constructor cannot send handshake headers (Contract), so the first frame authenticates:
      `{"type":"auth","payload":{"token":"<token>"}}`, due within 10 s (Reported). The server accepts it with
      `{"type":"auth_ack"}` (Reported).
    - The **connect limit** (PAR-004) bounds the time from the dial to `auth_ack`. Reaching it counts as a drop.
    - The socket sets a **buffer high-water mark** (PAR-011). A runtime without pause buffers without limit unless
      it is set; above it, the socket fails and closes with 1008 (Contract), which counts as a drop.
    - Frames other than `auth_ack`, `pong` and an error frame go to the consumer of live updates, one shared service
      outside the client. It reads a frame's `type` alone and offers any feature the events of a kind and a signal
      each time the connection is accepted, since the server does not replay missed events. The first acceptance for a
      workspace counts: a list can load before it, and a change in between reaches nobody.
19. **The connection has four states, and only the server's acceptance makes it running**.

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
   . The connection is kept while the app is in the foreground with a workspace open.
20. **An end is classified by the last error frame received before it**.
    - The socket does not classify closes: any close code fails the reader (Contract). A text frame sent just
      before an abrupt drop reaches the reader before the 1006 failure (Observed, on Node's `WebSocket`).
      **HYP-004**: the same order holds on React Native's `WebSocket`. It held on Android in 5 of 5 drops
      (Observed, DEF-001); iOS is not checked. Every row of the table below rests on it.

    | Last error frame (Reported) | State | Reconnects | Ends on | Requirement |
    |---|---|---|---|---|
    | None, and no dial: decision 1 refuses the saved address (*rule*, the app's own) | Stopped: the address is not allowed, with the next step of decision 11 | No | A change of server | None |
    | `invalid token`, `invalid claims`, confirmed by a classifying request | Stopped: signed out; the sign-in prompt of decision 13 | No | Signing in again, a change of server | FR-050 |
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
    - **A refused token is confirmed before anyone is signed out.** A server whose database is down answers every
      token with `invalid token`, while the same token on a request gets a 503 (Observed on v0.17.0, in the
      self-hosted journey; Reported, `server/internal/realtime/hub.go` at that tag). So these two sentences make one
      classifying request at once: only a refusal there stops live updates and opens the prompt, and anything else
      leaves them paused and reconnecting. Each further refusal asks again, at most once a dial.
    - **A classifying request catches a lost frame**. After the number of consecutive ends
      before `auth_ack` that PAR-013 sets, and at every such number after that, the client makes one authenticated
      request, the workspace list, and maps its reply with decision 11. Signed out, account deleted and not
      allowed on this server stop live updates with that reason, as the rows for `invalid token`, `account_deleted`
      and `access_not_allowed` would. Account disabled does so only once the recorded-reply check
      (DEF-002) records the reply that tells it (HYP-001); until then the request finds "not allowed". Any other
      result, success included, leaves them paused and reconnecting. A lost "not available to you in this workspace" frame cannot be found
      this way, because the ordinary requests of a guest succeed; that case would keep reconnecting at the back-off
      cap. No frame was lost on Android (DEF-001).
    - A first frame over 64 KiB closes with 1009 and no frame (Reported); the app's first frame is far below it.
      The frame `expected auth message as first frame` (Reported) would mean a fault in the app, and is told as an
      unrecognised reason.
21. **Reconnecting backs off, and device signals cut the wait**.
    - While paused, the client reconnects after the **back-off** of PAR-005: doubling to a cap, with jitter and no
      attempt limit, reset by `auth_ack`. The socket has no reconnect or back-off of its own (Contract).
    - A **network change** from `expo-network`'s `addNetworkStateListener`, a **return to the foreground** from
      React Native's `AppState` change to `active`, and the user's **reconnect now** (FR-053, offered only while
      paused) each act at once, unless live updates are stopped:
      - on a connection that looks open, the client sends `{"type":"ping"}` at once, and a missing `pong` within the
        pong limit (PAR-007) counts as a drop (decision 22);
      - on a connection that is down, the client dials at once, unless a dial is already in flight;
      - on a return to the foreground, decision 23 sets the state shown while it does so.
    - When the phone has a network again after reporting none, the workspace list and the open agents are also loaded
      once, so what the person is told changes without a tap.
    - A signal does not reset the back-off. Several signals in a burst, common during a network switch, start at
      most one dial.
    - The signals are hints. `expo-network` documents that its listener fires when the network state changes and
      reports `type`, `isConnected` and `isInternetReachable`, which on iOS always equals `isConnected` (Contract);
      `AppState` reports `active`, `background` and, on iOS, `inactive` (Contract). Neither documents firing on a
      switch between Wi-Fi and mobile data, on lock, or on wake. **HYP-005**: the network listener fires on a switch
      between Wi-Fi and mobile data. It does on Android (Observed, DEF-001). With a signal, live updates are expected back within a few seconds; that is an
      expectation, not a limit. Without one, the silent-connection check and the back-off bring them back within the
      guaranteed bound of PAR-010.
    - **A repeated state is not a change.** On Android the listener also reports the same state again about every
      3 s (Observed, DEF-001). The client drops a report equal to the one before it, which would otherwise ping a
      healthy connection, or dial a server that is down before its back-off ends.
    - `expo-network` is a new dependency.
22. **A silent connection is noticed by the app's own ping**. App code cannot see protocol pings.
    Every ping interval (PAR-006) while running in the foreground, the client sends `{"type":"ping"}`, which the
    server answers with `{"type":"pong"}` (Reported). No `pong` within the pong limit (PAR-007) counts as a drop.
    - The app's ping only tells the app that the connection is dead; it does not keep the connection alive. The
      server sends a protocol ping every 54 s and holds a 60 s read deadline that only a protocol pong moves; a text
      `{"type":"ping"}` is answered with `pong` but does not extend it (Reported). As read, a client whose
      `WebSocket` does not answer protocol pings is dropped about 60 s after its last pong, or after the connection
      starts, whatever text frames it sends.
    - **HYP-009**: React Native's `WebSocket` answers the server's protocol pings by itself, so the connection stays
      up. It does on Android: an idle connection held for 5 min with no reconnect (Observed, DEF-001). Where it does
      not, the server drops the connection every 60 s and the app reconnects each time, showing paused only when the
      reconnect takes longer than the pause delay (PAR-008).
23. **The connection follows the app, the workspace and the server**.
    - **Background: close after a grace period.** On `background`, the client records the time, stops its pings and
      starts the grace timer of PAR-012; when it fires, the client closes the connection. `inactive` on iOS does
      nothing.
    - **Return: the wall clock decides.** On `active`, the client cancels the timer. If live updates are stopped,
      nothing is dialled. Otherwise:
      - if at least PAR-012 has passed since `background` by the wall clock, the connection counts as closed,
        whether or not the timer fired: the client closes the old socket if it is still open, drops any frame it
        still delivers, and only then dials, shown as connecting until `auth_ack`. Two sockets are
        never open for one workspace, so no frame from the old one reaches the consumer;
      - if the connection was closed or is down, the client dials, shown the same way;
      - if less than PAR-012 has passed and the connection looks open, the client shows **connecting**, sends the
        immediate ping of decision 21, and shows running when the `pong` arrives; that `pong` counts as the server's
        acceptance under FR-049. If no `pong` arrives within PAR-007, the client dials and the state stays
        connecting; it does not pass through paused.
    - **Why connecting on every return.** The app does not know that a kept connection is alive until the `pong`. The
      grace period still earns its place: a short trip costs one ping, not a redial, a new handshake and a read of
      `/api/config`.
    - **A stop outlives the background.** Returning to the foreground never retries a stopped connection.
    - **The design does not depend on the timer firing.** **HYP-010**: timers run while the app is in the
      background; no public documentation says so. **False on Android** (Observed, DEF-001): the grace timer did not
      fire until the app returned, and the system closed the connection itself about 5 s after the app left. Because
      the wall clock decides on return, a timer that does not run affects only battery: the connection stays open
      for as long as the system leaves it.
    - A switch of workspace closes the connection and dials for the new identifier; frames from the old connection
      are dropped. It clears a workspace restriction. Account restrictions remain.
    - A change of server closes it, ends every stop, and dials once a credential and a workspace for the new server
      are in place.

### Reaching React

24. **Screens reach the client through `@effect/atom-react@4.2.1`**. It is the published React binding for Effect's Atom modules, at the version of `effect`; its peers
    are `react >=19 <20`, `effect ^4.2.1` and `scheduler >=0.25 <0.29`, which the app's React Native release
    meets through its own `scheduler` dependency, and it imports no `react-dom` (Reported from published
    metadata). It runs on that React Native release on Android (Observed, DEF-001).
    - One `Atom.runtime` is built from the app's layer, once. A `RegistryProvider` holds the atoms.
    - A screen reads data with `useAtomValue` on an atom whose value is an `AsyncResult`: `Initial` is loading
     ; `Success` is content or, for an empty list, the empty state; `Failure` without a previous
      success is the failure in place of the loading state; `Failure` with `previousSuccess` keeps the
      content and shows the failure beside it; the `waiting` flag over content is refreshing.
    - A refresh is `useAtomRefresh`, offered by the platform's usual refresh action in every live-connection state
     ; a successful refresh replaces the content. The workspace list and the agents offer none and reload by themselves.
    - **HYP-006**: when a screen leaves, its read atoms are disposed and disposal interrupts their requests, so no
      result or failure appears afterwards. Interruption aborts a request in flight (Contract); whether
      React Native's `fetch` honours the abort is DEF-001. If it does not, the reply is still discarded.
    - The package is `@stability unstable`, as are the `http`, `socket` and `AsyncResult` modules. It
      runs on React Native on Android (Observed, DEF-001); if it fails on iOS, hooks written over `ManagedRuntime`
      replace it.
    - It is a new dependency, and it shapes how the feature for the data kept on the phone holds data.
25. **An action outlives the screen that started it**.
    - An action is one change a person asks for. Its state says that it runs, and a second start then does nothing.
    - **An action is keyed by what it does and its target**, such as "add a comment to this issue", so a screen
      that is left and opened again finds the same state, still running, and cannot start the action twice.
    - **HYP-007 holds**: an action atom kept alive, or forked into a scope the app owns (`FiberHandle`, `Effect.forkIn`),
      runs to its end after its screen leaves. The `uninterruptible` option of `Atom.fn` is not used
     .
    - **An action is forked into the scope of a service**, the second of these forms, and atoms only read its state and
      ask it to start. An atom alone does not hold back a second start: writing to it again stops the first run and
      sends another. The service decides the start in one step, and holds what the user entered (decision 13).
    - An action that fails after its screen left posts a notice to one notice service, which the current screen
      shows; the notice names the action and leads back to it, with what the user entered kept. It waits while another
      workspace is shown, where its screen would open on the wrong one.
26. **One set of shared components shows every state of this record**. They render the loading, empty, failure, end-of-list and live-connection indications from the
    client's values, so each screen shows them the same way. Every state is told in text. The failure
    says what failed, the next step and, where the user entered something, whether it was kept; a failure
    with no next step says that none applies. Each try again and sign in again is one tap on a control no
    smaller than the platform's minimum touch target. A failure of what was asked, such as a refusal, shows within
    the screen and leaves its ordinary way back working. A failure of the connection does not: on the signed-in
    screens the connection bar of [adr-016](adr-016-design-system.md) decision 20 tells it, once for all of them, and
    a screen with nothing saved says only that. Setup and sign-in have no bar and tell such a failure where it
    happened.
    - **One word for the whole app.** A shared service combines the phone's network, how requests to the current
      server ended (decision 14) and a refused sign-in. No network comes first, then a refused sign-in, then the
      server. Any reply the client can read, a refusal included, ends a problem with the server.
    - **It does not flicker.** The phone must report no network for a second before it counts. Once told, a problem
      stays until a request ends, and during a try the person asked for, until all of its requests have ended.
    - **When it was last reached.** The same service gives the time a request last succeeded. Until one has since the
      app opened, it gives the newest load time of the lists the phone holds for that account on that server. With
      neither, or with no account, it gives none.
    - **One way to recover.** One action of a shared service dials again and loads the workspace list and the open
      agents. Whatever finds that the connection is back asks for it, a check of the server that passed included.

    A loading state or a user's refresh shows its text once it has lasted the
    loading text delay (PAR-009).

### Testing and proof

27. **Tests replace the transport, not the client**.
    - A test `HttpClient` built from a plain function serves recorded or written replies with no network
      (Contract), and a fake `WebSocketConstructor` service drives the live connection (Contract). Both paths ran
      against local stubs (Observed).
    - Each failure kind of decision 11 has a test that drives it and finds the message and next step.
      No kind is exempt. The feature-off kind is driven with a list the test supplies, holding a test-only code,
      and a 403 carrying that code. A second test drives a 403 with a code that is neither `access_not_allowed`
      nor on the app's own list, and finds "not allowed", with no next step.
    - Replies recorded from a real server, with one property added and one unknown value, decode and show
     ; the recorded live-connection ends drive decision 20.
    - Timing is tested against a never-answering stub for the wait limit, and the parameters are read from
      one place so that tests and code use the same values.
    - SC-002 runs against Multica Cloud and a self-hosted server; SC-005 and SC-007 run on a device.
28. **The workspace list is the end-to-end proof, and the pattern for every resource**. The endpoints of each other
    resource arrive with the feature that first needs them, in the same shape: a call per decision 7, a hand-written
    schema per decision 16, and a paging adapter per decision 17 where the list pages.

### Recorded server releases

29. **The client documents the Multica release in which each functionality, field or other part of the server's
    contract was introduced, and the release since which it is deprecated.** The owner has decided this much.
    Limiting it to the parts the client relies on, and to the deprecations the server marks, is proposed, as is
    everything else in this decision; removal releases need the owner's explicit approval. Its basis is the reader's view: someone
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
        requires, and that conflict must be recorded then.
      - *Not relied on:* the health check paths `/healthz` and `/readyz` (decision 15) both first appear in
        Multica v0.2.16, one handler answering both, read at v0.2.15 and v0.2.16; older servers serve `/health` only.
        Record the setup exchange when the client adds this call.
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
      compared with `server_version` by the client at run time. Under decision 15, support is decided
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

30. **The client's routes have one list of the outcomes they rely on and the request headers that are
    compared** (REQ-COMPAT-005, REQ-COMPAT-008 of [adr-006](adr-006-multica-compatibility.md)). adr-006
    decision 13 has the feature's document list every outcome the feature relies on, failures included, the
    headers the check compares, and each outcome that is absent at the lower bound or cannot be produced at a
    bound, with a reason. For `GET /api/config` (decision 15), `GET /api/workspaces` (decision 28), `GET /readyz` (decision 1) and
    `GET /api/agents` (decision 31), for `GET /api/runtimes`, `GET /api/agent-task-snapshot`, `GET /api/agent-activity-30d`, `GET /api/agents/{id}/tasks`, `GET /api/workspaces/{id}/members`, `GET /api/squads` and `GET /api/squads/{id}/members`, whose rows are in decisions 32 to 37, for the sign-in routes of [adr-014](adr-014-phone-storage.md), and for the failures of the shared mapping
    (decision 11), that document is this record, and the list is this decision.
    Each statement below carries its basis: **Owner decision** or **Advisor-settled, accepted by the owner** where
    it restates a rule adr-006 already settled, **Proposed, adr-006 decision N** where it rests on a decision
    adr-006 itself only proposes, and **Proposed** where this amendment proposes it. Where a fact the list needs is
    in no source this record uses, the list says **unknown**. The sources it uses are this record, adr-006 at
    `f12000a9c81484e8fd6c8974cc0451e38fbb30d6`, the range file, and the public sources S1 to S8 below, read at the
    two bound commits. For the OUT-004 row and the reading of decision 1 in Open Points it also reads adr-006 decision 1 on `main` at
    `9fa4302b700647730a3fb80a3dbb707aa8c0b5e9`. For the OUT-004 row only, it also reads upstream `server/` at the two bound commits, which adr-006 decision 1 admits as evidence of paths and request shapes. For the setup requests of OUT-035, OUT-037 and OUT-038 only, it reads the same `server/` at the same two commits. It read no other upstream source code, and no tests or implementation notes. The rows for `GET /api/agents`
    otherwise rest only on the evidence of decision 31, graded as that decision states.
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
    - **The list is complete for these routes** (Proposed). An outcome of any of them, or of the shared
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
    | OUT-004 | `GET /api/workspaces` | `200` with a guest's entry among the caller's workspaces: `context` null, `repos` empty, `settings` narrowed | One schema decodes both kinds of entry (decision 4) | Reported, from upstream `server/`, which adr-006 decision 1 admits as evidence of paths and request shapes, at `2e230d5e40549caa4ccafa71fb444274dfaccfbd` and `1d0a81802feb37dd60091fd7c365a6035c1ed99e`. An owner account goes through the four steps of adr-006 decision 23. (5) The owner sends `POST /api/projects` `{"title"}` with `X-Workspace-ID` naming its workspace (`server/cmd/server/router.go`, lines 2647 / 2712). (6) The owner invites a fresh address with `POST /api/workspaces/{id}/members` `{"email", "role": "guest", "project_ids": [<project from 5>]}`; the field `project_ids` names a guest's projects and is required for one (`server/internal/handler/workspace.go`, lines 739 to 744, at both commits). (7) A second account signs in at the invited address by steps 1 and 2 of adr-006 decision 23, then reads its pending invitations with `GET /api/invitations` and (8) accepts with `POST /api/invitations/{id}/accept` (`router.go`, lines 2319 to 2321 / 2384 to 2386). The accept route needs only the invitee's credential, so no email service is needed. Guests are on for any server that names no Cloud URL (`server/internal/handler/guest.go`, lines 47 to 55, at both commits). (9) The second account sends the request. Observed earlier, black-box, at both bounds: without `project_ids` the invite answers `400` `{"error":"a guest needs at least one project"}`, and signing in does not by itself accept a pending invitation. S6 says the invitee accepts by signing in with the invited address (Contract, S6, line 40 / 40); this record follows the observation and the accept route instead (Proposed). Observed at both bounds on 2026-12-21: the method above gives the outcome | The entry for the owner's workspace has `context` null, `repos` empty and `settings` empty. `settings` is what tells it from a member's entry: a fresh workspace's own entry also has `context` null and `repos` empty, but its `settings` is not empty at either bound (OUT-002) |
    | OUT-005 | `GET /api/workspaces` | `200` to a credential bound to one workspace, listing only that workspace | Workspace-limited credential (decision 4) | Two workspaces, then `POST /api/tokens` with `workspace_id` for one of them. adr-006 decision 23 observed that request answering `201`, not that the server enforces the binding | Exactly one entry, the bound workspace, while the account belongs to both |
    | OUT-024 | `GET /readyz` | `200` with `status` `ok` | The setup check passes readiness (decision 1) | A request with no other state and no credential | A `200` whose `status` is `ok` |
    | OUT-035 | `GET /api/agents` | `200` with an array of agent entries, oldest first, to an owner | The agent list (decision 31) | After the four steps of adr-006 decision 23, the owner starts a runtime and, **while it is online**, makes an agent in its workspace, then sends the request with `X-Workspace-ID`. An agent made while its runtime is offline reads `offline` instead (decision 31), so the runtime must be online for the recording to be repeatable. Observed, agent list, at Multica v0.15.0 and v0.17.1, with a runtime from the `multica` CLI's `daemon start`. The setup requests are Reported, from upstream `server/` at `2e230d5e40549caa4ccafa71fb444274dfaccfbd` and `1d0a81802feb37dd60091fd7c365a6035c1ed99e`. (1) The owner registers a runtime with `POST /api/daemon/register` `{"workspace_id", "daemon_id", "runtimes": [{"name", "type", "status": "online"}]}` (`server/cmd/server/router.go`, line 1827 / 1867; `server/internal/handler/daemon.go`, lines 345 to 367 / 424 to 447). It stands for the CLI's daemon: the runtime reads online until its heartbeats are missed, and no daemon runs. (2) At once the owner makes the agent with `POST /api/agents` `{"name", "runtime_id", "visibility"}` and `X-Workspace-ID` (`router.go`, line 2781 / 2850; `server/internal/handler/agent.go`, lines 1501 to 1512 / 1522 to 1533). Observed at both bounds on 2026-12-23: the method gives the outcome | At least one entry, holding the agent the run made, with `status` `idle`, that decodes with the agent schema |
    | OUT-036 | `GET /api/agents` | `200` with an empty array | The list's empty state (decision 26) | The owner's workspace with no agents (Observed, agent list) | An empty array |
    | OUT-037 | `GET /api/agents` | `200` with a guest's reduced entry | One schema decodes both kinds of entry, and the guest's agent shows as unknown (decision 31) | The guest of OUT-004, after an agent is assigned to an issue in the guest's project; before that the guest's list is empty (Observed, agent list). The agent is OUT-035's. The owner makes the issue already assigned, with `POST /api/issues` `{"title", "project_id", "assignee_type": "agent", "assignee_id"}` and `X-Workspace-ID` (Reported, from upstream `server/` at the commits of OUT-035: `server/cmd/server/router.go`, line 2454 / 2519; `server/internal/handler/issue.go`, lines 3314 to 3323 / 3437 to 3446). Observed at both bounds on 2026-12-23: the method gives the outcome | An entry whose `status`, `created_at` and `updated_at` are `""` and whose `owner_id` is null |
    | OUT-038 | `GET /api/agents` | `200` to a plain member, with `runtime_availability` on an agent whose runtime is private to the owner | Machine liveness for a member (decision 31) | A member added to the owner's workspace reads an agent shared with the workspace on the owner's runtime (Observed, agent list). The setup requests are Reported, from upstream `server/` at the commits of OUT-035. The member is invited and accepts as the guest of OUT-004 does, with `"role": "member"` and no `project_ids` (`server/cmd/server/router.go`, lines 2102 and 2321 / 2167 and 2386; `server/internal/handler/workspace.go`, lines 739 to 744, at both commits). The agent is OUT-035's, made with `"visibility": "workspace"`, which shares it with the whole workspace (`server/internal/handler/agent_permission.go`, lines 107 to 111, at both commits). A registered runtime is private to its owner by default (`server/migrations/083_runtime_visibility.up.sql`, at both commits). Observed at both bounds on 2026-12-23: the method gives the outcome | An entry carrying `runtime_availability` with `online`, `unstable` or `offline` |
    | OUT-039 | `GET /api/agents` | `404` `{"error":"workspace not found"}` to a caller who is not a member of the named workspace | Not found (decision 11). The reply, its body and its headers are the same as for a workspace that does not exist, so the client cannot tell the two apart | A second account by steps 1 and 2 of adr-006 decision 23 names the owner's workspace; by identifier and by slug alike, the reply equals the one for an unknown slug or a well-formed unknown identifier (Observed, agent list, at both bounds) | A `404` whose body reads `workspace not found` |
    | OUT-040 | `GET /api/agents` | `403` `{"error":"token is bound to a different workspace"}`, with no `code` | Not allowed, by the fallback row of decision 11 | A token bound to one workspace, made as for OUT-005, names the other; on its own workspace it gets `200` (Observed, agent list, at both bounds) | A `403` with that sentence and no `code` |
    | OUT-025 | `GET /readyz` | `503` with a `status` other than `ok` | The explicit unready answer that fails the setup check (decision 1) | Stopping the database container of adr-006 decision 22, as for OUT-008, then asking again a second apart: observed at both bounds on 2026-12-21, the first request after the stop still answered `200` `ok`; no credential | A `503` whose `status` is not `ok` |

    - **`GET /api/config` and `GET /api/workspaces` have no failure of their own** (Proposed). `GET /api/config` answers only `200`, and
      `GET /api/workspaces` answers `200`, or `500` when its query fails (Reported, upstream `9a9818f`, decision
      11). That `500` gets the same kind and next step as every other 5xx, so it is a shared failure under the
      rule row OUT-022, not a route outcome.
    - **What the agent list does not rely on** (Proposed). Each was seen at both bounds (Observed, agent list) and
      gets no exchange:
      - `400` `workspace_id or workspace_slug is required` and `400` `invalid workspace_id`, both `application/json`.
        They answer only a request with no selector or a malformed one, which the client never builds: decision 5
        always sends an identifier taken from the workspace list. A workspace-bound token without a selector gets the
        same `400`, since the binding does not supply the workspace. If met, they are told as not accepted (OUT-016).
      - `401` `missing authorization`, for the reason given below for the same sentence.
      - The `200` with archived agents, since the client never sends `include_archived`.
    - **Bad paging input is absent at both bounds** (Proposed). The route takes no paging parameter in any release of
      the range (Reported, upstream bounds), and unknown or malformed ones are ignored with `200` (Observed, agent
      list). There is no refusal to store, so no exchange is owed, and the reason is that the route does not page, not
      that the refusal is hard to trigger.
    - **The agent list's shared failures** (Proposed). They are the rows below, recorded once on `GET /api/workspaces`.
      Both `401`s, `missing authorization` and `invalid token` (OUT-006), come as `text/plain; charset=utf-8` with a JSON
      body, on this route as on the others (Observed, agent list); decision 11 already reads the body as JSON whatever
      its `Content-Type`. OUT-007, the scope-limited `403`, and the `500` of OUT-022, whose sentences include `failed to
      list agents` and `internal error` (Reported, upstream bounds), were **not exercised** on this route.
    - **The upper bound was observed one patch release above the range** (Proposed). The run behind "Observed, agent
      list" used Multica v0.17.1 at its upper end, while the range file names v0.17.0. The Reported reading finds this
      route the same at v0.17.0 and v0.17.1. The exchanges for OUT-035 to OUT-040 are owed at v0.17.0, as at every
      bound the range file names.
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

    **Outcomes of the sign-in routes** (Proposed, each row). These are the routes of adr-014's server evidence,
    added with sign-in. Each owed row was recorded at both bounds on 2026-12-21 through the client's own call, on
    the server of adr-006 decision 22, with the session, tokens and email address in the stored reply replaced.

    | ID | Route | Outcome | What the client does with it | How it is produced | Criterion before storing |
    |---|---|---|---|---|---|
    | OUT-026 | `GET /api/me` | `200` with the account: `id`, `name`, `email` | The check of a pasted token and the identity data is kept under (adr-014 decisions 4 and 13) | The sign-in token of adr-006 decision 23 step 2 | A `200` that decodes with the account schema |
    | OUT-027 | `GET /api/me` | `401` `invalid token` | A refused pasted token, and the confirmation of a withdrawal (adr-014 decisions 4 and 11) | A `mul_` token never issued | A `401` whose body holds `invalid token` |
    | OUT-028 | `POST /auth/send-code` | `200` | The code step of email sign-in (adr-014 decision 2) | A request for a fresh address | A `200` |
    | OUT-029 | `POST /auth/send-code` | `429` with no `Retry-After` | "A code was sent moments ago", with the wait the app keeps itself | A second request for the same address at once | A `429` |
    | OUT-030 | `POST /auth/verify-code` | `200` with the session as `token` and the account as `user` | The session saved for an emailed code (adr-014 decision 2) | The code the run set as `MULTICA_DEV_VERIFICATION_CODE` | A `200` that decodes with the session schema |
    | OUT-031 | `POST /auth/verify-code` | `400` `invalid or expired code` | "This code is wrong or has expired" | A code other than the run's | A `400` |
    | OUT-032 | `GET /api/tokens` | `200` with each token's `id` and 12-character `token_prefix`, never the token | Finds the one token to withdraw (adr-014 decision 11) | A `mul_` token of adr-006 decision 23 step 4 | A `200` that decodes with the token list schema; at both bounds exactly one entry's prefix began the token sent |
    | OUT-033 | `DELETE /api/tokens/{id}` | `204` with no body | Withdraws a pasted token at sign-out (adr-014 decision 11) | The ID of OUT-032's one match, under that token | A `204` |
    | OUT-034 | `GET /api/me` | `200` with a renewed session as a `multica_auth` `Set-Cookie` | Renewal (adr-014 decision 3) | Not producible at either bound: a session is renewed only past half its lifetime, which needs `AUTH_TOKEN_TTL`, a setting the server of adr-006 decision 22 lacks by choice. adr-014's evidence observed it at the lower bound with that setting | Not stored |

    **Shared failures** (Proposed, each row). Each is recorded once for the client, as adr-006 decision 13 states
    (Owner decision), and not per route. The exchange for a shared failure is a request to `GET /api/workspaces`,
    the first route the client calls that needs a credential, unless the row says otherwise.

    | ID | Reply (decision 11 row) | Kind | At the lower bound, v0.15.0 | At the upper bound, v0.17.0 | How it is produced, or why no exchange is owed |
    |---|---|---|---|---|---|
    | OUT-006 | `401` `invalid token` | Signed out | Owed | Owed | **Method, observed, black-box, at both bounds:** a `mul_` token never issued, sent on `GET /api/workspaces`, gets `401` `{"error":"invalid token"}`; a string that is not a token and an altered sign-in token got the same reply. Decision 11's row needs no particular kind of refused token. A deleted token is not the method: revoking a token is documented only as a step in the web app's settings, with no request named (Contract, S2, lines 78 / 107), and no CLI command revokes one (CLI help text, S8), so the revoke request is unknown (Open Points of Decision 30). Criterion: a `401` whose body reads `invalid token` |
    | OUT-007 | `403` with no `code` that matches no row, told by the fallback row: `token scope does not allow REST API access` | Not allowed | Owed | Owed | A `mul_` token whose scopes do not cover REST use. Decision 29 has the reply from Multica v0.15.0 (Reported, upstream `9a71bcf`). Tokens scoped to `mcp:read`, or to `mcp:read` and `mcp:write` and bound to one workspace, cannot reach REST routes (Contract, S2, line 30 at both bounds; S7, lines 70 / 72); the documentation places their creation in the web app's settings and names no request. **Method, observed, black-box, at both bounds, and not named in the documentation:** `POST /api/tokens` with `{"name","scopes":["mcp:read"]}` answers `201`, and that token on `GET /api/workspaces` gets `403` `{"error":"token scope does not allow REST API access"}` with no `code`. `"scopes": []` is not the method: it was observed to give a token with `"scopes":["full"]`, which gets `200`. Criterion: a `403` with that sentence and no `code` |
    | OUT-008 | `503` `pat lookup unavailable` or `failed to verify account access` | Server had a problem | Owed | Owed | Stopping the database container after step 4 of adr-006 decision 23; the run owns that container (adr-006 decision 22). Observed, black-box, at both bounds: with the database stopped, the `mul_` token got `503` `{"error":"pat lookup unavailable"}` on every try, and the sign-in token got the `500` of OUT-022. `failed to verify account access` was not produced, and no public source names what triggers it. One sentence is enough for the row; if the run gets both, both are stored. The stored exchange records the action, the database stopped after step 4, and the credential sent, the `mul_` token, the one observed to get the `503` (the sign-in token got OUT-022's `500`), so the exchange can be repeated, as adr-006 decision 13 requires of a triggering action. Criterion: a `503` with one of the two sentences |
    | OUT-015 | `404`, a workspace the caller is not a member of, or one that does not exist | Not found | Owed | Owed | Through OUT-039's exchange on `GET /api/agents` (decision 31), the first route of this list that names a workspace; no separate exchange is made on `GET /api/workspaces`, which takes no workspace. The row keeps its identifier; it moved here from the table of failures no route returned. As before: `GET /api/config` and `GET /api/workspaces` both answered at both bounds, in the comparison of adr-006 decision 24 and in adr-006 decision 23 (Observed there), which is evidence the routes exist at the bounds, not a compatibility claim, and the route-arrival entries adr-006 decision 9 asks for are not recorded for them (Open Points of Decision 30) |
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
    these while no route of this list can return them. They are rows of the shared mapping, which adr-006 decision
    13 has recorded once for the client (Owner decision), so this record holds them: when the first route that can
    return one lands, this record makes that row owed, by a change to decision 30 (Proposed).

    | ID | Reply (decision 11 row) | Why neither route returns it |
    |---|---|---|
    | OUT-016 | `400`, `409`, `422` and other 4xx, told as not accepted | Neither `GET /api/config` nor `GET /api/workspaces` takes a body or a parameter to refuse. `GET /api/agents` refuses a missing or malformed workspace selector with `400`, which the client never sends (decision 31; Observed, agent list); that these are its only `400`s is Reported, upstream bounds |
    | OUT-017 | `409` to a request carrying an `Idempotency-Key` | No route of this list is a keyed change |
    | OUT-018 | `403` with a `code` on the feature-off list | The list starts empty, and neither `GET /api/config` nor `GET /api/workspaces` can return a feature-off code (Reported, upstream `9a9818f`, decision 11). Whether `GET /api/agents` can is open (Open Points of Decision 31), so the row stays unowed until that point is answered |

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

    **Compared request headers** (Proposed, each row). These are the headers the check compares, on every route of
    this list, and the one the client sends that it cannot compare.
    "Absent" means that the check fails when the request the client builds carries the header.

    | ID | Header | Compared | What the check expects | From |
    |---|---|---|---|---|
    | HDR-001 | `X-Client-Platform` | Yes | `mobile` | Decision 3 |
    | HDR-002 | `X-Client-OS` | Yes | The value stored with the exchange, `ios` or `android` | Decision 3 |
    | HDR-003 | `X-Client-Capabilities` | Yes | Absent while the list is empty, which it is today. Once a feature adds a token, the value the client builds from its list, matched in full | Decision 4 |
    | HDR-004 | `X-Workspace-ID` | Yes | On `GET /api/agents`, `GET /api/runtimes`, `GET /api/agent-task-snapshot`, `GET /api/agent-activity-30d`, `GET /api/agents/{id}/tasks`, `GET /api/squads` and `GET /api/squads/{id}/members`, the workspace identifier stored with the exchange. On every other route of this list, absent, with or without a chosen workspace | Decisions 5, 31 to 35 and 37, and the rule below |
    | HDR-005 | `X-Workspace-Slug` | Yes | Absent: the client never sends it | Decision 5 |
    | HDR-006 | `Idempotency-Key` | Yes | Absent: every route of this list only reads | Decisions 8 and 9 |
    | HDR-007 | `traceparent`, `b3` | Yes | Absent: trace propagation is off | Decision 2 |
    | HDR-008 | `X-Request-ID` | No | Nothing: its value is random for each try, so no stored value can match it | Decision 14 |

    - **Neither `GET /api/config` nor `GET /api/workspaces` carries the workspace header** (Proposed). Decision 5 says a request inside a workspace
      names it by `X-Workspace-ID`; it does not say how the transport decides. This decision adds the rule:
      neither `GET /api/config` nor `GET /api/workspaces` ever carries `X-Workspace-ID`, even while a workspace is
      chosen, the classifying request of decision 20 included. A transport that adds the header whenever a workspace
      is chosen breaks this rule.
    - **The excluded kinds are not on this list** (Owner decision, adr-006 decision 13). The headers adr-006
      decision 13 excludes by name are not compared, and this list names none of them.
    - **A header the list does not name is not compared** (Owner decision, adr-006 decision 13), whatever its
      value, including one the platform's `fetch` adds by itself.
    - **Adding a capability token fails the request part on purpose** (Proposed). When HDR-003 changes from absent
      to a value, every exchange for these routes no longer matches until it is recorded again from a server. That
      is intended: the token can change the form of the reply.
    - **Query and body** (Proposed). Neither `GET /api/config` nor `GET /api/workspaces` takes a query parameter, and
      the client sends none on `GET /api/agents`, so the check expects none: no `workspace_slug`, `workspace_id`,
      `include_archived` or paging parameter. No route of this list sends a body, so no varying request field is
      named, and the list is complete for the check.
    - **Reply fields that vary between runs on `GET /api/agents`** (Proposed), for the reviewer's criterion: `id`,
      `workspace_id`, `runtime_id`, `owner_id`, `archived_by`, `created_at`, `updated_at`, `archived_at`, `skills[].id`,
      `invocation_targets[].target_id`, and `avatar_url`, whose default form differs between the bounds and which may be
      signed (Reported, upstream bounds; Observed, agent list, for the forms). `status`, `runtime_availability` and
      `runtime_bound` are state, not varying fields. No response header is compared; the only one that holds across
      this route's outcomes is `Content-Type`, `application/json` except on the two `401`s (Observed, agent list).

    - **An outcome found not producible while recording** (Proposed). The work that records the exchanges
      reports it with what was tried. It enters this list only by a further change to this record, reviewed like
      this one, and never in the change that adds the recordings. Until then the outcome stays owed, and the
      claim for these routes is not met at that bound.
    - **When a bound moves** (Proposed). An outcome listed as absent at the lower bound becomes owed there once
      the lower bound reaches its first release, unless another reason in its row still holds. OUT-009 keeps its
      operator-setting reason at every bound until adr-006 decision 22 gives the server that setting.

### The agent list

31. **The agent list is one read of `GET /api/agents`, whole, for the workspace named by `X-Workspace-ID`**
    ([prd-007](prd-007-first-release-agents.md#choose-a-workspace-and-read-its-agents)). Its facts carry the
    grades defined under [Evidence and its grades](#evidence-and-its-grades): **Reported, upstream bounds**, one
    reading of the server at the two bound commits; **Observed, agent list**, a black-box run on 2026-12-22; and
    **Contract, upstream docs**, the upstream documentation read at the versions that run used. Release entries also
    cite the public release notes, which support or contradict an entry but set none. Where the Reported reading and
    the observation differ, this decision follows the observation and names the difference. A fact with none of these
    grades is open and listed under [Open Points of Decision 31](#open-points-of-decision-31).
    - **The request.** `GET /api/agents` with the headers of decisions 3 to 5, no query and no body. The server takes
      the workspace from the first of four selectors present: query `workspace_slug`, header `X-Workspace-Slug`, query
      `workspace_id`, header `X-Workspace-ID`. A lower selector is ignored, even when it names another workspace, and
      even when it is malformed (Observed, agent list, at both bounds; Reported, upstream bounds). The client sends only
      the last, so a query selector added by any other layer would silently override the workspace the user chose.
    - **No paging.** The reply is the whole list as a bare JSON array, oldest `created_at` first. `limit`, `offset`,
      `cursor`, `page` and any other parameter are ignored with `200`, and no paging header is sent (Observed, agent
      list; Reported, upstream bounds). The list needs no adapter of decision 17.
    - **Archived agents are left out.** Only the exact query `include_archived=true` adds them, with `archived_at` set
      and no `runtime_availability`; `1` and `TRUE` do not (Observed, agent list). The client does not send it
      (Proposed): the release lists the agents a person can still use.
    - **Who sees which agents.** An owner or admin sees every agent. A plain member sees the agents shared with the
      whole workspace or with them by name, and not another member's private agent (Observed, agent list; Contract,
      upstream docs). That a member also sees their own agents, and that background builder agents never appear, is
      Reported, upstream bounds, and was not observed. A guest sees only the agents they meet in their projects: `[]`
      before an agent was assigned to an issue in the guest's project, one entry after (Observed, agent list).
    - **The entry the list reads.** One schema per decision 16, with every other property dropped:

      | Field | Type | Notes |
      |---|---|---|
      | `id`, `workspace_id`, `name` | string | `id` and `workspace_id` are UUIDs |
      | `description` | string | Empty for a guest |
      | `avatar_url` | string or null | Several forms, below. Null is Reported, upstream bounds, and was not observed |
      | `status` | string | Open value set, below; empty for a guest |
      | `runtime_id` | string | Empty for a guest (Observed, agent list), and when no runtime is bound (Reported, upstream bounds; not observed) |
      | `runtime_bound` | boolean | `false` for a guest |
      | `runtime_availability` | string, may be absent | `online`, `unstable` or `offline`; when it is sent, below |
      | `owner_id`, `archived_at` | string or null | `owner_id` is null for a guest |
      | `created_at`, `updated_at` | string | A timestamp, or the empty string for a guest |

      Every entry also carries configuration the list does not read: instructions, skills, runtime and MCP
      configuration, and flags saying whether secrets are set. The values of custom environment variables are never
      included (Reported, upstream bounds).
    - **A guest's entry is reduced.** `id`, `workspace_id`, `name`, `avatar_url` and `archived_at` are kept. `status`,
      `created_at`, `updated_at`, `runtime_id` and the other strings are `""`, `owner_id` and `mcp_config` are null,
      and `runtime_bound` is `false` (Observed, agent list); the lists are empty and `runtime_config` is `{}`
      (Reported, upstream bounds). The one schema decodes both kinds of entry: an empty `status` decodes, and an empty
      `created_at` or `updated_at` is "not given", never parsed as a time. A guest's entry carries nothing that tells
      its state, and the list shows it as unknown (Proposed, from prd-007's rule for unfamiliar states).
    - **`avatar_url` has several forms**, and the client accepts each:
      - `emoji:` followed by a character, the default at Multica v0.15.0, such as `emoji:🐧` (Observed, agent list);
      - a path relative to the server's address, the default at Multica v0.17.1, such as
        `/api/agent-avatars/v1/525.png` (Observed, agent list);
      - for an uploaded picture, a path signed by the server, relative or behind its configured public address, or an
        unsigned storage address (Reported, upstream bounds; not observed);
      - any other text stored through the API, such as another site's address or a `data:` value (Reported, upstream
        bounds; not observed).

      A relative path is resolved against the server address of decision 1. Whether the app loads an absolute URL on
      another host is open. The default changed in Multica v0.15.1, by upstream commit `fe69d008` (read in source, not
      run). No migration of existing agents was found, and a person can still choose an emoji, so an `emoji:` value
      does not tell an old server from a new one; the client relies on no such reading.
    - **Two signals, not one presence value.** The upstream documentation separates availability, which "comes from the
      runtime — online, offline, or unstable", from workload, which "comes from runs — working, queued, or idle"
      (Contract, upstream docs). `queued` is a word of that page, never a `status` value.
      - **`status` is the agent's stored state.** Its known values are `idle`, `working`, `blocked`, `error` and
        `offline`; the update route accepted and echoed those five and refused `failed` with `500` (Observed, agent
        list). There is **no `failed` value**. It is decoded as an open union per decision 16, with the empty string
        of a guest's entry.
      - **`working` and `idle` follow the agent's tasks.** An agent turned `working` when a task was handed to its
        machine and `idle` again when the task ended; a failed run left it `idle`, not `error`, and a task only queued
        on an offline machine left it `idle` (Observed, agent list).
      - **`offline` in `status` is not machine liveness.** An agent created while its runtime was online read `idle`.
        One created while its runtime was **offline** read `offline` in the create reply, and kept reading `offline`
        after the runtime came back, until a task ran (`offline`, then `working`, then `idle`). An existing `idle`
        agent stayed `idle` through a disconnect (Observed, agent list). This **contradicts** the Reported reading
        that a new agent reads `idle` at once and that the server never writes `offline`; this record follows the
        observation. So `status` `offline` can outlive the machine coming back, and an agent whose machine is gone
        can still read `idle`. Whether the value is a stored default or computed cannot be told from outside.
      - **`blocked` and `error` have no known server basis.** Neither appeared in any observed flow, a failed run
        included (Observed, agent list), and the Reported reading is that only a caller of the update route sets
        them. A few flows do not prove "never", so the reading stays Reported, not confirmed.
      - **Machine liveness.** `runtime_availability` is sent to a plain member, for an active agent whose runtime is
        private to someone else: `online`; `unstable` while the runtime is offline and was last seen under 5 minutes
        ago; `offline` after that (Observed, agent list, the change between 280 s and 300 s after `last_seen_at`;
        Contract, upstream docs, "recently lost"). Like `status`, it is decoded as an open value set per decision 16:
        any other value, the empty string included, decodes and is kept as unknown. An owner or admin never gets it (Observed, agent list), so **for an
        owner or admin this route carries no machine liveness at all**, and an agent's `idle` cannot be read as its
        machine being online. `GET /api/runtimes` gives each runtime's `status`, `online` or `offline`, and
        `last_seen_at` (Observed, agent list). Decision 32 specifies that route and how an agent's `runtime_id` joins it.
        Whether the agent list then shows offline to an owner or admin is left to LNSD to schedule. That a
        member whose runtime is visible to them gets no `runtime_availability` either, and that `runtime_bound` `false` means no machine at all, are Reported,
        upstream bounds, and were not observed.
    - **What each word of prd-007 rests on.** *Proposed, except where the row says open.* The rows apply in order,
      and the first that matches an entry decides it, so machine liveness comes before `status`.

      | Order | When the entry has | The list shows |
      |---|---|---|
      | 1 | `status` `""`, a guest's entry | unknown |
      | 2 | `runtime_availability` `offline`, or `runtime_bound` `false` (Reported only) | offline |
      | 3 | `runtime_availability` `unstable` | **Open** (Open Points of Decision 31) |
      | 4 | `runtime_availability` present with a value other than `online`, `unstable` or `offline`, `""` included | unknown |
      | 5 | `status` `working` | working |
      | 6 | `status` `idle` and `runtime_availability` `online` | idle |
      | 7 | `status` `idle` and no `runtime_availability`, as every entry an owner or admin reads | **Open**: this route gives no machine liveness, so idle cannot be claimed as online (Open Points of Decision 31) |
      | 8 | `status` `offline`, `blocked` or `error` | **Open**, for LNSD to decide (Open Points of Decision 31): `offline` in `status` is not liveness, and blocked and failed have no known server basis |
      | 9 | Any `status` outside the five known values | unknown |

      prd-007's blocked and failed, the agent error state, have no row of their own: no `failed` value exists, and
      neither `blocked` nor `error` was seen written by the server. This table does not resolve blocked and failed. prd-007 promises both words; the server gives the client no
      basis for either, so the promise, the mapping or both may change, and that is LNSD's decision. The open points
      list what each choice would change.
    - **Releases of the parts the list relies on** (decision 29). Every entry is **"present by"**, unconfirmed: the
      first release holding each part's wire literal was read, the release before it was not, and no earlier release
      was run (Reported, upstream bounds). Release notes, read for all 189 `v*` releases, support some entries and are
      silent on the others.

      | Part | Entry | Release notes |
      |---|---|---|
      | `GET /api/agents`, and the `status` value set | Present by Multica v0.1.8 | Silent |
      | Header `X-Workspace-ID` | Present by Multica v0.2.1 | Silent |
      | Archived agents left out of the default list | Present by Multica v0.1.16 | **Disagree** with the Reported reading, which places `include_archived` by Multica v0.1.15: archiving arrives in v0.1.15, "hide archived agents from default list" in v0.1.16. v0.1.16 holds under both, though v0.1.16 itself was not read; running v0.1.15 settles it |
      | `working` and `idle` derived from tasks | Present by Multica v0.2.18 | Support: "refresh agent status from active tasks" |
      | `403` `token is bound to a different workspace` | Present by Multica v0.3.8 | Silent |
      | Visibility by `permission_mode` | Present by Multica v0.3.36 | Weak: only a fix mentions it there, so it may be older |
      | `runtime_bound` | Present by Multica v0.4.17 | Silent |
      | `runtime_availability` | Present by Multica v0.4.40 | Silent |
      | A guest's reduced entry | Present by Multica v0.12.0 | Support: the guest role scoped to shared projects |

      *Context, not entries*, as decision 29 treats parts other decisions name: the client does not rely on the slug
      selectors, the query `workspace_id` or either `400`. The Reported reading places the slug selectors and the `400`
      for no selector by Multica v0.2.1, where the notes support only the resolution of `X-Workspace-Slug` and are
      silent on the `400`, and `invalid workspace_id` by Multica v0.2.19, where the notes are silent.

      Every entry is at or before the lower bound, Multica v0.15.0, so the route exists there as adr-006 decision 9
      requires, and no outcome of decision 30 for this route is absent at the lower bound. The release of the `404`
      `workspace not found` is not recorded and is owed. The client reads no `skills`, so `skills[].restricted`,
      reported from Multica v0.17.0, carries no entry.
    - **Feature-off replies.** Decision 11 asks the work that adds a route to name every feature-off `403` it can
      return, or "none". The outcome list of the Reported reading names none, but that reading was not asked about
      feature-off replies, so the answer is open and the feature-off list stays empty.
    - **No capability token.** The evidence names no `X-Client-Capabilities` token this route reads, so decision 4's
      list stays empty.

### The runtime list

32. **The runtime list is one read of `GET /api/runtimes`, whole, for the workspace named by `X-Workspace-ID`, and the
    app groups its entries into computers.** The server lists one entry per tool on a computer; the person thinks of the
    computer. The facts carry two grades: **Reported**, read in `multica-ai/multica` under `server/` at `2e230d5`
    (v0.15.0) and `1d0a818` (v0.17.0); and **Observed**, seen on 2026-12-25 on the disposable server of adr-006
    decision 22 at both bounds, with the app's own live connection. A fact that could not be observed is under
    [Open Points of Decision 32](#open-points-of-decision-32).
    - **The request.** `GET /api/runtimes` with the headers of decisions 3 to 5, no query and no body. The reply is a bare
      JSON array with no paging. The app never sends `owner=me`, which would narrow the list to the caller's own. It asks
      the platform to keep no copy of the reply, as for the agent list, since sign-out does not reach that cache.
    - **Who sees which entries.** An owner or admin sees every runtime of the workspace. A plain member sees their own and
      those shared with them or with the workspace: `[]` while the owner's two were private, one entry once one of them
      was shared (Observed). A guest always gets `200` with `[]`, never a refusal (Observed), so a guest needs no case of
      their own: the list is empty. An account that is not a member gets the `404` of OUT-039 (Reported).
    - **The entry the app reads.** Every other property is dropped, `device_info`, `visibility` and `shared_with`
      included.

      | Field | Type | Present by, unconfirmed (decision 29) |
      |---|---|---|
      | `id`, `name`, `runtime_mode` | string | Multica v0.1.8 |
      | `status` | string, open: `online`, `offline` | Multica v0.1.8 |
      | `provider` | string, the tool | Multica v0.1.8 |
      | `daemon_id` | string or null | Multica v0.1.8 |
      | `last_seen_at` | string or null | Multica v0.1.8 |
      | `owner_id` | string or null, a user ID | Multica v0.1.21 |
      | `custom_name` | string or null, the name a person gave it | Multica v0.3.41 |
      | `metadata.version` | string, the tool's own text | Multica v0.1.8 |
      | `metadata.cli_version` | string, the Multica version on the computer | Multica v0.1.14 |

      Each release is the first tag whose reply type, or for the two versions whose registration code, holds the literal.
      `GET /api/runtimes` and `daemon:register` are present by Multica v0.1.8, and the guest's empty reply by v0.12.0.
      Every entry is below the lower bound. `metadata` is untyped, so a missing or oddly shaped one, or a version that is
      not text, leaves that value out. So does any other field below the first two rows. An unknown `status` is kept as
      unknown, and an unreadable entry never hides the others (decision 16).
    - **What makes a computer.** Entries that share `runtime_mode` and `daemon_id` are one computer. An entry with no
      `daemon_id` is a computer of its own. The name is never part of the key: two computers may share a host name, and a
      renamed one is still the same. A computer is online when any of its tools is.
    - **Agents join by `runtime_id`.** An agent's `runtime_id` is the `id` of an entry of this list (Observed, and
      recorded by OUT-045). The agents on a computer therefore come from the agent list with no further request.
    - **The live message.** `daemon:register` says to read the list again and carries no runtime. It reached the app's
      live connection, as an owner and as a plain member, within 60 ms of each of these (Observed):
      a computer connects, the server marks a silent one offline, one comes back by a heartbeat alone, one stops cleanly,
      and a runtime is renamed, shared or removed. An entry is never edited from a message.
    - **Offline is late.** The server marks a computer offline only after it has been silent for a while: 170 s after its
      last sign of life at v0.17.0 and 200 s at v0.15.0 (Observed, one run each). The tools of one computer can go offline
      in separate sweeps 30 s apart, and the computer reads online until the last. The app adds no guess of its own.
      A computer that stops cleanly reads offline at once.
    - **A guest has no live connection** (Observed: it stops as not available in the workspace). Their list is empty
      either way, and it loads on start, on a return and when the network comes back.
    - **Feature-off replies and capability tokens.** None was found for this route (Reported).
    - **Its outcomes**, which join the list of decision 30, each owed at both bounds:

      | ID | Outcome | How it is produced | Criterion before storing |
      |---|---|---|---|
      | OUT-045 | `200` to an owner, one entry per tool | After OUT-035, the owner registers a computer with two tools, their versions and a Multica version, then shares one of the two with the workspace by `PATCH /api/runtimes/{id}` `{"visibility": "public"}` | Both tools, with one `daemon_id`, a `metadata.version` and a `metadata.cli_version` each, and the runtime the agent of OUT-035 names |
      | OUT-046 | `200` to a plain member | The member of OUT-038, after OUT-045 | The shared tool and no other entry |
      | OUT-047 | `200` with an empty array to a guest | The guest of OUT-004, after OUT-045 | An empty array |

### The task snapshot

33. **What each agent is working on is one read of `GET /api/agent-task-snapshot`, whole, for the workspace named by
    `X-Workspace-ID`.** The grades are those of decision 32: **Reported**, read in `multica-ai/multica` under `server/` at
    `2e230d5` (v0.15.0) and `1d0a818` (v0.17.0), in `cmd/server/router.go`, `internal/handler/agent.go`,
    `internal/middleware/guest.go` and `pkg/db/queries/agent.sql`; and **Observed**, seen on 2026-12-25 on the disposable
    server of adr-006 decision 22 at both bounds.
    - **The request.** `GET /api/agent-task-snapshot` with the headers of decisions 3 to 5, no query and no body. The reply
      is a bare JSON array with no paging. The app asks the platform to keep no copy of it, as for the agent list.
    - **What it holds.** Every task of the workspace that waits or runs, and each agent's latest finished one (Observed). The
      app drops a finished task: no screen shows it yet.
    - **Who sees which entries.** Only tasks of agents the reader may see (Reported). A plain member gets the same shape as
      an owner (Observed). A guest always gets `200` with `[]` (Observed), never a refusal, so an empty reply tells a guest nothing: the app
      never says of a guest's reduced entry that nothing is running. An account that is not a member gets the `404` of
      OUT-039 (Reported).
    - **The entry the app reads.** Every other property is dropped when the reply is decoded: results, errors, comment
      text, trigger text, chat content and working directories among them.

      | Field | Type | Present by, unconfirmed (decision 29) |
      |---|---|---|
      | `id`, `agent_id` | string | Multica v0.1.8 |
      | `status` | string, open: `queued`, `dispatched`, `running`, `waiting_local_directory`, `deferred`, `completed`, `failed`, `cancelled` | Multica v0.1.8 |
      | `created_at` | string | Multica v0.1.8 |
      | `started_at` | string or null | Multica v0.1.8 |
      | `issue_id` | string, empty without an issue | Multica v0.1.8 |
      | `issue_identifier`, `issue_title` | string, may be absent | Multica v0.15.0 in this reply |
      | `kind` | string, open: `comment`, `direct`, `chat`, `autopilot`, `doc_comment`, `quick_create` | Multica v0.2.20 |
      | `restricted` | boolean, absent when false | Multica v0.8.2 |

      The route is present by Multica v0.2.20, and the guest's empty reply by v0.12.0. Only the first three fields are
      needed: without any other, the entry is still read. An unknown `status` is kept as unknown, and an unreadable entry
      never hides the others (decision 16).
    - **A task the reader may not see into** comes `restricted`, with its state, times and kind, and no issue (Observed).
      The app names it by its kind, in its own words, and never by an ID.
    - **Waiting and running.** `queued`, `deferred` and `waiting_local_directory` wait. `running` runs, and so does
      `dispatched`, a task its computer has taken and is preparing: the server calls the agent `working` for these two
      states and no other (Observed), so the agent's word and its tasks agree.
    - **The live messages.** A message of kind `task` says that a task was queued, taken, started or ended, and one of kind
      `agent` that who sees an agent may have changed. Either asks for the list again, and none ever edits it.
      `task:message`, `task:progress` and `task:usage` tell what a running task says or costs. They change no state and
      come many times a minute, so they ask for nothing. An owner and a plain member both receive `task:queued`, then
      `task:dispatch` with an `agent:status`, then `task:running`, then `task:completed` or `task:failed` with another
      `agent:status` (Observed). A guest's connection is refused (decision 31), so its screens do not depend on them.
    - **A failed task does not make its agent failed.** The agent is `idle` again as soon as the task ends (Observed), so
      the words Failed and Blocked come from the agent's own state alone.
    - **Feature-off replies and capability tokens.** None was found for this route (Reported).
    - **Its outcomes**, which join the list of decision 30, each owed at both bounds:

      | ID | Outcome | How it is produced | Criterion before storing |
      |---|---|---|---|
      | OUT-048 | `200` to an owner, a running and a waiting task | After OUT-047, the owner assigns the agent of OUT-035 an issue of a private project, and the agent's runtime takes and starts the task of OUT-037's issue | One `running` task with a `started_at` and one `queued`, each with its issue's identifier and title |
      | OUT-049 | `200` to a plain member | The member of OUT-038, who is not in that private project, after OUT-048 | The same tasks, the one of the private project `restricted` and with no issue |
      | OUT-050 | `200` with an empty array to a guest | The guest of OUT-004, after OUT-048 | An empty array |

### An agent's activity, runs and owner

34. **How the agents have been doing is one read of `GET /api/agent-activity-30d`, whole, for the workspace named by
    `X-Workspace-ID`.** The grades of decisions 34 to 36 are those of decision 32: **Reported**, read in
    `multica-ai/multica` under `server/` at `2e230d5` (v0.15.0) and `1d0a818` (v0.17.0), in `cmd/server/router.go`,
    `internal/handler/agent.go`, `internal/handler/workspace.go`, `internal/middleware/guest.go`,
    `pkg/taskfailure/failure.go` and `pkg/db/queries/agent.sql`; and **Observed**, seen on 2026-12-25 on the disposable
    server of adr-006 decision 22 at both bounds.
    - **The request.** `GET /api/agent-activity-30d` with the headers of decisions 3 to 5, no query and no body. The reply
      is a bare JSON array with no paging. The app asks the platform to keep no copy of it, as for the agent list. It is
      sent once for the workspace, never once per agent.
    - **What it holds.** One entry for each agent and UTC day on which a run ended, over the last 30 days. A run counts on
      the day it ended, and one still going counts nowhere. A day with none has no entry (Reported).
    - **Who sees which entries.** Only those of agents the reader may see, in the same shape for a plain member as for an
      owner. A guest gets `403` (Observed), so a guest is shown no such part and no error.
    - **The entry the app reads.** All of it is needed. An entry that cannot be read is counted, as decision 16 asks. The
      entries are added up and it may be of any agent, so with one the app shows no sum, and says that it cannot.

      | Field | Type | Present by, unconfirmed (decision 29) |
      |---|---|---|
      | `agent_id` | string | Multica v0.2.20 |
      | `bucket_at` | string, midnight UTC of the day | Multica v0.2.20 |
      | `task_count`, `failed_count` | number | Multica v0.2.20 |
      | `completed_count` | number | Multica v0.4.44 |
      | `duration_ms`, `duration_count` | number | Multica v0.6.0 |

    - **The duration is a total.** `duration_ms` adds up the runs of the day that have a start and an end, and
      `duration_count` is how many those are (Reported). Their quotient over the week is a mean. A typical time cannot be
      had from it, since one long run moves it, so the app says "on average" and never "usual".
    - **The share that succeeded** is completed runs over completed and failed ones. A cancelled run is in the total alone.
    - **The live messages.** `task:completed`, `task:failed` and `task:cancelled` say that a run ended, and ask for the read
      again. An owner and a plain member receive the first two (Observed, decision 33). The third is Reported.
    - **Feature-off replies and capability tokens.** None was found for the routes of decisions 34 to 36 (Reported).
    - **Its outcomes**, which join the list of decision 30, each owed at both bounds:

      | ID | Outcome | How it is produced | Criterion before storing |
      |---|---|---|---|
      | OUT-051 | `200` to an owner | After OUT-050, the agent of OUT-035 has one completed, one failed and one cancelled run | One entry for the agent, with 3 runs, 1 completed, 1 failed and 1 cancelled |
      | OUT-052 | `200` to a plain member | The member of OUT-038, after OUT-051 | The same entry |
      | OUT-053 | `403` to a guest | The guest of OUT-004, after OUT-051 | `403` |

35. **An agent's latest runs are read in pages from `GET /api/agents/{id}/tasks`, when its page opens.**
    - **The request.** The agent's ID in the path, `X-Workspace-ID`, `limit`, and from the second page `before`. The server
      gives at most 200 entries a page (Reported). The app asks the platform to keep no copy of the reply.
    - **Paging.** The reply is a bare JSON array, latest created first. The header `X-Agent-Tasks-Next-Cursor`, present by
      Multica v0.6.0, holds the next page's `before` and is absent on the last page (Observed). The app sends it back as
      it came.
    - **Runs that ended.** The array also holds runs that wait or go on, and is in the order they were created, not ended.
      The app keeps those that ended, in the order they ended, and reads on until it has as many as the page shows. A run
      that was created long before it ended can therefore join the list only when an older page is read.
    - **Where it departs from decision 17.** A page is that decision's part, but the list goes on differently in two ways.
      Asking for more reads again from the first page and not from the last cursor: a run on a page already read may have
      ended since, and would otherwise be missing between newer and older ones. And more is asked for by "Show more", not
      on reaching the end: the list is a section in the middle of an agent's page, with About under it.
    - **Who sees which entries.** Whoever may open the agent. A plain member gets the same shape. A run in a private
      project the reader is not in comes `restricted`, with its state, times, kind and failure reason, and neither an issue
      nor a text (Observed). A guest gets `403` (Observed), as does a member for a private agent they may not open
      (Reported).
    - **The entry the app reads.** Every other property is dropped when the reply is decoded, **the server's `error` text
      and the run's `result` among them**, so neither can be shown, kept or logged.

      | Field | Type | Present by, unconfirmed (decision 29) |
      |---|---|---|
      | `id` | string | Multica v0.1.8 |
      | `status` | string, open, as in decision 33 | Multica v0.1.8 |
      | `created_at` | string | Multica v0.1.8 |
      | `started_at`, `completed_at` | string or null | Multica v0.1.8 |
      | `issue_id` | string, empty without an issue | Multica v0.1.8 |
      | `failure_reason` | string, open, absent without one | Multica v0.2.14 |
      | `kind`, `trigger_summary` | string, may be absent | Multica v0.2.20 |
      | `restricted` | boolean, absent when false | Multica v0.8.2 |

      Only `id` and `status` are needed. An unreadable entry never hides the others (decision 16).
    - **Naming a run.** An entry carries its issue's ID and neither its identifier nor its title (Observed). The app names
      it from the tasks copy when that holds the issue, else by `trigger_summary`, else by its kind. It sends no request
      for an issue. `trigger_summary` is the start of a comment, up to 200 characters, so it can hold Markdown and a
      mention with an ID in it: the app shows a link's words and drops its target.
    - **Why a run failed.** `failure_reason` is one word of an open set. The app has its own sentence for each it knows. For
      any other, `agent_error.unknown` included, it shows the outcome alone.
    - **Its life.** A read belongs to the page that asked, and stops when the page closes. The runs are held in memory for
      that page alone. A message that a run of this agent ended asks again, as does a connection that returns.
    - **Its outcomes**, each owed at both bounds:

      | ID | Outcome | How it is produced | Criterion before storing |
      |---|---|---|---|
      | OUT-054 | `200` to an owner, with a next page | After OUT-053, two runs a page | Two entries and the header |
      | OUT-055 | `200` to an owner, the last page | The `before` of OUT-054 | One entry and no header |
      | OUT-056 | `200` to a plain member | The member of OUT-038 | Three entries, the ones of the private project `restricted` and without a text |
      | OUT-057 | `403` to a guest | The guest of OUT-004 | `403` |

36. **An agent's owner is named from one read of `GET /api/workspaces/{id}/members`.**
    - **The request.** The workspace's ID in the path, no `X-Workspace-ID`, no query and no body. The reply is a bare JSON
      array with no paging, and the app asks the platform to keep no copy of it.
    - **The entry the app reads.** `user_id` and `name`, both present by Multica v0.1.8. The email address, the role, the
      picture and the rest are dropped when the reply is decoded.
    - **Who sees which entries.** An owner and a plain member get every member. Guests are left out unless the client says it
      knows that role, which this one does not. A guest gets the members too (Observed), but their agent entries name no
      owner, so nothing is shown from it.
    - **The agent's fields.** `owner_id` and `max_concurrent_tasks` of the entry of decision 31, both present by Multica
      v0.1.8. A guest's reduced entry carries neither in a usable form.
    - **The live messages.** One of kind `member` asks for the list again (Reported).
    - **Its outcomes**, each owed at both bounds:

      | ID | Outcome | How it is produced | Criterion before storing |
      |---|---|---|---|
      | OUT-058 | `200` to an owner | After OUT-057 | The owner and the member of OUT-038, each with a name |
      | OUT-059 | `200` to a plain member | The member of OUT-038 | The same two |
      | OUT-060 | `200` to a guest | The guest of OUT-004 | The owner and the member among the entries |

### Squads

37. **The squads are one read of `GET /api/squads`, whole, then one of `GET /api/squads/{id}/members` for each squad in
    it, all for the workspace named by `X-Workspace-ID`.** The grades are those of decision 32: **Reported**, read in
    `multica-ai/multica` under `server/` at `2e230d5` (v0.15.0) and `1d0a818` (v0.17.0), in `cmd/server/router.go`,
    `internal/handler/squad.go`, `internal/handler/squad_handoff.go`, `internal/service/squad_handoff.go` and
    `internal/middleware/guest.go`; and **Observed**, seen on 2026-12-26 on the disposable server of adr-006 decision 22
    at both bounds.
    - **The requests.** The headers of decisions 3 to 5, no query and no body. Each reply is a bare JSON array with no
      paging. The app asks the platform to keep no copy of either, since the list carries every squad's instructions. The
      rosters follow the list, four at a time, so that every squad opens offline.
    - **The order.** The list has the oldest squad first and leaves archived ones out. A roster is in the order its members
      joined. The app shows the leader first and never sorts otherwise.
    - **Who sees which entries.** A plain member gets the same as an owner (Observed). A guest gets an empty list, and `403`
      for a roster (Observed). So the app tells a guest that there are no squads, and asks for no roster.
    - **The entries the app reads.** Every other property is dropped, the list's preview of three members among them.

      | Field | Type | Present by, unconfirmed (decision 29) |
      |---|---|---|
      | `id`, `name`, `leader_id` | string | Multica v0.3.0 |
      | `member_count` | number | Multica v0.3.8 |
      | `description`, `instructions` | string | Multica v0.3.0 |
      | `handoff_mode` | string, open: `leader`, `direct` | Multica v0.13.0 |
      | `avatar_url` | string or null, in the forms of [adr-020](adr-020-agent-pictures.md) decision 2 | Multica v0.3.0 |
      | `member_type` | string: `agent`, `member` | Multica v0.3.0 |
      | `member_id` | string, an agent's ID or a person's user ID | Multica v0.3.0 |
      | `role` | string a person wrote, may be empty | Multica v0.3.0 |

      The first two rows and a member's type and ID are needed. A member of another type cannot be read: it is counted, and
      the app says nothing of the squad's state (decision 16). An unknown `handoff_mode` is said to be unknown.
    - **The leader is always an agent** (Reported), and is a member with the role `leader` from the start (Observed).
    - **The limits of a direct handoff are fixed in the server and sent by no route.** Two members pass an issue back and
      forth 3 times at most, and an issue changes hands 20 times in 24 hours, present by Multica v0.13.0 (Reported). The app
      states both, so they are checked again each time the range moves.
    - **A roster the server refuses costs its own squad alone**, as with a `403` or a `404`. The list is saved with the
      rosters that loaded. That squad keeps the last roster it had, with that one's date, or has none. A failure that may
      pass, such as a lost connection, a time-out, a `429` or a `5xx`, ends the whole read, and so does a refused sign-in.
      The earlier copy stays as it was, and the read is tried again as a failed list is (decision 12). So one roster that
      keeps failing this way keeps every squad at the earlier copy, or unloaded when there is none.
    - **When they are read.** Where the agents are, and again when the list or a squad opens, when either is pulled down,
      when Autopilots, which names the squads that run them, is pulled down, when a connection returns, and on a message of
      kind `squad`. Opening Autopilots sends no request for them. `squad:created`, `squad:updated` and `squad:deleted`
      tell of a squad, and a member added, removed or given another role sends `squad:updated` (Reported).
    - **What a member is doing comes from the agent list and the tasks** (decisions 31 and 33). A message about an agent or a
      task sends no request for squads.
    - **Feature-off replies and capability tokens.** None was found for either route (Reported).
    - **Its outcomes**, which join the list of decision 30, each owed at both bounds. The list to a guest is OUT-066,
      recorded for the autopilots:

      | ID | Outcome | How it is produced | Criterion before storing |
      |---|---|---|---|
      | OUT-070 | `200` to an owner | After OUT-066, the owner makes a second squad led by the agent of OUT-035, writes its instructions and adds the member of OUT-038 with a role | The squad last, with 2 members, its leader, its instructions and a mode |
      | OUT-071 | `200` to a plain member | The member of OUT-038 | The same squad last |
      | OUT-072 | `200` to an owner, the roster | The squad of OUT-070 | The agent as `leader`, then the member with the role |
      | OUT-073 | `200` to a plain member, the roster | The member of OUT-038 | The same two |
      | OUT-074 | `403` to a guest, the roster | The guest of OUT-004 | `403` |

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
| PAR-009 | Loading text delay: before a loading state or a refresh shows its text | 1 s | Independent of the live pause delay in PAR-008 | prd-007 Refresh and recover |
| PAR-010 | Live updates resume, from a working connection: the guaranteed bound, with no device signal | 30 s | Counted, as SC-005 counts, from the moment the phone has a working connection again, and holding when the first dial succeeds: 15 + 5 to notice the drop, 1.2 s of back-off with jitter, then up to 8 s to connect, 29.2 s. A return after a minute in the background, SC-005's second case, takes the wall-clock path of decision 23: the client dials at once and shows running within 8 s (PAR-004) once the dial succeeds. A return within PAR-012 through the immediate ping that gets no `pong`: 5 + 1.2 + 8 = 14.2 s. A first dial that fails means the server did not accept the connection in time; the back-off continues, and no limit bounds that. With a signal, a few seconds are expected; that is not a second limit | SC-005 |
| PAR-011 | Live buffer high-water mark | 1 MiB | About ten times the largest frame a v0.17.0 server sent the device: 101,062 bytes, for an agent created with 100,000 characters of instructions. An `agent:status` frame was about 1 KB or less (Observed) | FR-045 |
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
- **Known limit: a lost "not available in this workspace" frame.** If such a frame is lost, a guest's live updates
  reconnect at the 30 s cap instead of stopping. None was lost on Android; iOS is not checked (DEF-001).
- **Known limit until the recorded-reply check: a lost "account disabled" frame.** If such a frame is lost, a
  disabled account's live updates reconnect at the 30 s cap instead of stopping, until DEF-002 records the
  disabled-account reply. A received
  frame stops them through decision 20's table, so the limit holds only when both the frame is lost and the reply
  is not yet recorded.
- **Every return from the background shows connecting, then running.** A short trip costs one ping; after more
  than PAR-012, the return costs a redial, and the feature for the data kept on the phone decides what is refreshed
  then.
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
  workspace, so a guest sees the stopped state for as long as they use that workspace, with text
  that says screens update when opened or refreshed.
- **A credential limited to another workspace asks the user to sign in again on the live connection**, which does
  not help; workspace selection can prevent it.
- **"Feature turned off" is not shown until a feature-off code is listed.** If the owner accepts the proposal
  that the list starts empty (decision 11), the feature-disabled message cannot be reached until a later route adds a code,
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
  | Older than Multica v0.6.3 | A passing failure of the server's membership lookup arrives as `not a member of this workspace` and stops live updates until the app starts or the workspace is chosen again |

  No minimum server version is set: the client cannot tell these servers apart without deciding support from the
  version, against FR-031 and capability-based gating. See adr-006 for the tested range.
- **The client's compatibility claim covers fewer failures than its mapping handles** (decision 30, Proposed). At both bounds it
  covers the replies of its routes and three shared failures: a refused credential, a `403` with no code and a
  failed lookup. A refusal for too many requests, a deleted account, an account not allowed on the server, the
  replies that rest on HYP-001 and HYP-011, and the rules over no reply are shown beside the claim as not proven
  or not recordable.
  Their behaviour still has its tests with no network (decision 27); what is missing is a reply recorded from a
  server at a bound.
- **A method that fails holds the first release behind a change to this record** (decision 30, Proposed). Two
  of the eight owed outcomes rest on a method nobody has observed: OUT-003 and OUT-005. The methods of OUT-004,
  OUT-006, OUT-007 and OUT-008 were observed at both bounds, which shows only that they worked on that day. Each
  one that cannot be recorded stays owed until a further reviewed change to this record names it not producible
  or absent. Until then the claim is not met at that bound, and under
  adr-006 decision 13 no build on a semver tag that carries the client's routes is published. Accepting decision
  30 accepts that the first release can wait on such a change and on the owner's review of it.
- **The list changes only by a change to this record** (decision 30, Proposed). A capability token, a new route or a settled hypothesis
  changes decision 30 first, and the recordings follow it.
- **An owner or admin gets no machine liveness from the agent list** (decision 31). Their entries carry no
  `runtime_availability`, so neither idle as online nor offline can be claimed for them from this route, and row 7
  of decision 31's table stays open for them. On Cloud the person is usually the owner, so this is the common case. A
  plain member gets the signal inline on agents whose runtime is private to someone else. Decision 32 now gives the
  runtime route and the join that showing offline to an owner or admin needs; LNSD schedules that change.
- **The task snapshot is one more read on every start and switch, and on each `task` or `agent` event that can change it**
  (decision 33). Its size grows with the tasks that wait, not with the workspace's history.
- **The activity and the members are two more reads on every start and switch** (decisions 34 and 36), so an agent opened
  offline has its week and its owner. The activity is read again each time a run ends, at most once a second.
- **Opening an agent sends a request**, for its runs alone (decision 35). The rest of its page never waits for it.
- **The squads are one read and one more for each squad** (decision 37) on every start and switch, each time their list or
  a squad opens, and on each `squad` event. A workspace with 30 squads costs 31 small requests, four at a time.
- **The runtime list is one more read on every start, switch and `daemon` event** (decision 32), beside the agent list.
  An event of that kind asks for both. The replies are small, with no instructions in them.
- **prd-007's blocked and failed have no server basis** (decision 31). The agent list cannot tell either state from
  what the server sends today. Keeping the promise, narrowing it or deriving the states another way is LNSD's
  decision, and the checks of prd-007 that name these words change with it.
- **A non-member and a missing workspace look the same** (decision 31). Both get `404` `workspace not found`, so the
  app tells both as not found and learns which only from a complete workspace list, as prd-007 asks.
- **The whole agent list comes in one reply.** No paging means no partial list and no duplicate. **Risk:** each
  entry carries instructions, MCP configuration and skills the list does not read, so a large workspace costs one
  large read, and whether it fits the wait limit of PAR-001 on a slow connection is not measured.
- **Three agent-list rows rest on setup requests read in upstream source** (decision 30, Proposed): making an agent
  (OUT-035), assigning an issue (OUT-037) and adding and sharing for a member (OUT-038). A later bound may change
  them, and each is read again when a bound moves.
- **A recorded release can be wrong without changing what the user sees.** It decides nothing, so an error in it
  misleads a reader, not a screen, and the unconfirmed entries say where it may be wrong.

## Supporting evidence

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
- **Reported, upstream bounds**: the behaviour of `GET /api/agents` and the `status` it reports, read once in the
  server's source at `multica-ai/multica@2e230d5e40549caa4ccafa71fb444274dfaccfbd` (v0.15.0) and
  `multica-ai/multica@1d0a81802feb37dd60091fd7c365a6035c1ed99e` (v0.17.0) on 2026-12-22, with a note that
  Multica v0.17.1 (`bfdc2dcd86e9fbc7831f6d7e42c570aa1a876f5b`) behaves the same on this route. It is a behavioural
  report under adr-006 decision 1; its file and line citations sit in a separate research record that this record
  does not use. Its first releases come from a scan of all 189 `v*` release tags, without a read of the release
  before each first hit.
- **Observed, agent list**: a black-box run on 2026-12-22 of `ghcr.io/multica-ai/multica-backend` at `v0.15.0`
  (reporting `2e230d5e40549caa4ccafa71fb444274dfaccfbd`) and `v0.17.1` (reporting
  `bfdc2dcd86e9fbc7831f6d7e42c570aa1a876f5b`), each on `pgvector/pgvector:pg17`, bound to 127.0.0.1, with an owner,
  an admin, a member, a guest sharing one project, and a non-member; runtimes from the `multica` CLI v0.17.1
  `daemon start`, whose tasks failed at once for want of a tool login. No server code or tests were read. Routes used
  only to set the run up are not claims on them. Like decision 30's black-box runs, it shows what those servers did
  that day; with upstream documentation (`agents.mdx`, `members-roles.mdx` and `daemon-runtimes.mdx` at
  `v0.15.0` and `v0.17.1`, graded Contract, upstream docs) and release notes, it confirms or contradicts the Reported reading.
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
| Multica server source at the two bounds | `GET /api/agents`: selectors, visibility, reply shape, `status`, liveness, outcomes and first releases | `2e230d5` and `1d0a818` (Reported, upstream bounds) |
| Disposable servers at `v0.15.0` and `v0.17.1` | The same, black-box, and the contradiction on `status` `offline` | 2026-12-22 (Observed, agent list) |
| Multica docs, agents, members and roles, daemon and runtimes | Availability and workload as two signals; who sees which agent; when a runtime reads recently lost | `apps/docs/content/docs/` at `v0.15.0` and `v0.17.1` (Contract, upstream docs) |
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

## Deferred

Each item below is open until its check runs. This record does not wait for it; the behaviour stated is what holds
until then. Whether a test account or a self-hosted test server is supplied for these checks is the owner's
decision, and is open.

| ID | What is open | Check | Requirements | Behaviour until the check runs |
|---|---|---|---|---|
| DEF-001 | On React Native, after the Android run below: `fetch` honouring an abort, and every item on iOS | On a device: repeat the abort experiment; on iOS also repeat each row of the [Android run](#device-run-of-def-001) | FR-004, FR-006, FR-008, FR-045, FR-048, FR-050, FR-051, FR-059 to FR-062, FR-065, FR-066, FR-076, FR-077, FR-078 to FR-080, SC-005, SC-009, SC-010 | An unaborted reply is discarded. On iOS, a lost error frame is caught by the classifying request of decision 20, except two, which reconnect at the back-off cap: a lost FR-066 frame, and a lost FR-076 frame until DEF-002 records the disabled-account reply. Unanswered protocol pings show as repeated reconnects. A timer that does not run costs battery only, since the wall clock decides on return. After a wake with the app in the foreground, a dead connection is found by decision 22's ping within PAR-006 plus PAR-007; a wake that returns the app through `AppState` follows decision 23. A failed binding is replaced by hooks over `ManagedRuntime` |
| DEF-002 | Replies to a signed-in user, the 403 discriminators of HYP-001, other 401 sentences, a 4xx after an applied change (HYP-008), whether the server answers 408 (HYP-011), and Cloud's rate-limit headers, recorded live | The recorded-reply check of the build, read as decision 30 proposes (Proposed): a one-off observation from any server that can reach the state, Multica Cloud included, kept as a fixture under adr-006 decision 4; it stands for no bound and is no part of adr-006's recorded-exchange check | FR-010, FR-016 to FR-025, FR-033, FR-034, FR-057, FR-058, FR-076, SC-003, SC-012 | Unknown properties are dropped; a 403 with an unrecognised `code`, or with none, that matches no row is "not allowed"; any other 401 is signed out; any 4xx other than a keyed 409 or a 408 is a known refusal; a 408 on a change is an unknown outcome; a 429 without `Retry-After` gives no time |
| DEF-003 | `GET /api/config` from a default self-hosted build, live | The same check against a self-hosted server | FR-003, FR-029, NFR-006, SC-002 | Every absent flag is unsupported |
| DEF-004 | The frame for a malformed workspace identifier after a valid token | The recorded-reply check of the build (DEF-002) dials once with a malformed identifier and records the frame. Until then it is an accepted assumption: the app dials only with an identifier from the workspace list, so the case should not arise | FR-077 | An unrecognised reason pauses and reconnects |
| DEF-005 | The comment lookup by key, `GET /api/issues/{id}/comments/idempotent`: whether it exists, its replies, and whether it applies the same issue, parent and type fingerprint as the key check | A read of the server's contract by the Researcher, before the feature for comments is built | FR-057, FR-058 | Comment creation counts as offering no lookup; an edit after an unknown outcome gets the check-first warning |
| DEF-007 | Whether a recorded release (decision 29) is shown to the user, as in "needs Multica v0.13.0 or later" where the app says a server is too old | The owner's decision; revisit if the release brief calls for it | None; FR-031 stands | No screen shows a recorded release |

### Device run of DEF-001

Run on 2026-12-22 on an Android emulator (API 37) with a debug build, against a self-hosted v0.17.0 server
behind a proxy that counted connections and requests (Observed). No phone and no iOS device was used.

| Check | Seen |
|---|---|
| Last frame before a drop (HYP-004) | An error frame followed at once by a TCP reset arrived in 5 of 5 drops |
| Network switch (HYP-005) | Wi-Fi to mobile data: redialled in about 0.5 s |
| Protocol pings (HYP-009) | All 6 answered over 5 min idle; one connection held, no reconnect, no list request |
| Timers in the background (HYP-010) | Do not run: the 30 s grace timer fired only on return, after 50 s away |
| Return after 50 s in the background | Live again in about 1 s. The paused back-off timer fired first, so one extra dial was opened and dropped |
| `@effect/atom-react` | Runs |

## Open Points of Decision 30

Each is open until the owner or the review settles it. Decision 30 does not choose for them.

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

## Open Points of Decision 31

Each is open until LNSD or the review settles it. Decision 31 does not choose for them.

- **blocked and failed** (for LNSD). prd-007 lists both. `status` has `blocked` and `error` values, but neither was
  seen set by the server, and no `failed` value exists. The choices, each changing prd-007's agent checks:
  - show blocked and failed only when a caller has stored `blocked` or `error` through the update route, knowing
    the server itself was not seen to set them;
  - drop both words from the release, so the list shows working, idle, offline and unknown;
  - derive them from another source, such as task status, which is not on this route and needs its own evidence.
- **`status` `offline` on a machine that is online** (for LNSD). A new agent on an offline runtime keeps reading
  `offline` after the runtime returns, until a task runs. Decision 31 never takes offline from `status`; what the
  list shows for such an agent, idle or unknown, is not decided.
- **`unstable`**. A runtime lost under 5 minutes ago reads `unstable`. prd-007 has no word for it; whether the list
  shows it as offline or as a word of its own is not decided.
- **Liveness for an owner or admin** (for LNSD to schedule). This route gives them none, so table row 7, an idle
  agent with no `runtime_availability`, has no answer. Decision 32 specifies `GET /api/runtimes` and the join it needs.
  What the agent list shows from them is not decided.
- **`status` `blocked`, `error` or `offline` with the machine online or unknown** (table row 8). Covered by the
  points on blocked and failed and on stale `offline`.
- **Absolute `avatar_url` on another host**. Decision 1 sends every ordinary request to one server address. Whether the
  app loads an avatar from another host, and on what terms, is a trust question not settled here.
- **Not exercised**: a member's own agent; a member whose runtime is visible to them; an agent with
  `runtime_bound` `false`; background builder agents; `skills[].restricted`; the `agent:status` live message;
  OUT-007 and OUT-022 on this route.
- **Feature-off replies of `GET /api/agents`**, which decision 11 asks for and the evidence does not answer.
- **First releases**. Each entry of decision 31 is "present by". Reading or running the release before each one,
  v0.1.15 first for archived agents, makes it "since" or moves it.
- **The release of `404` `workspace not found`**, which decision 29 owes.

## Open Points of Decision 32

- **Cloud and cloud runtimes.** Every observation is on a self-hosted server with computers registered by request, not by
  a running daemon. An entry with no `daemon_id` was not seen.
- **A computer shared by two accounts.** Entries of one `daemon_id` with different owners were not seen. The computer then
  has no single owner, and the app names none.
- **A runtime shared with a named member** (`shared_with`) is Reported, not observed.
- **First releases.** Each entry is "present by" until the release before it is run.

## Open Points of Decision 33

- **A real computer at work.** The tasks observed were taken and started by request, not by a running daemon, and Multica
  Cloud was not seen.
- **States not seen.** `waiting_local_directory` and `deferred` are Reported only.
- **First releases.** Each entry is "present by" until the release before it is run.

## Open Points of Decisions 34 to 36

- **A cancelled run's message.** `task:cancelled` is Reported, not observed.
- **A database whose time zone is not UTC.** The server cuts days in the zone of its database session. The published setup
  runs in UTC. Another zone would shift every day by the same hours.
- **First releases.** Each entry is "present by" until the release before it is run.

## Open Points of Decision 37

- **The live messages.** `squad:created`, `squad:updated` and `squad:deleted` are Reported, not observed.
- **First releases.** Each entry is "present by" until the release before it is run.

## Hypotheses to Confirm

Each is a design point that rests on an inference. A review may challenge any of them; each names what settles it.

| ID | Hypothesis | Rests on | Settled by |
|---|---|---|---|
| HYP-001 | The 403s for a disabled account, an app-uncovered credential and a role refusal can be told apart by `code` or sentence | Decision 11, FR-019 | The recorded-reply check (DEF-002), read as decision 30 proposes (Proposed) |
| HYP-002 | `effect@4.2.1`'s `Schema` has no built-in tolerant array decode, so per-item decoding is the project's | Decision 16 | The builder of the first resource, the workspace list: a read of `Schema`'s declarations or a small probe, before its schema lands |
| HYP-003 | `Stream.paginate` cannot hold list state across a failed part | Decision 17 | The builder of the first paged list: a probe of a failing page, before its adapter lands |
| HYP-004 | React Native's `WebSocket` delivers the last frame before reporting an abrupt drop | Decision 20; FR-050, FR-051, FR-065, FR-066, FR-076 | Holds on Android; iOS in DEF-001 |
| HYP-005 | `expo-network`'s listener fires on a switch between Wi-Fi and mobile data | Decision 21; the expected time of SC-005, not its bound | Holds on Android; iOS in DEF-001 |
| HYP-006 | Disposing a read atom when its screen leaves interrupts its request | Decision 24, FR-008 | The first build: a read of `@effect/atom-react`'s declarations before the first screen lands, then DEF-001. If false, the screen interrupts its reads itself when it leaves, through the same hooks; failing that, hooks over `ManagedRuntime` replace the binding (decision 24) |
| HYP-007 | A kept-alive action atom, or an action forked into an app scope, runs to its end after its screen leaves | Decision 25, FR-060 | Holds with `effect@4.2.1`: read in its atom registry, which never releases a kept-alive atom, and tested in `test/effect/action-atom.test.ts` |
| HYP-008 | No route answers a 4xx after applying a change, other than a 409 to a keyed request and a 408 | Decision 9, FR-010 | The recorded-reply check (DEF-002) |
| HYP-009 | React Native's `WebSocket` answers the server's protocol pings by itself | Decision 22, FR-045 | Holds on Android; iOS in DEF-001 |
| HYP-010 | Timers run while the app is in the background, so the grace period closes the connection; only battery depends on it | Decision 23 | False on Android; iOS in DEF-001 |
| HYP-011 | A proxy may answer 408 after passing a request on, so a 408 on a change leaves its outcome unknown; whether the Multica server answers 408 is not checked | Decisions 9 and 11, FR-010 | The recorded-reply check (DEF-002), read as decision 30 proposes (Proposed), for the server; for proxies, an accepted assumption with no check |

## Checklist

- [ ] Every request goes to the one server address of the server service, except the two kinds decision 1 names, and
  none carries `traceparent` or `b3`
- [ ] Every request carries the three `X-Client-*` identity headers with `mobile` as the platform, and a workspace
  request names its workspace by `X-Workspace-ID` only
- [ ] Every call decodes its reply with a hand-written `Schema` and passes every failure through the one shared
  mapping; no status code, server wording or reply content reaches a screen
- [ ] Every try carries a fresh random `X-Request-ID`, and the record names a request from the fixed list, never from
  its URL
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
- [ ] An action is keyed by what it does and its target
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
- [ ] The agent list sends `GET /api/agents` with `X-Workspace-ID` only, no query parameter, and reads the whole
  array with no paging adapter
- [ ] One agent schema decodes a member's and a guest's entry: an empty `status`, an empty `created_at` or
  `updated_at`, a null `owner_id`, and each `avatar_url` form
- [ ] Offline is never taken from an agent's `status` alone
- [ ] The runtime list sends `GET /api/runtimes` with `X-Workspace-ID` only and no query, and a missing or oddly shaped
  `metadata` leaves out only the versions
- [ ] Runtimes are grouped by `runtime_mode` and `daemon_id`, never by name
- [ ] The task snapshot sends `GET /api/agent-task-snapshot` with `X-Workspace-ID` only and no query, and nothing of a task
  beyond the table of decision 33 is decoded
- [ ] The activity is read once for the workspace, and with an entry that cannot be read no sum is shown
- [ ] A read of an agent's runs stops when its page closes, and neither `error` nor `result` is decoded
- [ ] Of a member, only the user ID and the name are decoded

## References

- [prd-007](prd-007-first-release-agents.md) - Source: First release and refresh behaviour
- [principle-validate-at-edge](../code/principle-validate-at-edge.md) - Related: The rule for decoding every reply
  at the edge
- [adr-006](adr-006-multica-compatibility.md) - Source: The recorded-exchange check, what a feature's
  document lists for it (decision 13), and the disposable server at each bound (decisions 22 to 25), which
  decision 30 answers
- [AGENTS.md](../../AGENTS.md#the-goal-the-experience-on-a-phone) - Source: The goal for the experience on a phone,
  which the client supports
