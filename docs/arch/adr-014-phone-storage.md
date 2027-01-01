---
name: "adr-014-phone-storage"
description: "Protect credentials and isolate offline copies through sign-in, server changes and upgrades. Load when storing or clearing phone data, or relying on the single active server."
type: "adr"
status: "proposed"
---

# What the App Keeps on the Phone

## Context

People reopen the app offline, leave it to read email and sometimes switch accounts on the same
phone. Waiting for the server on every launch makes the last list useless. A shared, unscoped
cache risks showing someone else's work. The owner settled the choices below on 2026-12-21.
The implementation and server evidence remain open.

## Decision

### Credentials and recovery

1. Keep only the credential in the phone's protected store. Exclude both stores from backup.
   Bind the secret to the issuing server and a unique sign-in. Write it first, then commit the
   reference in app storage. Discard orphaned secrets on startup. A missing secret opens signed-out
   recovery. A failed read leaves the session intact. Show dated data, withhold authenticated calls
   and retry on start or foreground return.

   - The protected store cannot list what it holds, so it also keeps the IDs of its secrets as one entry. When that
     list is there and cannot be read, the app replaces it by itself before it next saves a secret or signs out. The
     new list names the active sign-in, if there is one.
   - **One exception to discarding orphans:** secrets named only by the replaced list stay on the phone, where the app
     can no longer find them. One left by an interrupted sign-in can be a session the server still accepts.
   - A list the phone refuses to read, as while it is locked, may be healthy. It is never replaced.
2. Keep the session returned for an email code. Never mint a personal token. For a closed server,
   explain that sign-up is unavailable only if its reply establishes that.

   - **An account with two-step verification gets no session for its code alone.** The server answers 403 with the code
     `two_factor_required` and a challenge. That answer is the server declaration that covers `POST /auth/two-factor`
     (adr-006 decision 9): the server makes a challenge only to have it answered there
     (`server/internal/handler/two_factor.go` at `54933bffa71faefa01d14655274a40a8cbb6ca2d`). Call that route only with a
     challenge received so.
   - Keep the challenge in memory only, and treat it as no session: nothing is saved until the second step is passed. If
     Android ends the app meanwhile, the person starts again with a new emailed code.
   - Take a code of an authenticator app or a recovery code. The server also takes a passkey, which the app cannot offer:
     Android gives one only to an app that the server's own address vouches for.
3. On start and foreground return, try renewal with the session as the `multica_auth` cookie on
   `GET /api/me` only. Scope it to the issuer. Save a replacement only for the current sign-in.
   A failed renewal leaves the session intact. Let the next ordinary bearer request check it.
   Never decode a session to decide expiry.
4. Trim a pasted token, reject a missing `mul_` prefix locally, and verify it against the account
   endpoint before saving. Distinguish invalid credentials from insufficient access where possible.
5. Never renew a pasted token.

### Server and account changes

6. Keep at most one server active at any moment, with one connection to it and at most one sign-in.
   An active server may have no sign-in: during a first connection, or once its sign-in has ended.
   This is an invariant of the whole app, and other decisions and screens may rely on it. Separate app settings and the
   first-connection flag from server data.

   - The appearance record, how the person chose the app to look, is an app setting: it survives sign-out. It holds the
     mode, a theme for light and one for dark, the text size, the font and the style of the bar, each read on
     its own: one that is missing or unknown takes its default, costs the others nothing and is not written back.
   - Connection here means the link to the server, not the live connection of adr-004 decision 18,
     which is opened for one workspace. Losing that one does not make a workspace unreachable.
   - Every workspace the app lists belongs to the active server. The list, its order and the chosen
     workspace belong to that server and one account on it, as decision 10 stores them. Another
     account never inherits them.
   - Being reachable or not is a state of the server, never of one workspace. As far as the
     connection goes, workspaces differ only in what the phone holds of them. Losing access to a
     workspace is a change in what the sign-in can access, not in the connection.
   - Multica Cloud is not checked, so choosing it on a first run makes it the active server at the tap. A self-hosted
     server becomes active on **Continue**, after its checks. Both write the same record. That holds only while no
     server is active: with one active, signed in or not, the choice stages a replacement instead.
   - A replacement server stays pending through its checks and sign-in until decision 8 commits it.
     A failed check of a pending server says nothing about whether the active one is reachable.
     Withdrawing a token from a server being retired does not keep that server active.
   - Loading an image from another host without the credential is not a second server connection.
     Whether the app does so is not decided here.
   - The workspace switching design relies on this for a single offline message covering the whole
     list, and for one order to step through, wrap around and take the first workspace from. The
     designs of the app-wide connection status and of the screen that explains it rely on it to
     describe one server.
   - Allowing several active servers would reopen those designs as well as storage.
7. Send a credential only to its issuer. Server checks are anonymous. Signing in to a pending server
   runs on a session of its own, opened when it is staged. The email, code or token entered for it goes
   to that server only, while the active server keeps its session, its credential and its requests.
8. Stage a replacement under a separate key. Resume its sign-in after interruption. Cancel or
   failure discards only pending data. On success atomically commit the sign-in, switch the active
   pointer and retire the old key. Stop its requests and ignore late replies.

   - A pending server never holds a usable sign-in. Its secret is written only once that server has
     accepted it, and counts only with the write that switches servers. A failure or a restart before
     that write leaves the old server active and signed in, and the new secret is an orphan under decision 1.
   - What an interruption resumes is the pending server with its email and code-request time. The app
     opens on the active server, and choosing the pending one again goes on from there.
   - A refused code or token keeps the pending server, so the person can try again. Going back from its
     sign-in is the cancel that discards it. Closing the app is not.
   - Before the first sign-in there is no working account to return to, so the pending server is only the one
     chosen last. Going back keeps it with its email, and the app opens on its sign-in. Choosing another
     server discards it.
9. Signing out of a server or retiring it removes everything under its key, including diagnostics.
   Apply the token withdrawal procedure below before destroying its secret. Resume interrupted
   cleanup on startup. Never let old cleanup act on a new sign-in.

   - **One exception: starting over from an unreadable server list** (decision 17) destroys the secret with no
     withdrawal. The server's address is inside the text that cannot be read. The confirmation says that a pasted
     token keeps working until the person withdraws it on the server.
10. Store the selected workspace ID and dated list per server and account. Names can change or
    coincide. A successful complete list removes copies of workspaces no longer visible.
11. Confirm sign-out and remove the server with the account, as decision 9 does. Persist a cleanup
    marker first. Hide and remove account data and drafts, attempt token withdrawal, remove the
    credential, then the server with what is left under its key, the marker included. A server staged
    beside it goes too. Finish interrupted cleanup on startup. No server is chosen before it ends.

    For a pasted token, use one request budget for the complete token list, deletion and verification.
    Delete by ID only for one unambiguous prefix match across the entire list. An incomplete list,
    missing match or collision skips deletion. Only an invalid-credential refusal confirms withdrawal,
    including at the final account check. Suppress sign-in prompts from cleanup. If unconfirmed,
    warn that the token may still work and explain manual withdrawal. That server is gone from the
    phone by then, so keep its address with the app settings until the person dismisses the warning or
    chooses a server. Code sessions expire remotely and are cleared locally.

### Offline data and upgrades

12. Only a refusal of the current sign-in on an ordinary request ends the session. Remove its
    credential, mark it signed out and keep the copy readable. A deleted account gets an explanation
    without a prompt and loses its copy at next sign-in or sign-out. Disabled or disallowed accounts
    keep their stored state.
13. Compare server-issued user IDs before restoring data. Until identity is known, isolate new data
    under the sign-in ID. Restore the same account's place, or remove the previous account's data
    on a different identity. Never merge accounts by email.
14. Stamp reads and writes with server, sign-in and applicable workspace IDs. Discard late replies
    outside that scope before display or storage. Renewal preserves the sign-in ID.
15. Keep one dated agents copy per workspace without age expiry. Show its last successful load time.

    Keep one dated runtimes copy per workspace beside it, by the same rules, in a record of its own. The two load apart, so
    each has its own date, and a failed save of one never costs the other.

    - It holds, for each tool on each computer: its ID, its daemon's ID, its name and the name a person gave it, its mode
      and kind of tool, its state as sent, when it was last seen, its owner's user ID, and the tool's and Multica's
      versions. The computers are worked out from it when it is read, so a better grouping never needs a stored copy to
      change.
    - The owner's user ID is kept so that the app can say "You" offline. It names another member only by an ID, and is
      never shown.
    - Whatever removes the agents copy removes it: sign-out, another account, a workspace no longer listed, and a server
      replaced (decisions 9, 10, 11 and 13). A copy set aside as unreadable goes with them, and with the next
      save. A reply that arrives after that removal is not saved (decision 14).
    - The agents copy also keeps the ID of each agent's runtime, to match agents with computers. The field is optional and
      the format stays at version 1: a copy from an earlier build opens, and its agents belong to no computer until the
      next load.

    Keep one dated copy of the tasks per workspace beside them, by the same rules, in a record of its own.

    - It holds, for each task that waits or runs: its ID, its agent's ID, its state as sent, when it was created and
      started, and its issue's ID, identifier and title. A task with no issue the reader may see keeps its kind and whether
      it is restricted instead. A finished task is not kept.
    - **An issue's title is content**, the first the phone keeps outside the agents copy. No comment, chat message, trigger
      text, result or error of a task is decoded, so none can be kept, logged or put in diagnostics.
    - Whatever removes the agents copy removes it, a copy set aside as unreadable included, and a reply that arrives after
      that is not saved (decision 14). The next save replaces it whole, so the titles of an agent or a project the
      reader lost leave with it. A message about an agent asks for that save too. As with an agent's details, an offline
      phone keeps them, dated, until then ([adr-018](adr-018-agent-detail-copy.md) decision 7).
    - The format is version 1, and a build without this copy ignores the record.

    Keep one dated copy of the week and one of the members' names per workspace beside them, by the same rules, each in a
    record of its own.

    - The week holds, for each agent and UTC day of the last seven: how many runs ended, how many completed and how many
      failed, and the total and the number of their durations. The rest of the 30 days the server sends is dropped.
    - The names hold each member's user ID and name. The ID finds the owner of an agent and is never shown. **No email
      address and no role** is decoded, so none can be kept.
    - Whatever removes the agents copy removes both, a copy set aside as unreadable included, and a reply that arrives
      after that is not saved (decision 14). The next save replaces each whole.
    - Both formats are version 1, and a build without these copies ignores the records.

    Keep one dated copy of the skills per workspace beside them, by the same rules, in a record of its own.

    - It holds, for each skill the reader may see, in the server's order: its ID, its name, its description, when it was
      last changed, and the kind of place it was imported from. **No author, address it was imported from or list of who
      may see it** is decoded, so none can be kept. Its content and files are kept apart, as below.
    - Which agents use a skill is worked out from the agents copy when it is read, and never stored here. The two copies
      load apart: an agents copy older than the skills can name the agents it knows of, and never says that there are
      none.
    - Whatever removes the agents copy removes it, a copy set aside as unreadable included, and a reply that arrives after
      that is not saved (decision 14). The next save replaces it whole.
    - The format is version 1, and a build without this copy ignores the record.
    - The agents copy keeps, for each skill of an agent, its ID, its name, whether the agent uses it, and whether the
      reader may not open it. The format stays at version 1. A copy from an earlier build, which held the names alone,
      opens: its skills count as used, and are matched by name until the next load. An earlier build that meets the new
      form sets the agents copy aside and loads the list again.

    Keep one dated copy of the squads per workspace beside them, by the same rules, in a record of its own.

    - It holds, for each squad: its ID, name, description and instructions, its leader's agent ID, how many members it has,
      how work moves in it, and its emoji. A picture is a file ([adr-020](adr-020-agent-pictures.md) decision 14), and its
      address is never kept.
    - With each squad it holds who is in it, in the order they joined: whether each is an agent or a person, that one's ID
      and the role somebody wrote. An ID finds a name in the agents and the members' copies and is never shown.
    - **Who is in a squad has a date of its own.** A roster the server refused keeps its last good form and that one's
      date, while the rest of the copy is renewed. A list that could not be read changes nothing, and neither does a roster
      whose failure may pass ([adr-004](adr-004-multica-client.md) decision 37).
    - **It holds the latest five issues of a squad whose page read them**: each one's key, title and status, as the
      workspace names it or else the server's key of a built-in one, and when it last changed. A title is content, as in the
      tasks' copy. No ID, description, author, comment or any other part of an issue is kept, and how many entries could
      not be read is the only thing beside them. A squad whose page never read them has none.
    - The issues are read apart from the list. A list that loads keeps those of the squads still in it, and those of a squad
      that left go with it. A read that fails, or a server too old to pick out a squad's issues, changes nothing.
    - **Instructions are content**, kept as an agent's are ([adr-018](adr-018-agent-detail-copy.md)). A copy too large to
      save leaves them out, and them alone, and the page says so.
    - Whatever removes the agents copy removes it, a copy set aside as unreadable included, and a reply that arrives after
      that is not saved (decision 14).
    - The format is version 1, and a build without this copy ignores the record.

    Keep the content, the files and the version of the skills a person opened, dated, each skill in a record of its own,
    and beside them one record per workspace that lists them: the size of each, when it was last on screen, and its
    version.

    - **A skill's content and the paths and text of its files are content.** They are read when the skill's page opens,
      never at a start, and never logged or put in diagnostics.
    - One skill keeps at most 1.5 MiB as stored, and all of them, over every workspace, at most 2 MiB. The phone's whole
      store holds 6 MB, so two thirds stay free for the lists. Android reads one stored value through a window of 2 MB,
      which 1.5 MiB stays clear of, and it holds a file of the server's largest size, 1 MiB, with the content beside it.
    - A skill over its limit is kept without the text of its files, and the page of such a file says that it is not on
      the phone. One whose content alone is over it is not kept. To make room, the skill that was on screen longest ago
      goes first, never the one on screen.
    - Whatever removes the agents copy removes all of it, a copy set aside as unreadable included, and a reply that
      arrives after that is not saved (decision 14). The next reading replaces a skill's text whole. A skill that leaves
      the list, or that the server says is gone, takes its text with it. A refusal of one skill hides its page and removes
      nothing by itself, since the app cannot tell it from the refusal of a disabled account, whose data stays
      (decision 12).
    - The formats are version 1, and a build without these records ignores them.

    **An agent's run history is not kept.** Its texts are the start of what people wrote. They are held in memory while the
    agent's page is open, and offline the page says that they are not saved on this phone.

    **Conversations are not kept.** Their titles and messages are the person's own words. The lists of the workspaces seen and
    the last 20 conversations opened are held in memory, each with when it loaded, so they can be read without a connection
    while the app runs. They go when it ends, and when another account or none is shown.

    **What is written in a message field and not sent is kept**, as the owner settled on 2026-12-31, so that a thought begun
    in a spare moment is still there after the phone ended the app. Per workspace, one record holds the text of each
    conversation and another that of the chat not started yet, with the agent chosen for it. They are in app storage like the
    copies above, out of the backup and not encrypted by the app.

    - **Text that may have been sent keeps that word.** The record is written before the message goes out, with the ID it
      goes out under and when. An app that ends before the answer opens with the text, its warning and that ID, so sending
      it unchanged adds no second message. A chat that may have been started is still to be looked for first. If the phone
      cannot store this, it removes the record: text without its warning could be sent twice. If it cannot remove it
      either, the message still goes out, and an older record can stay without the warning.
    - Sending removes the text that was sent and nothing written since. Text whose sending failed goes back to the field
      with the reason, and is never sent again by the app itself. The reason of a refusal is not kept over a restart.
    - **It shows only while its account is signed in.** When the server ends the session (decision 12), it is hidden and
      stays on the phone. The same account finds it on signing in again. Signing in as another account removes it, as does
      signing out.
    - Text of a conversation that was deleted, or that the person may no longer read, is removed, and can be read and copied
      on the screen until the app ends. Deleting a conversation in the app removes its text and messages at once. One
      missing from the list is asked for before its text goes, as the list can lack one just made. An archived one keeps
      its text.
    - Whatever removes the agents copy removes both records, one set aside as unreadable included, and nothing is saved after
      that (decision 14). The formats are version 1, and a build without these records ignores them. A message is stored as
      an object with its text, so that what else a message comes to hold can be added to it.
    - **The image of a message is kept only once the server has it**, as its ID there with its name and size, and never the
      image itself. A message that may have been sent names the same image when it goes out again, since the server refuses
      its ID with other files. The copy of an image not uploaded yet is in the app's cache, and is removed as it was
      uploaded, as the person takes it out, as another account or none is shown, and as the app starts. The picker makes a
      copy of its own first, which the app moves to its folder: if the app ends before that, or the move fails, that copy
      stays in the cache until the system clears it.
    - A message the server hands back, as its reply was stopped before it began, goes to the field in front of what is
      written there. If the app ends while such a stop is on its way, that message is lost.
    - **A message that may have been sent keeps whether it goes into the reply in progress**, since the server refuses its ID
      with the other choice. Messages that wait on the server are not kept here: they are read from it again.
    - A waiting message taken back to edit is in no record until the server has answered. If the app ends before that, its
      text stays on the server, and not in the field.

    Keep one dated copy of the autopilots and one of the triggers of the autopilots the person opened, per workspace
    beside them, by the same rules, each in a record of its own. The squads copy names who runs an autopilot. Another
    record holds the time the list of autopilots was last shown, as the owner settled on 2026-12-27 (Multica comment
    `01a2b6fd-bab0-78dc-9118-cdc6317a37b7`).

    - The autopilots hold, for each: its ID, title, state and why the server stopped it, what each run does, the kinds of
      its enabled triggers, the IDs of who runs it, who made it and its project, when it was made, when it last ran and how,
      and when it runs next. Its title is content, kept as an issue's is. No run allowance is kept.
    - From this copy no autopilot is called late, not even while a load runs, and Home does not say that one runs. A next
      run already past is told as when it was due.
    - The time last shown is when the list last on screen had loaded. What ran after it is marked as new, after a restart
      too.
    - The triggers hold, for each trigger of an opened autopilot: its ID, kind, whether it is on, its schedule and time
      zone, when it runs next and when it last fired. Those of an autopilot that a complete list no longer has leave with
      the next save.
    - **A webhook's address and token can start an autopilot**, so they are credentials. They, its signing secret and its
      event filters are never decoded, so none can be kept, shown or logged.
    - **An autopilot's prompt and its runs are not kept**, nor the titles of the issues and the project they name. They
      are held in memory while its page is open, and offline the page says that they are not saved on this phone.
    - Whatever removes the agents copy removes all three, one set aside as unreadable included, and neither a reply nor a
      time that arrives after that is saved (decision 14). The formats are version 1, and a build without these records
      ignores them.
16. Persist the initial address until cleared or remembered, and email and code-request time per
    server until sign-in succeeds. Keep drafts through failures and restarts, the text of a message field as decision 15
    says. Never persist a code.
    The code-request time also says that the person was entering a code, so a start opens the code page.
    Going back to the email clears that time and keeps the email.
17. Version stored records. Read all earlier formats and migrate each atomically on first read.
    Isolate unreadable items. Decide rollback compatibility before publishing a format change.

    - A cached copy that cannot be read is set aside and read as absent. The server list and a server's sign-in
      reference are not: they stay as stored, and startup removes no credential or server data on their strength.
    - With an unreadable server list the app stops at an explanation, and no server can be added. An older build that
      meets a newer list therefore loses nothing and cannot be used until it is updated. The app cannot
      tell a newer list from a damaged one, so it says to update first and offers to start over.
    - Starting over, once confirmed, first replaces the list with a marker that no build reads, then removes every
      secret and everything else the app stored, and the marker last. Cut short, it leaves the marker: no start, not
      even an updated build's, opens what is left, and the person can start over again. It changes nothing while the
      protected store cannot be read.
    - With an unreadable sign-in reference the app asks for sign-in. The next sign-in or sign-out replaces or removes
      the reference and its secret.

## Consequences

Offline access survives credential refusal, including on a lost phone until local cleanup. Explicit
sign-out removes it. That holds for unsent messages too: they are the person's own words, unencrypted by the app, on a
phone whose session the server ended, until that account signs out or another signs in. Staging costs an extra record but preserves a working account through a failed
change. Cookie renewal and the sign-in scope for late refusals require reconciling the bearer and
credential rules of adr-004 decisions 5 and 13 before implementation.

## Server evidence

18. The route observations below come from the 2026-12-20 black-box check of released images with
    `AUTH_TOKEN_TTL=120s`. The owner allowed the self-host compose file and example environment.
    Permission for recording browser requests and the older releases' compose override remains open.
    The release search and recorded exchanges at both bounds under adr-006 decisions 9 and 13 are
    still due. Treat these observations as provisional.

| Route | Used by | Release |
|---|---|---|
| `GET /api/me`, the signed-in account request | Decision 4, the check of a pasted token; decision 11, the confirmation of a withdrawal; workspace selection, the account identifier | At or before Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), unconfirmed until the adr-006 decision 9 search confirms it; evidence: the black-box observation of 2026-12-20. Answers 200 with the account for a valid token; 401 `invalid token` for an unknown, revoked or non-`mul_` value and for an expired session; 401 `missing authorization` with no credential or no `Bearer ` scheme. Every 401 is sent as `text/plain; charset=utf-8` with a JSON body, so a client that maps errors by content type must not rely on the type |
| `POST /auth/send-code`, send a code to an email | email sign-in | At or before Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), unconfirmed until the adr-006 decision 9 search confirms it; evidence: the black-box observation of 2026-12-20. Answers 200, also for a malformed address (`not-an-email`), with the same success body; a second request within 60 seconds answers 429 with no `Retry-After` header |
| `POST /auth/verify-code`, check a code, which returns the session | Decision 2; email sign-in | At or before Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), unconfirmed until the adr-006 decision 9 search confirms it; evidence: the black-box observation of 2026-12-20. Answers 200 with the session as `token` and the account; a wrong code answers 400 |
| `POST /auth/two-factor`, pass the second step of a sign-in | Decision 2; email sign-in with two-step verification | Since Multica v0.17.3 (`3c2aec8b4c038dd8c7dd0afe4885d64913f470f2`), absent at v0.17.2 (`a1b38eb190cb0c5f07378279d05f3f5960c37cc8`); evidence: upstream source at both, and the exchanges recorded at v0.19.2. Takes the challenge, the method and the code. Answers 200 as the code check does; a wrong code answers 400 `invalid_code`; a challenge past ten minutes or five tries, or used, answers 400 `two_factor_challenge_expired` |
| Renew the session | Decision 3 | No renewal route was found. Recorded from the web app's requests, pending the owner's ruling on recording: it sends none. No permitted source names one. Observed only on `GET /api/me` at `AUTH_TOKEN_TTL=120s`: for a client that sends the session as the `multica_auth` cookie, the reply past half the session's lifetime carries a renewed session as a `Set-Cookie`, and nothing is re-issued for a bearer session. Seen at the lower bound, Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), which ran without the override; and from Multica v0.5.0 (`2df765a3c8f39789c9fb76316378bcffc20d22d9`), unconfirmed until a recorded exchange at `v0.5.0` and `v0.4.44` confirms it (adr-006 decision 13), and absent at v0.4.44 (`c7f259c70a60bff30011c403fada79ab382f608a`), both pending the owner's ruling on the compose override; evidence: the black-box observation of 2026-12-20; other requests not observed.  This row records behaviour, not a route; it was seen at the lower bound and, for its first release, below it. It is not a route entry under adr-006 decision 9 |
| `GET /api/tokens`, list the account's personal access tokens | Decisions 9 and 11, to find the identifier | At or before Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), unconfirmed until the adr-006 decision 9 search confirms it; evidence: the black-box observation of 2026-12-20. By direct request: answers 200 to the personal access token itself sent as a bearer credential, and lists each token's `id`, `name`, `token_prefix`, `scopes`, `workspace_id`, `expires_at`, `last_used_at` and `created_at`, never the full token. Recorded from the web app's requests, pending the owner's ruling on recording: `token_prefix` is 12 characters long |
| `DELETE /api/tokens/{id}`, withdraw a personal access token | Decisions 9 and 11 | At or before Multica v0.15.0 (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`), unconfirmed until the adr-006 decision 9 search confirms it; evidence: the black-box observation of 2026-12-20. Answers 204, also for an identifier already withdrawn or unknown (observed with a session as the bearer credential, not a personal access token); the withdrawn token is then refused on `GET /api/me` |

Verify the prefix relation before using it for withdrawal. Also check Cloud, closed sign-up,
workspace-limited and expired tokens, code throttling and late refusals after renewal. Reports
disagree on which requests a workspace-limited token can make. Rely on actual server acceptance.

## References

- [prd-007](prd-007-first-release-agents.md) — Offline reading, recovery and upgrades
- [adr-004](adr-004-multica-client.md) — Request scope, credentials and failure handling
- [adr-006](adr-006-multica-compatibility.md) — Evidence and release bounds
- [Authentication and tokens](https://multica.ai/docs/auth-tokens) — Public documentation read 2026-12-20
