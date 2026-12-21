---
name: "adr-006-clean-room-compatibility"
description: "The ground rules every requirement, decision and line of code in selectrica is written under: the sources a document or code may come from and the upstream code nobody may read, the not-affiliated statement, what compatible with Multica means and how it is proven, which Multica releases selectrica targets and how that range moves, and the rule AGENTS.md carries for builders and reviewers. Load when writing or reviewing any PRD, ADR or code that relies on the Multica server, cites upstream Multica material, names a Multica release, records a server reply, starts a disposable Multica server for a test, or moves the supported range."
type: "adr"
status: "proposed"
---

# Clean-Room Sources and Compatibility with Multica

> [!NOTE]
> Proposed. The owner accepted its decisions on 2026-12-20, as merged at `8098b136`, with one exception, below;
> its status becomes `accepted` when its implementation has landed. Every decision below is marked with the basis
> it was settled on: **Owner decision** where the owner settled it directly, **Advisor-settled, accepted by the
> owner** where the project's advisor settled it within the owner's decisions, **Advisor-settled, within the
> owner's answers** where the advisor settled it within the owner's answers and the owner has not yet accepted it,
> and **Proposed** where this record proposed it.
>
> Owner exception, 2026-12-20: the README keeps the title Multica Mobile and the Multica logo, as an exception to
> decisions 5 and 7: only the title and the logo; the README still carries the statement of decisions 6 and 7.
>
> Amendment, 2026-12-20, not yet accepted: decisions 22 to 25, and each bullet marked **Amendment** in decisions 4
> and 13, were added after that acceptance. Each carries its own basis; those marked Proposed wait for the owner.

## Context

Selectrica is a mobile client for [Multica](https://github.com/multica-ai/multica). It is meant to do what the
Multica web app does, more simply, against the same server, and it is not meant to be built from the web app, nor to
copy its screens or wording; its colours, typeface and icons may follow Multica's (decision 5). Both halves need one
written rule before the first feature is specified, or each PRD and ADR will answer them its own way.

**The licence makes the second half concrete.** Read in the upstream `LICENSE` at `multica-ai/multica@be5fae2`:

- Part I 1(b) calls an interface derived, in whole or in substantial part, from the interface code in the
  upstream repository a "Multica user interface", and such an interface may not remove or change the Multica logo,
  name or attribution without a written waiver. The paths it names (`apps/web/`, `apps/desktop/`, `apps/mobile/`,
  `packages/views/`, `packages/ui/`) are "illustrative rather than exhaustive", and interface code stays covered
  when it is "moved, renamed, or extracted into another package" (Observed).
- Part I 1(c) asks a product "built on Multica's backend, daemon, or CLI without a Multica user interface" to
  state in its user-facing documentation that it is built on Multica, with a link to the upstream repository
  (Observed). Whether 1(c) reaches a client that only calls a server someone else runs is a reading, not a
  fact (Inferred).
- Part II section 6 allows the product name only to describe origin (Observed).

An interface that is not derived from the upstream interface code is outside 1(b). Upstream ships an Expo mobile
app of its own in `apps/mobile/`, so a look-alike is easy to produce by accident, and the only reliable way to
stay outside 1(b) is never to read that code.

**`packages/core/` is not only an API layer.** The licence does not name it, but at `v0.17.0` it holds interface
code under the licence's wording, and likely upstream copy text (Inferred, from its directory listing alone, with
no file opened). The listing is recorded under Listings and Reads Made Before This Record.

**Upstream releases often and promises little.** Every release is numbered `v0.y.z` (Observed), and under
SemVer 2.0.0 section 4 anything may change at major version zero. From 2026-11-03 to 2026-12-18 upstream
published 21 releases, 10 of them opening a new `0.y` line, with a median of 4 days between lines; a line's
patches arrive 1 to 3 days after it opens, and no line has been patched after the next one opened (Observed). The
release notes are a flat list of commit titles with no breaking, deprecated or compatibility section (Observed),
so upstream gives no signal that a line is deprecated. Releases and tags are not the same set: the tag `v0.12.2`
has no GitHub release (Observed). The tags are lightweight, each pointing straight at a commit (Observed), so a
tag name alone does not fix the source it names.

The releases in the range the owner named:

| Line | Release | Commit | Published (UTC) |
|---|---|---|---|
| 0.15 | `v0.15.0` | `2e230d5e40549caa4ccafa71fb444274dfaccfbd` | 2026-12-11 10:51 |
| 0.15 | `v0.15.1` | `ad2c3d2f2bed6d0e07b7bb53973fab090d00680e` | 2026-12-14 10:24 |
| 0.16 | `v0.16.0` | `122478446817690efd8a94fa4af77927ed048be3` | 2026-12-15 08:15 |
| 0.16 | `v0.16.1` | `c0409c2666eeb36b8f8cad3ff52a5b09aa55f31b` | 2026-12-16 10:10 |
| 0.17 | `v0.17.0` | `1d0a81802feb37dd60091fd7c365a6035c1ed99e` | 2026-12-18 09:39 |

None is a draft or a prerelease (Observed). The `multica` CLI built at `v0.17.0` reports
`v0.17.0 (commit: 1d0a81802)` and does not report the version of the server it talks to (Observed).

**Multica Cloud is on no release.** `GET /api/config` is public and carries `server_version`, but the handler
leaves the field out on the official Cloud deployment, which the source describes as continuously deployed; an
unstamped self-hosted build leaves it empty too. Read at `v0.17.0` (`1d0a818`) in
`server/internal/handler/config.go`, lines 123 to 128 and 166 to 173, and `server/cmd/server/router.go`, lines
236 to 243; the same gate is in `v0.15.0` (`2e230d5`) (Observed). Cloud may therefore run ahead of the latest
release, and no range of releases can bound it (Inferred).

**The routes grew across the range, and a route list cannot show everything.** Comparing the route registrations of
`server/cmd/server/router.go` at `2e230d5` (`v0.15.0`) and `1d0a818` (`v0.17.0`) gives 28 registration lines added
and none removed or changed (Observed). A registration line is not a route: an added line can register a handler
that was already registered elsewhere at the older release, so a route counts as new only once it has been checked
on its own. Checked so far, inbox `snooze`, `GET /comments/{commentId}` and `/question-answer` are new since
`v0.15.0`: no line in `server/cmd/server/router.go` names their handlers at `2e230d5` (Observed). That finding rests
on that one file; the rest of `server/` at `v0.15.0` was not searched. The comparison cannot see a change behind an
unchanged route: a request or reply shape, a status code or a permission.

**How the amendment marks its facts.** In the paragraphs and bullets marked **Amendment**, a fact marked
**Observed** was seen on a running server, and a fact marked **Documented** was read in the upstream file cited.
Elsewhere in this record, "Observed" keeps its earlier meaning, which covers both.

**A server at each bound starts from its published image** (Amendment). On 2026-12-20 the backend image
`ghcr.io/multica-ai/multica-backend:<tag>` was started at `v0.15.0` (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`),
digest `sha256:f22738e9cd6e813253e019a64897292acdbecd7702f144406c1541fdfb2eb7d3`, and at `v0.17.0`
(`1d0a81802feb37dd60091fd7c365a6035c1ed99e`), digest
`sha256:a48bf09544fbe67a1fbd9e7a7e1b378c30e8b493dab3502a2ceef894343eecb0`. Each ran beside
`pgvector/pgvector:pg17` on an empty database, with its port published on `127.0.0.1` only, under Docker. Each
answered `GET /health` with `200` and a `commit` equal to its tag's full 40-character commit, and then served
requests (Observed). The following are Documented in `SELF_HOSTING.md` at `v0.17.0`
(`1d0a81802feb37dd60091fd7c365a6035c1ed99e`):
- migrations run when the backend starts (Upgrading, line 509);
- the database is PostgreSQL 17 with `pgcrypto` and `pg_trgm` (line 11);
- the Kubernetes stack uses `pgvector/pgvector:pg17` (line 200).

The image ran at both bounds (Observed). The images at `v0.15.1`, `v0.16.0` and `v0.16.1` were not started.

**Upstream documents a fixed sign-in code for private testing, at both bounds** (Amendment). The following are
Documented at `v0.15.0` (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`) and at `v0.17.0`
(`1d0a81802feb37dd60091fd7c365a6035c1ed99e`). The sources are `SELF_HOSTING.md` ("Step 2 — Log In" and the
Kubernetes login step) and `apps/docs/content/docs/environment-variables.mdx` (the `APP_ENV` and
`MULTICA_DEV_VERIFICATION_CODE` rows):

- `MULTICA_DEV_VERIFICATION_CODE` holds a fixed six-digit sign-in code.
- The code is honoured only when `APP_ENV` is `development`, `dev`, `local` or `test`. An empty or any other value
  counts as production.
- Upstream's Docker stack and Helm chart default to `APP_ENV=production` (`SELF_HOSTING.md`, line 102 and lines
  312 to 344 at `2e230d5e40549caa4ccafa71fb444274dfaccfbd`; lines 102 and 314 at
  `1d0a81802feb37dd60091fd7c365a6035c1ed99e`).
- `SELF_HOSTING.md` says never to set the code on a publicly reachable instance. That is lines 110 and 344 at
  `2e230d5e40549caa4ccafa71fb444274dfaccfbd`, and lines 110 and 346 at `1d0a81802feb37dd60091fd7c365a6035c1ed99e`.
  The environment-variables page does not mention reachability. Its production callout (lines 26 to 28, at both
  commits) ends "Do not set `MULTICA_DEV_VERIFICATION_CODE`."
- A development `APP_ENV` also lets the server start with no `JWT_SECRET` (environment-variables page, lines 27 and
  45, at both commits). That is a second reason such a server must not be reachable.
- Without an email service, codes are written to the backend log. This bullet alone is Documented at `v0.17.0`
  only (`SELF_HOSTING.md`, Step 2, line 105, at `1d0a81802feb37dd60091fd7c365a6035c1ed99e`), and is not claimed
  for `v0.15.0`.

On the servers above, `APP_ENV=test` with the code set accepted the code. A second server on the same database with
`APP_ENV=production` refused it (Observed, at both bounds). The other development values were not run.

**The sign-in routes are named in neither of the two documentation files** (Amendment). `SELF_HOSTING.md` and the
environment-variables page name the settings, but neither names a route that sends or verifies a sign-in code, at
either commit (Documented, by their absence from both files). The wider documentation site was not searched for
them. Everything this record states about those routes was Observed on the servers above.

**The proposed requirements this one must fit.** They are not settled: [prd-003](prd-003-server-connection.md) is
a draft. prd-003 proposes that the app decide what a server supports from what the server declares, and never from
the version it reports (FR-031), that it show the version a server reports or that it reports none (FR-003), and
that it meet its requirements against Cloud and a self-hosted server alike (NFR-006). A release range in this
record that became a gate at runtime would contradict those proposals.

## Decision

### Clean-room sources

1. **A PRD or ADR for selectrica is written only from the allowed sources** (REQ-CLEANROOM-001). This decision
   covers documents; decision 3 states what code is written from.
   - **Owner decision:** the server's source under `server/` counts as evidence of the HTTP and WebSocket
     contract (paths, request and reply shapes, status codes, permissions) when each fact is cited with the
     commit it was read at.
   - **Proposed:** the other allowed sources are the `multica` CLI's behaviour, the upstream public documentation,
     public release metadata and release notes, the upstream `LICENSE`, and the web app observed as a user in a
     browser. Observing as a user means what the screen shows, not reading the HTML or CSS the web app delivers.
   - **Owner decision, 2026-12-20:** the public Multica site, meaning the pages served to a browser that has not
     signed in, outside the web app, is an allowed source for selectrica's colours, typeface and icons, and for
     nothing else: not for behaviour, screens or wording. From the HTML and CSS it delivers, a document may take
     only colour values, a typeface's name and the name of the icon set used. Font files and icon artwork come from
     their own open-licence source, never from the site, and an icon with no open licence is not taken. A document
     that takes a value from the site states the URL and the date it was read. Decision 2 is unchanged: this allows
     what a browser receives from the public site, never the upstream interface code in the repository.
   - **Advisor-settled, within the owner's 2026-12-20 answers:** the permission covers the public site only; the
     web app's delivered HTML and CSS, signed in or signed out, are not an allowed source. Observing the web app as
     a user stays an allowed source for its look, by eye: a document may describe what the screen shows, and takes
     no exact value (a colour code, a size, or a typeface or icon-set name not recognisable on the screen by eye)
     from it.
   - Example: "`GET /api/config` omits `server_version` on Cloud, read at `1d0a818` in
     `server/internal/handler/config.go`" is admissible. Counterexample: "the upstream web app shows the inbox
     as a list", read from its source, is not; seen in a browser as a user, it is.

2. **Nobody opens or lists the upstream interface code** (REQ-CLEANROOM-002).
   - **Owner decision:** `packages/core/` is on the not-read list.
   - **Proposed:** `apps/web/`, `apps/desktop/`, `apps/mobile/`, `packages/views/` and `packages/ui/` are on the
     list too. They are the paths the licence names, and the owner's decision on `packages/core/` was asked on
     the premise that they are excluded, but the owner has not confirmed them on their own.
   - The `LICENSE` text at `1d0a818` (`v0.17.0`) matches the text read at `be5fae2`, byte for byte (Observed), so
     the licence reading in Context holds at the upper bound's release.
   - **Proposed:** the list also covers any upstream code that the licence would count as interface code where it
     has been moved, renamed or extracted, since the licence's own list is illustrative. A writer in doubt about a
     path does not open it and asks the owner.
   - **Advisor-settled, accepted by the owner:** a path on the list is neither opened nor listed. Listing the
     names under it counts as reading it, from this record's acceptance onward; the listings made before are
     recorded under Listings and Reads Made Before This Record.
   - **Advisor-settled, accepted by the owner:** the list is closed to everyone, an analyst who writes
     behavioural reports for others included, because a description of the upstream interface written from its
     code carries what the rule keeps out. Such an analyst may still report on upstream `server/`, each fact cited
     with its commit. The same behaviour is available from the web app observed as a user in a browser.
   - **Proposed:** a writer exposed to code on the list stops, names the affected scope without quoting it, and
     hands the work to a writer who has not seen it. Nothing read is passed on.

   - **Owner decision:** listing means output that shows a file or directory name
     under a path on the list. A compare between releases or a `git log --stat` is allowed when the command itself
     limits what is printed, by a path argument such as `-- server/` or by a filter that keeps only `server/`
     names or only counts. The command goes in the evidence record, so a reviewer can see the limit. A reply that
     holds names but is filtered before anything is shown is not a listing.

3. **Code is written from `docs/arch/` and the code rules, never from upstream source** (REQ-CLEANROOM-003).
   **Proposed.** A builder writes code from the PRDs and ADRs in `docs/arch/`, from the code rules in
   `docs/code/`, and from the test fixtures of decision 4. A builder does not read upstream source, `server/`
   included: a contract fact the code needs reaches it through a document. Counterexample: a builder reads a
   reply shape in `server/internal/handler/` and writes a schema from it, even with the commit cited.

4. **Recorded server replies and observed CLI output may be test fixtures** (REQ-CLEANROOM-008). **Proposed.** A
   builder may record real replies and live connection messages from a running server, or the output of the
   `multica` CLI, and use them as fixtures. Each fixture names the server it came from: a release, with tag and
   full commit SHA, or Cloud with the date it was recorded. A fixture is kept as recorded, with credentials and
   personal data replaced, and is never written by hand from upstream source. An actor a fixture names, such as
   the one who triggered an event, is named as a role or a test account, never as a person.
   - **Amendment, Proposed: fixtures from a disposable server.** In a run against a disposable test server
     (decision 22), every account is a test account that the run created, on a server the run started, as decision
     23 states. No credential is stored, in the repository or as a CI secret: not the fixed sign-in code, not a
     sign-in token (a JWT) and not a `mul_` token. The run generates the fixed code at run time (decision 22), and
     each credential ends with the server. A fixture or recording from such a run says that the code setting was
     set, and never gives its value. It has its credentials replaced and names its actor as a test account, as
     this decision already requires. Counterexamples: a `mul_` token saved as a CI secret so that later runs can
     skip creating an account; `const CODE = "888888"` in a test file, passed as the setting.
   - **Amendment, Proposed: what the job may receive.** The job that starts disposable servers is judged by its
     effective configuration, not by its own steps alone. That configuration includes workflow-level `env`,
     job-level `env`, and the inputs and `secrets` passed to any reusable workflow or action it calls. The only
     secret anything in it may supply is the automatic `GITHUB_TOKEN`.
     - **Why `GITHUB_TOKEN` is allowed.** GitHub creates a unique `GITHUB_TOKEN` at the start of each job, and it
       expires when the job ends. It is available as `secrets.GITHUB_TOKEN` with no setup by the repository, and
       its permissions are limited to the repository that holds the workflow (Documented). The source is GitHub's
       page on the token, docs.github.com/en/actions/concepts/security/github_token, lines 15 to 25 in
       `github/docs` at `92b5c4d58ad626ce9babb7aef4e37f687f76f1ca`, read on 2026-12-20. The project neither
       creates nor stores it, and it grants nothing on any Multica server, so it is not a stored test credential.
     - The job, and any workflow that calls it, never uses `secrets: inherit`. That passes every secret the caller
       can reach, organization, repository and environment secrets included. A secret passed to a called workflow
       reaches a workflow nested below it only if it is passed on again (Documented). The source is GitHub's
       workflow syntax reference, lines 1622 to 1624 and line 268, and its "Reuse workflows" page, lines 216 to 228,
       in `github/docs` at `92b5c4d58ad626ce9babb7aef4e37f687f76f1ca`. What `secrets: inherit` hands over depends on
       the repository's secrets, which can change with no change to the workflow, and which a review cannot see.
     - **The list above is not known to be complete.** The GitHub pages read do not list every route by which a
       value reaches a job. One documented route the list does not cover is an environment's secrets, selected with
       `environment` ("Reuse workflows", line 79, at the same commit). For the same reason as `secrets: inherit`,
       the job selects no `environment`. The rule is the one secret, whatever the route.
     - Counterexamples: a workflow-level `env` entry set from a stored secret; a caller workflow with
       `secrets: inherit`, even in a repository that defines no secret today; a job that names an `environment`
       holding a stored token.

5. **Selectrica's screens and wording are its own; its look may follow Multica's** (REQ-CLEANROOM-004).
   **Proposed:** its screens and wording are selectrica's. **Owner decision, 2026-12-20:** its visual language may
   resemble Multica's in colours, typeface and open-source icons, with the selectrica red as the accent. No upstream
   logo, screenshot, copy text, translation string or other asset is used.

6. **The README and the about screen carry an independence statement** (REQ-CLEANROOM-006).
   - **Owner decision:** the statement sits in the README and on the app's about screen, because app users never
     see the README.
   - **Advisor-settled, accepted by the owner:** the about screen with the statement is reachable without
     signing in, because the statement is about the app and not about an account, and a person who stops at
     choosing a server or cannot connect would otherwise never see it. Where it sits is the 0.0.1 PRD's to state.

7. **The statement says selectrica is built on Multica and is independent of it** (REQ-CLEANROOM-007).
   **Proposed.** The wording is: "selectrica is an independent client built on Multica. It is not affiliated
   with or endorsed by Index Labs." followed by a link to <https://github.com/multica-ai/multica>. "Built on
   Multica" with the link meets licence Part I 1(c) if it applies, and the rest keeps the use of the name to
   describing origin, as Part II section 6 allows. Whether 1(c) applies at all stays a reading.

### What compatible means

8. **Selectrica speaks only the server's contract** (REQ-COMPAT-001). **Proposed.** Every request and every live
   connection message selectrica sends is one the server accepts, and every reply and message it reads is one the
   server emits, at the two recorded bounds of decision 13. **Advisor-settled, accepted by the owner:** for
   the releases between the bounds the claim is inferred, not proven. Counterexample the inference can miss: a
   reply property added in `0.16`, required by the app and dropped in `0.17` decodes at both bounds and fails on
   `v0.16.1`.

9. **A feature uses a route only if it exists at the lower bound, or a server declaration covers it**
   (REQ-COMPAT-007). **Advisor-settled, accepted by the owner.** A feature that needs a newer route that no
   declaration covers waits until the lower bound passes the release that added it. Sending the route and
   reading a 404 is not a way to find out: the client's one shared mapping, as the client design proposes, puts a
   missing item, a workspace the user is not in and an unknown route in one failure class, so the app cannot tell
   "this server lacks the route" from "this item is gone", and for a write it would find out only after the user
   acted. Example: inbox `snooze` is new since `v0.15.0`, on the evidence of `server/cmd/server/router.go` alone
   (Context), so with a lower bound of `v0.15.0` a feature does not call it, unless the server declares it.

   - **Advisor-settled, accepted by the owner, what covers a route:** a server declaration covers a route
     only where a PRD or ADR maps that declaration to the route, citing by commit where the server ties them.
     `GET /api/config` carries `*_supported` fields and a `feature_flags` map filled from the server's flag
     evaluation (`server/internal/handler/config.go`, lines 163 to 165, at `1d0a818`) (Observed). A
     `feature_flags` key is a rollout switch with a name, not a route cover, unless a document maps it. Matching a
     declaration to a route by name is not a method.
   - **Advisor-settled, accepted by the owner, who establishes the lower bound:** each feature's PRD or ADR
     records, for each route it uses, when it arrived, with tag and full commit SHA, or the declaration that
     covers it. A route found at the lower bound's release is recorded as "at or before `<lower bound>`", since
     the search does not look further back; a route absent there is recorded with the first release that has
     it. Builders and reviewers check the code against that table and the range file of
     decision 16, never against `server/`. When the lower bound rises, a route recorded as "since `v0.16.0`"
     becomes usable by comparing two values, with nothing re-read.
   - **Method for the writer of that table:** search for the route's wire literal in the `server/` tree at the
     lower bound's release. The registration-line comparison alone is not enough: an added line can register a
     handler that was already registered elsewhere.

10. **A change shows the same in selectrica, the web app and the CLI** (REQ-COMPAT-002). **Proposed.** A change
    made in selectrica against a server shows correctly in the web app that server serves and in the `multica`
    CLI at the server's release, and a change made in either shows correctly in selectrica. The check: make the
    change in one client, then reload the same item in the web app in a browser as a user, read it with the
    matching `multica` command, and compare. Example: an issue's status set in selectrica reads the same in
    `multica issue get` and in the web app's issue view.

11. **Selectrica writes only values the server accepts** (REQ-COMPAT-006, replacing REQ-COMPAT-003).
    **Proposed.** Every value selectrica writes is one the server accepts at each recorded release of the range,
    and a property with a fixed set of values is written only with a value of that set, as the contract read in
    `server/` at the cited commit states it. Counterexample: a status outside the server's set, which the web app
    would have no name for.

12. **Simpler means left out, never half-compatible** (REQ-COMPAT-004). **Proposed.** A feature selectrica does
    not offer is absent in full, and the PRD that would own it names it as left out. An action within a feature
    may be left out on its own, if the feature's PRD names it, and the rest of the feature is offered. What
    selectrica offers meets decisions 8 to 11 in full. Example: the inbox is offered and snooze, which decision 9
    may keep out, is named as left out.

13. **Compatibility is proven per route, at the two bounds of the range** (REQ-COMPAT-005).
    - **Advisor-settled, accepted by the owner:** each bound is a release. The lower bound is the `.0`
      release of the lowest line in the range, its oldest release. The upper bound is the latest release, and
      moves as decision 18 states. For every route a feature uses, a recorded exchange from a server at each bound
      is checked (below), and the route registrations of `server/cmd/server/router.go` are compared between the
      bounds. The claim covers the two recorded releases; the releases between are inferred.
    - **Owner decision: the recorded exchange.** In this record, "recordings" means recorded exchanges. An
      exchange is the feature's request, built by the app's own client code, sent to a server at a bound and
      stored together with what came back. For the live connection it is the message sent and the response or
      event that the feature's document says must follow. An exchange is stored only when the server gives the
      outcome the document records, so its existence at a bound is the evidence that the request was accepted
      there; a live message the server ignores yields no following event and so no exchange. An exchange at a
      bound names that bound's release by tag and full commit SHA; a Cloud recording never stands for a bound,
      and the Cloud date of decision 4 is only for fixtures that stand for no bound. The check on main has two
      parts per exchange, at each bound: the app's client code still produces the recorded request, and the
      recorded reply or event still decodes with the app's schemas. If the app's request changes, the first part
      fails until the exchange is recorded again from a server. A server at each bound is needed to make an
      exchange; the check itself does not need a running server.
    - **Owner decision: what "still produces the recorded request" means.** The check builds each request and live
      message from the inputs stored with the exchange, not from fresh inputs, so an identifier the feature sets,
      such as an issue identifier in a path, is the one recorded. The request matches on method, path and query, and
      on the body after the feature's document names which body fields vary between runs. A varying field is one
      whose value changes on each run, such as a generated identifier, a nonce or a timestamp; a field that carries
      a state or a value the feature sets, such as a status, may not be named as varying, and the review of the
      document checks that limit. Only the headers the document lists are compared. Excluded by name: the client
      version header, credentials and timestamps. A live message matches by the same rule: its type and its fields
      after the varying fields are named.
    - **Owner decision: outcomes.** The feature's document lists every
      outcome it relies on, failures included, and each is stored as an exchange at each bound. An outcome that
      does not exist at the lower bound is recorded in the document with the first release that has it, by tag
      and commit, as decision 9 does for routes; the app then behaves correctly without it, and no exchange is
      owed at a bound that cannot produce it. An outcome that exists but cannot be produced at a bound, for
      example one that needs an operator setting, is named in the document as not proven at that bound; the claim
      covers exactly the outcomes stored (Limit 2, per outcome). Each outcome named absent at the lower bound or
      not producible at a bound carries its reason in the feature's document, and the review of the document
      accepts the reason; difficulty of triggering an outcome is not a reason. The outcomes not proven at a bound
      are shown wherever the feature's claim is read, beside the claim. Failures handled by the client's one shared
      mapping are recorded once for the client, not per route; a feature's document adds only the failures specific
      to its own routes.
    - **Owner decision: events caused by others.** A trigger is any
      recorded action at that server. For an event caused by another client, the exchange is the triggering
      action plus the event that follows, and the fixture records the action precisely enough to repeat it: who
      acted, as a role or a test account and never a person, and the command or request used. Decision 4 governs
      personal data in the fixture. Such an exchange has only the decode part of the check; the
      request-match part applies only where the app sent the request. An event the document says must follow and
      that does not arrive yields no exchange.
    - **Advisor-settled, accepted by the owner: proof is per route at each bound, never per bound.** A route is
      proven at a bound when its recorded exchanges from that release pass both parts of the check. The proof is
      read from the recordings and is never written by hand; nothing marks a whole bound as proven. Rejected: a mark
      for the whole bound that flips back on every new route, which would make the claim of every other feature
      lapse for a route it does not use.
    - **Advisor-settled, accepted by the owner: what a claim is** (REQ-COMPAT-008). A feature claims
      compatibility with the range when every recorded exchange for the outcomes its document lists passes the
      check at both bounds, including the client's shared-failure exchanges and events caused by others, in a check
      that runs on the main branch. Each exchange passes both parts of the check, or only the decode part for an
      event caused by another client. The feature's document lists its routes and outcomes; the passing check is the
      claim. A statement in the app or in a document is not a claim by itself.
    - **The claim does not block a merge** (REQ-COMPAT-008). **Advisor-settled, accepted by the owner.** The
      first feature has to merge before the recording setup that checks it can run against merged code.
    - **The claim blocks a release** (REQ-COMPAT-008). **Owner decision.** A feature whose check has not passed at
      both bounds is not released, because a release is where support for the range is offered to people. A release
      is every build published on a semver tag, a store build or an over-the-air update alike, since the project
      publishes updates on semver-tagged releases only and a tag is where anything reaches a user. A pre-release tag
      such as `0.0.1-rc.1` is a semver tag and is covered. A build not on a semver tag, such as one for trying a
      feature on a device, is outside the gate. This puts the recording setup on the path to the first release. If a
      server at the lower bound cannot be run, the way out is a revision that raises the lower bound (decision 17),
      which remains the owner's decision.
    - **Amendment, 2026-12-21, Proposed: where an unmet claim turns CI red.** The check runs on every pull request,
      every push to the main branch and every semver tag. On a semver tag an unmet claim fails the job: that is the
      release gate above. Anywhere else the job passes and a warning names the run whose log lists each missing
      exchange. An owed outcome with no exchange yet is work in progress, not a regression, and a job that stays red
      for it on every push teaches readers to ignore red. Whether the claim is met is read from the check's own
      step, not from the job's colour, so what a claim is does not change. Rejected: running the check only on a
      semver tag, since a claim is a check that runs on the main branch.
    - **What a build carries** (REQ-COMPAT-008). **Owner decision.** A build on a semver tag carries a feature when
      a user of that build can reach it. A feature merged but unreachable in the build is not carried, and the gate
      does not apply to it. The on or off state is fixed in the build and changes only through another build on a
      semver tag, which meets the gate again. A switch that could be turned on after publishing, from a server or by
      configuration, does not count as off, because it would let a feature reach users without its check. That the
      feature is unreachable in the build is what this record requires, and AC-CP-6 can show it; how it is made
      unreachable belongs to the feature's own ADR. Rejected: holding the tag until every merged feature's check
      passes, which would hold every unrelated fix behind one unfinished feature, including the fix decision 18
      needs before the upper bound can move.
    - **Candidate source of a server at a bound:** upstream documents a backend image per release,
      `ghcr.io/multica-ai/multica-backend:<tag>`, chosen with `MULTICA_IMAGE_TAG` (`SELF_HOSTING.md`, line 509,
      at `1d0a818`) (Observed). The release assets hold only CLI and desktop builds (Observed). On 2026-12-20 the
      public registry answered 200 to an anonymous manifest request for that image at `v0.15.0`, `v0.15.1`,
      `v0.16.0`, `v0.16.1` and `v0.17.0`, and 404 for a made-up tag (Observed). **Amendment:** the images at
      both bounds, `v0.15.0` and `v0.17.0`, started on an empty database and served on 2026-12-20 (Observed,
      Context). The images at `v0.15.1`, `v0.16.0` and `v0.16.1` were not started. Decision 22 states how a
      server at a bound is started.
    - **Proposed:** the check runs in CI, and the route comparison is repeated each time a bound moves. No run of
      the check requires a server. **Amendment, Proposed:** this stands as written. A run against a disposable
      server (decisions 22 to 25) is a separate job and not part of the check. Decision 24 states what each one
      proves.
    - **Advisor-settled, accepted by the owner:** exchanges may be recorded by an automated job or by a
      scripted run someone starts; this record requires neither, and the work that builds the recording setup
      chooses.
    - **Limit 1:** the route comparison cannot see a change behind an unchanged route line (a request or reply
      shape, a status code, a permission). That is why the recordings are required and the comparison alone is
      not enough.
    - **Limit 2:** a recording proves only the route recorded. Compatibility is claimed per route a feature uses,
      never for the API as a whole.
    - Counterexample: decoding recordings from a `v0.17.0` server alone proves nothing about the lower bound.

### The supported range

14. **A release is a published GitHub release, recorded by tag and commit** (REQ-PIN-001). **Advisor-settled,
    accepted by the owner.** A release is a GitHub release of `multica-ai/multica` that is neither a draft
    nor a prerelease. A tag without a release, such as `v0.12.2`, is not one. Every release this record or any
    other document names is written with its tag name and its full commit SHA.

15. **Selectrica targets a range of release lines, not one pin** (REQ-PIN-002).
    - **Owner decision:** support is held for every release in the range.
    - **Owner decision:** a release line is a `0.y` line, which is how the owner's "major release" reads while every
      release is at major version zero.
    - **Owner decision:** the range covers three lines, today `0.15` to `0.17`, so the lower bound is `v0.15.0`
      (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`). No route the 0.0.1 features are known to use is kept out by this
      bound: the workspace, agent and runtime route groups are registered at `v0.15.0` (Observed), though not every
      route 0.0.1 will use has been checked.
    - **Owner decision:** the window rolls. It keeps the latest three lines, so the lower bound rises with each new
      line, as decision 17 states.
    - **Advisor-settled, accepted by the owner:** the upper bound is the latest release, and moves as decision
      18 states; today the latest release is `v0.17.0` (`1d0a81802feb37dd60091fd7c365a6035c1ed99e`) of the line
      `0.17`. Like the lower bound, it proves nothing for a route until that route's recordings pass at it
      (decision 13).
    - Illustration only: when `v0.18.0` is published, the window becomes `0.16` to `0.18`, with the lower bound
      `v0.16.0` (`1224784`). That raise waits for recordings under decision 17, so the range stays `0.15` to `0.18`
      until the change that raises it merges.

16. **The current bounds live in one file that this record points to** (REQ-PIN-007). **Proposed.** The file
    `multica-releases.json` at the repository root holds the lower and the upper bound, each as a release tag and
    its full commit SHA. This record states the rules; the file states where the bounds are today, so a bound
    moves without a revision of this record. The name of the file is part of the proposal.
    - **Advisor-settled, accepted by the owner:** the file holds the bounds the owner set from the start, so a
      feature PRD can record a route against the lower bound before any recording exists. It holds the two bounds
      and nothing about proof: whether a route is proven at a bound is read from its recordings (decision 13).

17. **The lower bound rolls; other raises are on purpose** (REQ-PIN-003).
    - **Owner decision:** support for an older release is not removed unless it is deprecated, and the lower
      bound exists so that code kept only for older releases can be removed.
    - **Owner decision:** the window rolls (decision 15), so each new line counts as the deprecation of the oldest
      line in the range. The rolling raise is automatic once its recordings pass, and needs no owner acceptance.
      Owner acceptance is kept only for a line dropped outside the rolling rule, such as a line dropped early.
    - **Proposed:** upstream publishes no deprecation signal, so selectrica declares one itself through the rolling
      rule. Every raise is a change to the file of decision 16, reviewed like any change, and a raise outside the
      rolling rule names the line dropped and why. Code kept only for releases below the new bound is removed after
      the raise is merged, not before.
    - **Advisor-settled, accepted by the owner:** a change that raises the lower bound is merged only after
      the recordings at the new bound pass for every recorded exchange of a feature whose check passes on main,
      including the client's shared-failure exchanges. Proof at the old bound says nothing about the new one; with
      this rule no feature's claim lapses at a raise. A feature with no passing check has no claim, so nothing of it
      lapses at a raise; its check runs against the bounds of the day it exists.
    - **Advisor-settled, accepted by the owner:** a bound moves in the same change that adds the recorded
      exchanges at the new bound, if any, opened by whoever or whatever made the recordings, or by anyone when there
      are none, and reviewed and merged like any other change to the repository. When no feature's check passes on
      main, there are no exchanges to add, and the change edits the range file alone. For the rolling raise,
      automatic means no owner acceptance, not no review.
    - **Advisor-settled, accepted by the owner:** a rolling raise goes to the line the rolling count gives, in
      one step, with no intermediate stop. Exchanges are recorded at that line's `.0` release only, and the lower
      bound stays at the previous line until the change merges. If a new line opens while the change is pending,
      the target moves to the line the count now gives, and the pending recordings are redone there. While the
      change is pending, the range is one or more lines wider than the rolling count, which errs toward more
      support. If recording at a target regularly takes longer than the time between upstream lines, the lower
      bound does not rise and old code stays; that also errs toward support, and the way out is a raise outside
      the rolling rule, which needs owner acceptance.

18. **The upper bound follows upstream once the proof passes** (REQ-PIN-004). **Proposed.** When upstream publishes
    a new release, a patch or a new line, the upper bound in the file of decision 16 moves to it once decision 13's
    recordings pass at that release for every recorded exchange of a feature whose check passes on main, including
    the client's shared-failure exchanges. A feature with no passing check has no claim, so nothing of it lapses at
    a move. This applies to a proven upper bound, one at which some feature's check passes on main: until the new
    release's recordings pass, the proven upper bound stays, and it is never replaced by a release whose recordings
    have not passed, so no feature's claim lapses at the move. A route recorded for a feature whose check does not
    pass does not make the bound proven. While no feature's check passes at it, the upper bound follows the latest
    release: a new release replaces it at once, with no recordings.
    - **Advisor-settled, accepted by the owner:** a recording that fails at a new upstream release is a defect
      in the app, and the upper bound waits until the fix lands. The failure is the signal worth keeping: Cloud is
      continuously deployed, so its users meet a changed reply shape at about the same time or earlier. The fix
      keeps the lower bound passing too, so one schema accepts both shapes. If no schema can, the way out is a
      revision that raises the lower bound (decision 17), which is the owner's decision.
    - **Advisor-settled, accepted by the owner:** a bound moves in the same change that adds the recorded
      exchanges at the new bound, if any, opened by whoever or whatever made the recordings, or by anyone when there
      are none, and reviewed and merged like any other change to the repository. When no feature's check passes on
      main, there are no exchanges to add, and the change edits the range file alone.
    - The move needs no owner acceptance. Each move re-reads the Cloud gate of decision 19 at the new upper
      release.

19. **Multica Cloud is recorded as "unversioned, continuously deployed"** (REQ-PIN-005). **Advisor-settled,
    accepted by the owner.** The range does not bound Cloud, and a missing `server_version` does not mean the
    server is Cloud: an unstamped self-hosted build omits it too.

20. **The range decides what selectrica is built and proven against, never what it refuses at runtime**
    (REQ-PIN-006). **Proposed.** At runtime the app reads support from the server's declarations, as prd-003
    FR-031 proposes, and neither `server_version` nor its absence decides anything; the diagnostics view of
    prd-003 FR-003 only shows it. A server outside the range,
    Cloud included, is not refused for its version.

### The rule in AGENTS.md

21. **`AGENTS.md` carries the source rule for builders and reviewers** (REQ-AGENTS-001). **Proposed.** It states
    decisions 1 to 5 in short: the allowed sources for documents, the not-read list, that a path on it is neither
    opened nor listed by anyone, that code is written from
    `docs/arch/` and the code rules and never from upstream source, what a test fixture may be, what to do on
    exposure, and that a review treats a change derived from upstream source as a defect. It links this record
    for the rest.

### Tests against a disposable server

Decisions 22 to 25 are the amendment of 2026-12-20. A builder writes the test setup from them, and from no
upstream source (decision 3).

22. **A disposable test server runs a bound's published image, and nothing outside the run's machine reaches it**
    (REQ-TESTSRV-001). **Amendment, Proposed.**
    - **Images:** the server at a bound runs `ghcr.io/multica-ai/multica-backend:<tag>`, with `<tag>` the
      bound's release read from the range file of decision 16. Its database is `pgvector/pgvector:pg17`, started
      empty for the run.
    - **Settings.** These are the settings of the test-configured runs, E1, E2, E3 and E5. A server under this
      decision has at least these settings. It has any other setting only where this record proposes it, which today
      means `RATE_LIMIT_AUTH` under decision 23. The runs E3 and E5 also ran a second backend with
      `RATE_LIMIT_AUTH=2`. A configuration beyond these is outside what was observed.
      - `DATABASE_URL` is a PostgreSQL connection string pointing at that database. It is Documented at both
        commits (environment-variables page, line 34, with the `postgres://…` form at line 16). The form
        `postgres://<user>:<password>@<database container>:5432/<database>?sslmode=disable` was Observed to work.
      - `APP_ENV=test` is set.
      - The run generates a random six-digit code at run time and passes it as `MULTICA_DEV_VERIFICATION_CODE`.
        No six-digit literal in the repository is passed as that setting. Both this and `APP_ENV` are needed,
        because upstream's own stacks default to `APP_ENV=production`, which ignores the code. `test` is the one
        development value observed to honour the code.
      - `DO_NOT_TRACK=1` is set, which stops upstream's first-party self-host telemetry. It is Documented at
        `2e230d5e40549caa4ccafa71fb444274dfaccfbd` (environment-variables page, line 473) and at
        `1d0a81802feb37dd60091fd7c365a6035c1ed99e` (line 489), and was set in every observed run. A run without it
        was not observed.
      - No email service is configured, and no `JWT_SECRET` is set (Context).
      - `PORT` is left unset. The API then listens on container port 8080, its documented default (environment-
        variables page, line 43, at both commits). Both images declare `8080/tcp`, and every run reached the API
        there (Observed).
    - **Identity:** before any test request, the run reads `GET /health`. It compares the reply's `commit` in
      full, all 40 characters, with the bound's full commit SHA in the range file. Only exact equality passes; a
      prefix match is not used. A run whose server reports another commit fails before any test request. The
      commit was Observed in full at both bounds. This checks the image under test, and it is no decision the app
      makes (decision 20).
    - **Limit, from upstream:** the fixed code is never set on a publicly reachable instance (Context). Nothing
      outside the machine running the test reaches the server. The server is never given a public address or a
      shared host name, and it and its database are removed when the run ends.
    - **Proposed observable for the limit, not yet known to hold:** either the backend's published host port is
      bound to `127.0.0.1`, as the engine reports it, or the backend publishes no host port and the test reaches it
      on an engine network the run created. Whether Testcontainers for Node on Podman can do either is open (Open
      Questions).
    - Counterexample: a long-lived test server on a shared host, with the fixed code set, that every CI run signs
      in to.

23. **A test account is made on the test server by test setup** (REQ-TESTSRV-002). **Amendment, Proposed.**
    - **Sequence.** On a fresh server under decision 22, a run gets an account, a workspace and a credential
      with the four requests below, in order. Each was Observed at `v0.15.0`
      (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`) and at `v0.17.0` (`1d0a81802feb37dd60091fd7c365a6035c1ed99e`)
      on 2026-12-20. The two transcripts were identical once identifiers, tokens, timestamps and addresses were
      normalised. Requests send `Content-Type: application/json`.

      | Step | Request | Status | Reply |
      |---|---|---|---|
      | 1 | `POST /auth/send-code` `{"email"}` | `200` | `{"message"}` |
      | 2 | `POST /auth/verify-code` `{"email", "code"}`, with the fixed code | `200` | `{"token", "user"}`. `user` holds `id`, `name`, `email`, `created_at` and `updated_at`, among other fields; sign-in cookies are set too |
      | 3 | `POST /api/workspaces` `{"name", "slug"}`, `Authorization: Bearer <token from 2>` | `201` | the workspace: `id`, `name`, `slug`, `description`, `context`, `settings`, `repos`, `issue_prefix`, `avatar_url`, `created_at`, `updated_at` |
      | 4 | `POST /api/tokens` `{"name"}`, the same header | `201` | `id`, `name`, `token_prefix`, `scopes`, `workspace_id`, `expires_at`, `last_used_at`, `created_at`, `token`. `token` starts with `mul_`, and `scopes` defaults to `["full"]` |

    - **What else was seen and read.**
      - The first verify for an unknown address created the account (Observed). Signup is open by default
        (`ALLOW_SIGNUP`, environment-variables page, line 127 at `2e230d5e40549caa4ccafa71fb444274dfaccfbd` and line
        128 at `1d0a81802feb37dd60091fd7c365a6035c1ed99e`) (Documented).
      - Both the token from step 2 and the `mul_` token from step 4 work as `Authorization: Bearer` on
        `GET /api/workspaces`, which answers `200` with an array of the caller's workspaces (Observed).
      - Step 4 also takes `workspace_id` and `expires_in_days`, and then gives `201` (Observed). In that reply
        `workspace_id` is set, `expires_at` is one day after creation, and `workspace_slug` and `workspace_name`
        are added. Whether the server enforces the binding was not observed.
    - **Failures a setup meets** (Observed at both bounds). Every error reply seen has the shape `{"error":
      string}`.
      - `POST /auth/verify-code` with no earlier send for that address answers `400`, even with the fixed code.
        A wrong code also answers `400`.
      - A second `POST /auth/send-code` for the same address, under a second later, answers `429`
        `{"error":"please wait before requesting another code"}`, with no `Retry-After` header.
      - Sends from one client IP beyond the per-IP limit answer `429` `{"error":"too many requests"}` with a
        `Retry-After` header. This was Observed with `RATE_LIMIT_AUTH=2`, at the third send.
      - `400` for an empty email, a body that is not JSON, a bad slug or a token request with no name.
      - `409` for a slug that already exists.
      - `401` with no credential, or with an invalid one.
    - **Rules for the setup that follow:**
      - Send before verify.
      - Use one fresh address per account, under a name reserved for testing by RFC 2606 and RFC 6761, such as a
        `.test` domain or `example.com`. The observed address was `@example.test`.
      - Use one fresh slug per workspace.
    - **Rate limits.** The defaults are Documented at both commits (environment-variables page, "Redis and rate
      limiting", lines 185 and 186 at `2e230d5e40549caa4ccafa71fb444274dfaccfbd`, lines 189 and 190 at
      `1d0a81802feb37dd60091fd7c365a6035c1ed99e`):
      - `RATE_LIMIT_AUTH` is 5 sends a minute per client IP;
      - `RATE_LIMIT_AUTH_VERIFY` is 20 verifies a minute per client IP.

      A plain whole number for `RATE_LIMIT_AUTH` was accepted and changed the limit (Observed, set to 2, at both
      bounds). **Proposed:** a run that needs more sends a minute sets `RATE_LIMIT_AUTH` to a larger whole number.
      Only a lower value was observed. `RATE_LIMIT_AUTH_VERIFY` was not exercised. The syntax, the range and what
      `0` means are open.
    - **Test setup is a use of a route, not a claim on it.**
      - The setup's use of these requests establishes no compatibility claim, and owes no exchange.
      - A feature may still claim any of these routes under decisions 9 and 13, with its own recorded exchanges.
        For example, a sign-in feature claims the sign-in routes, and a workspace list claims
        `GET /api/workspaces`.
      - A feature's claim never cites this decision, or a live run, as its evidence.
      - The sign-in routes are named in neither of the two documentation files (Context). A change to them at a
        new release breaks the setup, whatever any feature claims.
    - Counterexample: a sign-in PRD that lists `POST /auth/verify-code` as proven because the test setup calls it
      on every run.

24. **A run against a live server and the recorded-exchange check prove different things** (REQ-COMPAT-009).
    **Amendment, Proposed.** This is the one place the record states both.

    | | Recorded-exchange check (decision 13) | Run against a disposable server (decisions 22 to 25) |
    |---|---|---|
    | Needs a server | No | Yes, one per bound, started by the run |
    | Proves | The app's client code still builds each recorded request, and each recorded reply or event still decodes, at both bounds | On the day of the run, that bound's published image accepted the requests the run sent and gave replies that decoded, for exactly those requests |
    | Is the compatibility claim of decision 13 | Yes | No |
    | Leaves unproven | Releases between the bounds; Cloud; outcomes not recorded | The same, and also the stated limit below: `APP_ENV=test` with no `JWT_SECRET`, `DO_NOT_TRACK=1`, and no email service |

    - "No run of the check requires a server" (decision 13) stands as written. The live run is not the check,
      and its passing is not a claim.
    - **A recording may be taken by the same job.**
      - A run against a disposable server may store exchanges, as decision 13 already allows for an automated job.
      - An exchange stands for its bound when it names that bound's release by tag and full commit SHA.
      - It also names every setting that differs from upstream's defaults. That is at least these five:
        `APP_ENV=test`, `MULTICA_DEV_VERIFICATION_CODE` set, `DO_NOT_TRACK=1`, no `JWT_SECRET`, and no email
        service. `DATABASE_URL` is named too, because it differs from its documented default. It is named by name
        only, never with its value, which carries a database password; the same holds for the code. A run that also
        sets `RATE_LIMIT_AUTH` (decision 23) names it, with its value.
      - An exchange reaches the repository only through a change reviewed like any other (decisions 17 and 18).
        A job never writes it to the main branch by itself.
      - **Amendment, Proposed: the job cannot write to the repository.** It sets `permissions` explicitly, to
        `contents: read` and no other permission. A person, or a separate workflow, opens the pull request that
        adds the recorded exchanges, which is then reviewed like any other change.
      - **Amendment, Proposed, not yet known to work: the handoff is a run artifact.** The job stores the exchanges it
        records as an artifact of its run, under `contents: read` alone. GitHub's documentation is silent on whether
        that works. Its "Workflow artifacts" page (lines 13 to 25) names no token permission for uploading or
        downloading an artifact. None of the example workflows on its "Store and share data with workflow artifacts"
        page sets `permissions`: the key does not occur anywhere in that page. Both are in `github/docs` at
        `92b5c4d58ad626ce9babb7aef4e37f687f76f1ca`. The `permissions` reference does not mention artifacts. Those
        pages neither support nor contradict the handoff. Until the check in Open Questions has run, this record does
        not claim the handoff works. If the check fails, this decision returns to the owner, and the handoff stays
        unclaimed until the owner accepts a change. Any permission added after a failed check, of any kind,
        `actions: read` included, is a change to this decision and to its check. It is never the job's choice.
      - **What GitHub documents about this** (GitHub's workflow syntax reference, lines 362 and 479 to 483, and its
        reusable-workflow reference, lines 90, 91 and 110, in `github/docs` at
        `92b5c4d58ad626ce9babb7aef4e37f687f76f1ca`, read on 2026-12-20):
        - naming any one permission sets every permission not named to `none`, so `contents: read` alone leaves the
          job's token with no write permission (Documented);
        - a reusable workflow can keep or lower the permissions it receives, never raise them (Documented).
      - **Not documented: that `contents: read` refuses a push or the opening of a pull request.** The pages read do
        not say which permission either needs. **Proposed check, not yet run:** a job with `permissions:
        contents: read` tries a `git push` and a pull-request create with its `GITHUB_TOKEN`, and both are refused.
        Until that check passes, the configuration shows that the job holds no write permission. It does not yet show
        by itself that a push is impossible.
      - **For the separate-workflow route.** On github.com, a pull request opened or updated with a `GITHUB_TOKEN`
        starts its `pull_request` runs in a state that needs approval by a user with write access. A GitHub App
        installation token or a personal access token avoids that step (Documented: GitHub's page on the token,
        lines 30 to 35, at the same commit). Which route opens the pull request, and with which token, is the work
        that builds the recording setup's to choose, as decision 13 leaves it.
      - Counterexample: a job with `contents: write` and `pull-requests: write` that pushes its recordings and opens
        the pull request itself.
      - The sign-in credentials in such an exchange are replaced. The `code` field of a `POST /auth/verify-code`
        request is replaced, and the feature's document names it as a varying field under decision 13. The `token`
        and the cookies of the verify reply are replaced under decision 4.
    - **A stated limit of the claim: `APP_ENV=test` with no `JWT_SECRET`, `DO_NOT_TRACK=1`, and no email
      service.** An exchange recorded from a disposable server stands for its bound with this limit.
      - **Observed, 2026-12-20, at both bounds:** 21 requests were compared between two settings:
        - `APP_ENV=test` with no `JWT_SECRET`;
        - `APP_ENV=production` with a `JWT_SECRET` set.

        The comparison varied `APP_ENV` and `JWT_SECRET` together, never one alone. No email service was set in
        either, so what an email service changes is not observed. `DO_NOT_TRACK=1` was set on both sides, so what it
        changes in a reply is not observed either. Statuses and reply bodies were compared; the record does not
        state that reply headers were.
      - The requests were health, config, the signed-in user, workspaces, tokens (including delete), issues, send
        and verify. Every status and every reply body matched, after normalising, except one field:
        `GET /api/config` returns `analytics_environment` as `"dev"` under `APP_ENV=test` and as `"production"`
        under `APP_ENV=production`.
      - So no exchange from a disposable server is evidence of what `analytics_environment` holds on a production
        server, or of any behaviour that depends on `JWT_SECRET`, `DO_NOT_TRACK` or an email service.
      - Other feature routes were not compared. For them, the limit stands as stated: the claim covers a server
        under `APP_ENV=test`, with no `JWT_SECRET`, with `DO_NOT_TRACK=1` and with no email service.
      - A feature document that finds a difference there names it beside its claim, as decision 13 names outcomes
        not proven at a bound.
    - Counterexample: a release whose features passed a live run once, with no stored exchange. Decision 13's gate
      is not met.

25. **The runs use Testcontainers in CI, with Podman as the engine** (REQ-TESTSRV-003).
    - **Owner decision, 2026-12-20:** tests against a disposable server start it with Testcontainers in CI, as the
      owner's `LNSD/terraform-provider-multica` project does.
    - **Owner decision, 2026-12-20, the owner's added direction:** the container engine is Podman.
    - **Amendment, Proposed:** the Testcontainers library for Node is used, since the tests are TypeScript run by
      Vitest. The library enters the project through `package.json`.
    - **Open: where Podman comes from.** `AGENTS.md` (Tooling) makes the Nix flake the only way a tool enters the
      project. This record does not choose between Podman from the Nix flake and the Podman that ships on the CI
      runner's image. No document on record supports a Nix-provided Podman serving Testcontainers on a GitHub-hosted
      runner. The images have not been run under Podman at all (Open Questions).
    - **What Testcontainers documents for Podman on Linux:** expose the Podman socket, rootless or rootful, and
      set `DOCKER_HOST` to the socket path that `podman info` reports (Documented: `testcontainers-node`,
      `docs/supported-container-runtimes.md`, Podman → Usage → Linux, at `v12.2.3`,
      `33e8142f04446b94570627bcdd20f7e60c2434aa`).
    - **Proposed observable for the engine, not yet known to hold:** before starting any container, the job
      checks that the engine it reached is Podman, and fails if it is not. The check might rest on `DOCKER_HOST`
      pointing at the Podman socket and on the engine's version reply naming Podman. Whether that reply names
      Podman, and which engine Testcontainers uses when `DOCKER_HOST` is unset, are open.
    - **Amendment, Proposed: the job is required for a merge** (REQ-TESTSRV-004). It runs against the two bounds
      in the range file, which a change moves only on purpose, so a failure comes from the change or from the
      infrastructure, not from a new upstream release. That does not touch "the claim does not block a merge"
      (decision 13): the job is not the claim.

## Consequences

- **The not-read list costs nothing the app needs.** The server is the contract, and every fact a screen needs
  is in `server/` or observable from outside. Requests the web app makes that the server does not expose are not
  selectrica's to make.
- **Contract facts reach the code only through documents and fixtures.** A builder who needs a reply shape
  waits for it to be written into a PRD or ADR, or records it from a running server, which is slower than reading
  `server/` and is the price of keeping code out of the upstream source.
- **The 0.0.1 PRDs gain a requirement.** One of them has to state the about screen and the statement's wording
  and place, under one constraint from decision 6: the statement is reachable without signing in, including from
  a failed server check.
- **A newer undeclared route waits for the lower bound.** Under decision 9 a feature that needs such a route
  waits until the lower bound passes the release that added it. With the window rolling, that wait ends when the
  window has rolled past that release and its raise has passed its recordings.
- **More exchanges per feature.** Every outcome a feature relies on, failures included, needs a stored exchange
  at each bound, and an event caused by another client needs a second actor at the server to record it. The
  shared-failure rule keeps the count from multiplying by route.
- **Every route a feature uses needs one stored exchange per bound,** and needs them again when a bound moves,
  which at the top includes every new patch. A change to a request means recording again at both bounds. A
  wider range means an older server to record from.
- **The recording setup is on the path to the first release.** Under decision 13's release gate, no feature is
  released until its check passes at both bounds, so a server at each bound has to run and be recorded first.
- **Code for a feature that is off still ships.** A merged feature whose check has not passed reaches devices as
  code a user cannot reach, and has to be kept working while it waits. That is the price of not blocking the
  merge.
- **The range moves often at the top.** At the observed cadence a new line opens every few days, so the upper
  bound in the range file and its recordings move often, patches included. The window rolls, so the lower bound
  rises with each new line too, once the recordings at the new bound pass.
- **Cloud is always outside what the range proves.** The recordings show what a released server does; Cloud may
  already do more, or differently, and only the declarations it reports guard against that at runtime.
- **What stays true:** support at runtime is decided from declarations, as prd-003 proposes, and this
  record changes nothing the client sends.
- **A builder can get a test account without reading upstream** (Amendment). Decision 23 carries the requests,
  so the test setup is written from this record, and recording an exchange at a bound needs no person to sign in.
- **CI pulls two upstream images per bound and runs a container engine** (Amendment). Every run depends on
  `ghcr.io` answering. If the job is required for a merge (decision 25, Proposed), a registry or engine outage
  blocks merges until it clears.
- **The test setup depends on routes that neither documentation file names** (Amendment). A change to the
  sign-in routes at a new release breaks setup before any feature test runs, and is found when the upper bound
  moves. No exchange can be recorded at that release until the setup is fixed, so the upper bound waits, as
  decision 18 states for a failing recording.
- **A live run passing is not a release** (Amendment). The release gate still reads stored exchanges (decisions
  13 and 24). A green live job and a missing exchange still hold the feature back.

## Alternatives Considered

- **`packages/core/` readable as an API reference.** It holds interface code, and likely copy text, under the
  licence's wording, and the server already gives the contract. Rejected by the owner.
- **The statement in the README only.** App users never see the README. Rejected by the owner for the README and
  the about screen.
- **No statement.** Leaves the 1(c) reading and the use of the name unaddressed. Rejected by the owner.
- **A single pinned release.** At a new line every few days any pin is stale within the week, and a self-hosted
  server may sit on an older line. Rejected by the owner for a range.
- **Any `v*` tag as a release.** It would admit `v0.12.2`, which upstream never published. Rejected.
- **The route comparison alone as the proof.** It cannot see changes behind an unchanged route. Rejected for
  recordings at the bounds.
- **A recording at the latest patch of every line.** It would prove the middle of the range, but it asks for
  servers nobody has yet: no runnable server per release has been confirmed. Rejected for the two bounds, with
  the middle inferred; the claim can widen if a test server per release becomes available. **Amendment:** the
  images at both bounds have now been started (decision 13). The middle releases' images have not, so this stays
  rejected.
- **A live run as the claim, instead of stored exchanges** (Amendment). Nothing would be left to read the proof
  from after the run, and a release would depend on the registry answering on the day of the tag. Rejected:
  decision 24 keeps the claim on stored exchanges.
- **A shared, long-lived test server, or a credential kept as a CI secret** (Amendment). `SELF_HOSTING.md` says
  never to set the fixed code on a publicly reachable instance, and a stored credential is what decision 4 keeps
  out. Rejected for a server per run (decisions 22 and 4).
- **Reading the sign-in code from the server log** (Amendment). Upstream documents, at `v0.17.0` only, that codes
  go to the log when no email service is set, but the setup would then depend on a log line's format. Rejected for
  the documented fixed code.
- **The setup's use of a route as that route's proof** (Amendment). Calling a route in setup on every run would
  stand in for the feature's own recorded exchanges, and no exchange would be read from. Rejected: under decision
  23 the setup's use establishes no claim, and a feature that claims the same route records its own exchanges.
- **Sending a newer route and handling its 404.** The 404 is ambiguous, and a write would fail after the user
  acted. Rejected for decision 9.
- **An analyst who may read the interface code for a behavioural report.** The report would carry into the
  documents what the not-read rule keeps out, and the web app observed in a browser gives the same behaviour.
  Rejected for a list closed to everyone.
- **Probing Cloud for its version.** The handler omits `server_version` on Cloud by design, so a probe finds
  nothing. Rejected; no probe was run.
- **A minimum server version enforced at runtime.** Cloud reports no version, so it would be refused everything
  or nothing. prd-003 FR-031 proposes against it.
- **Compatibility defined by what the web app can show.** Which web app build, and how a reviewer would see
  that it shows a value badly, has no check a review can run. Rejected for values the server accepts
  (decision 11).

## Open Questions

The questions below are open. Those from the amendment that added decisions 22 to 25 are unsettled and no decision
rests on them. The last bullet records a gap in decision 9's reason, which decision 9 does rest on; it has no source
in this record.

- **Podman and Testcontainers.** Every observed run used Docker. These are not observed:
  - whether the images start under Podman, and under Testcontainers on Podman in CI;
  - where Podman comes from, the Nix flake or the runner's image (decision 25);
  - whether Testcontainers' Podman note on its resource reaper applies on Linux. The note sits under a heading
    about macOS (`testcontainers-node`, `docs/supported-container-runtimes.md`, Known issues, at `v12.2.3`,
    `33e8142f04446b94570627bcdd20f7e60c2434aa`);
  - which runner image CI uses.
- **The bind address (decision 22).** Whether Testcontainers for Node on Podman can publish the backend's port on
  `127.0.0.1` only, or let the test reach the backend on a network the run created without publishing a port. The
  second may also depend on whether Podman runs rootless or rootful.
- **The engine check (decision 25).** Whether the engine's version reply names Podman, and which engine
  Testcontainers reaches when `DOCKER_HOST` is unset and both engines are installed.
- **`APP_ENV=test` with no `JWT_SECRET`, `DO_NOT_TRACK=1`, and no email service, on routes not compared.**
  Decision 24 states the limit observed on 21 requests. Agents, runtimes, members and every other feature route
  were not compared. On no route was a server with an email service compared with one without, or a server
  without `DO_NOT_TRACK=1` with one that set it.
- **The rate-limit settings:** their syntax, their range and what `0` means; whether a larger
  `RATE_LIMIT_AUTH` raises the limit, since only a lower value was tried; and `RATE_LIMIT_AUTH_VERIFY`, which was
  not exercised.
- **Sign-in details not observed:** whether an address is trimmed and lower-cased; the length of the resend
  window, since only a resend under a second later was tried; how long a code lives; the lockout after repeated
  wrong codes; and `403` and `500` replies.
- **The other development values** of `APP_ENV` (`development`, `dev`, `local`), and an empty value, were not run.
  Nor was a fixed code that is not six digits.
- **Create workspace, not observed:** whether a slug is lower-cased; which slugs are reserved; how
  `issue_prefix` is validated; the `403` replies (workspace creation disabled with `DISABLE_WORKSPACE_CREATION`,
  limited with `WORKSPACE_CREATION_ALLOWED_EMAILS`, or refused to an agent credential); and `500`.
- **Create token, not observed:** `400` for an unknown scope or a bad `workspace_id`; the `403` replies; and
  `500`.
- **That `contents: read` refuses a push and a pull-request create** (decision 24). Not documented on the pages
  read; the proposed check has not been run.
- **That a job under `contents: read` alone can store and pass on an artifact** (decision 24). GitHub's pages read
  are silent. **Settling check, not yet run:** in a throwaway repository, a workflow whose job-level `permissions`
  is `contents: read` and nothing else. One job uploads an artifact, and a later job in the same run downloads it.
  The outcome of each step and the runner image are recorded.
- **Every route by which a value reaches a CI job** (decision 4). The list in decision 4 is not known to be
  complete.
- **Credentials and ownership not observed:** the cookie path and its CSRF check; that the creator of a workspace
  becomes its owner; enforcement of a token's workspace binding and of its scopes; and the token route to renew
  the current token.
- **The source of decision 9's reason.** Decision 9's reason has no source in this record since its citation of
  the client's design record was removed. A server-contract source, by commit, would settle it, with decision 9's
  reason restated in terms of the server's contract.

## Follow-ups, not decisions of this record

- **A route removed, or a value changed in meaning, on a server newer than the upper bound.** Cloud is always
  such a server. No rule in this record depends on it (decision 20). It belongs to prd-003 FR-033 to FR-035, which
  cover an added property, an unknown value and an unreadable list item but not a route that is gone or a value
  that now means something else.
- **Whether a server runs at the lower bound** for decision 13's recordings. **Amendment:** settled for both
  bounds, which started and served on 2026-12-20 (decision 13). What remains for the work that builds the
  recording setup is to run them under Podman and Testcontainers (Open Questions).
- **Whether every route 0.0.1 uses exists at the lower bound.** Only the route groups have been checked. Each
  feature's PRD or ADR establishes its own routes against the lower bound, per decision 9.

## Listings and Reads Made Before This Record

Everything below happened between 2026-12-18 and 2026-12-20, before the owner's decisions on the not-read list,
and is recorded so that decision 2's exposure rule is not read as applying backwards, and so that the owner sees
it when accepting this record. It is observed from the command logs of the runs concerned, searched for every
command that touched a path now on the list. No file or directory name found under those paths is repeated
here; each item is described instead, and no decision uses any of them. The names directly under `apps/` and
`packages/`, printed by the planning run and again, eight under `packages/`, on 2026-12-20, are left out on
purpose: neither `apps/` nor `packages/` is on the list, so printing them was not a listing under decision 2.

**Opened** (Observed):

- The package manifest at the top of `apps/mobile/`, twice: the lines matching test-tool names, by a testing
  research run on
  2026-12-18, and its first 60 lines, by the planning run the same day.
- The test-runner configuration file at the top of `apps/mobile/`, in full, by the same testing research run.
  The planning note that set out this work says that nothing else of the interface code was opened. That is
  wrong for this file, and this record corrects it; the note itself is left unedited.

**Listed** (Observed):

- The top-level names of `apps/mobile/`, by the testing research run and by the planning run.
- The paths of the web app's page files, by the planning run.
- The top-level names of `packages/views/` and `packages/core/`, by the planning run, and the top-level names of
  `packages/core/` at `v0.17.0` again on 2026-12-20.
- A code search limited to `apps/mobile/`, which returned nothing, by the testing research run.
- A code search for a changelog, which printed two file paths under `apps/web/`, by a release research run on
  2026-12-19. Neither file was opened.

**Not opened** (Observed): no file under `apps/web/`, `apps/desktop/`, `packages/views/`, `packages/ui/` or
`packages/core/` was opened in any run found, and no upstream clone remains in the workspace.

**Found in the same search, outside this record's work** (Observed): a builder run on 2026-12-20 at 01:31 UTC
filtered a whole-repository file list by a word and printed two file paths under `apps/mobile/`, without opening
them. Other runs were not audited beyond this.

**A research note carries one finding from an opened file** (Observed): the workspace note "Research: automated
testing and the feedback loop" holds one finding taken from the `apps/mobile/` test-runner configuration, with a
link to it. It is left as it is.

The names these listings and reads returned were shared with the writers and reviewers of this record.

**Owner decision:** the earlier exposures stay recorded here as they are, the builder run's printed paths
included, and the research note keeps its finding.

**Owner decision:** reading this record's drafting discussion, held before the record is accepted, in which
those names appear, is not exposure.

**The calls behind this record's own evidence** were checked against decision 2's reading of listing:

- **Release metadata (Observed).** Every compare call between releases ran with a filter that printed only the
  compare status and commit counts, and the tag calls printed only tags, commit SHAs and dates. No file name was
  printed, from `server/` or from any path on the list, and none was opened.
- **Route evidence (Observed).** One file, `server/cmd/server/router.go`, was fetched by its path at `v0.15.0`
  and at `v0.17.0`, and the registration lines of the two copies were compared locally. The handler searches ran
  inside those two copies only. Nothing outside `server/` was printed.
- **Commit distance (Observed).** Three compare calls printed only a status and a commit count, or failed on a
  filter error, and printed no file name.
- **Raw replies (Inferred).** The compare and commit endpoints return a list of changed files in the full reply,
  so the raw replies likely held names under paths on the list. The filters dropped them before anything was
  shown, and nobody saw them.

## Checklist

- [ ] No document or change cites or derives from code on the not-read list of decision 2, and no path on it is
  opened or listed
- [ ] Every command in an evidence record that compares releases limits its printed output to `server/` names
  or counts
- [ ] Every fact a document takes from `server/` is cited with the commit it was read at
- [ ] Every value a document takes from the public Multica site is a colour value, a typeface's name or the name of
  an icon set with an open licence, stated with the URL of a public-site page outside the web app and the date read;
  no such value comes from a web-app page's HTML or CSS, signed in or signed out, including sign-in, and no
  document gives an exact value (a colour code, a size, or a typeface or icon-set name not recognisable on the
  screen by eye) for the web app's look; no font file or icon artwork comes from the site, and no icon without an
  open licence is used
- [ ] Code takes contract facts from `docs/arch/` or recorded fixtures, never from upstream source
- [ ] Every fixture names the release, by tag and full commit SHA, or the Cloud recording date it came from
- [ ] No upstream logo, screenshot, copy text, translation string or asset is in the repository, except the README
  title and logo under the owner exception
- [ ] The README and the about screen carry the independence statement with the upstream link
- [ ] Every release named is a published, non-draft, non-prerelease GitHub release, written with tag and full
  commit SHA
- [ ] Every route a feature uses exists at the lower bound or is covered by a server declaration, as the
  feature's PRD or ADR records it per route, with tag and commit or the mapped declaration
- [ ] Every outcome a feature's document lists, failures included, has a recorded exchange at both bounds, the
  lower bound's `.0` release and the upper bound, each naming its bound by tag and full SHA, unless the document
  records it as absent at the lower bound or not producible at a bound
- [ ] Shared failures of the client's one mapping are recorded once for the client, not per route
- [ ] At both bounds, the app's client code still produces each recorded request or live message, matched on
  method, path, query, the body outside its named varying fields and the listed headers; each recorded reply or
  event decodes with the app's schemas
- [ ] An event caused by another client is recorded with the action that triggered it, the role or test account
  that acted and the command or request used
- [ ] No body field that carries a state or a value the feature sets is named as varying
- [ ] Every outcome named absent at the lower bound or not producible at a bound has a reason the review accepted,
  and appears beside the claim
- [ ] No code branches on `server_version`, on its value or on whether it is present, except to show it in the
  diagnostics view
- [ ] A feature claims compatibility only through a check on the main branch that passes, at both bounds, for every
  recorded exchange of the outcomes its document lists, including the client's shared-failure exchanges and events
  caused by others; no statement in the app or a document stands in for it
- [ ] No feature is released while its check has not passed at both bounds
- [ ] The range file holds the two bounds and no proof state
- [ ] A move of either bound, a rolling raise included, waits for passing recordings at the new release for every
  recorded exchange of a feature whose check passes on main, including the client's shared-failure exchanges
- [ ] A recording that fails at a new upstream release is fixed in the app, keeping the lower bound passing, before
  the upper bound moves
- [ ] The release gate covers every build published on a semver tag, pre-release tags included
- [ ] A build on a semver tag lets a user reach only features whose check passes at both bounds, and a feature it
  keeps unreachable cannot be turned on after publishing
- [ ] In code that runs in the app, the bounds are read from the range file of decision 16 and appear nowhere
  else; fixture provenance under decision 4 is outside this check
- [ ] Code kept only for older releases is removed only after a merged change raised the lower bound, accepted by
  the owner unless it is the rolling raise
- [ ] `AGENTS.md` carries the source rule and links this record
- [ ] A disposable test server runs the bound's `multica-backend` image with at least `DATABASE_URL`, `APP_ENV=test`
  and `DO_NOT_TRACK=1`, with no `JWT_SECRET`, no email service and `PORT` unset, on an empty
  `pgvector/pgvector:pg17` database, and it is removed at the end. Its only other setting is one this record
  proposes, today `RATE_LIMIT_AUTH`
- [ ] Nothing outside the run's machine reaches the disposable server. Not checkable until the bind-address question
  of decision 22 closes
- [ ] The fixed code is generated at run time. No six-digit literal in the repository is passed as
  `MULTICA_DEV_VERIFICATION_CODE`
- [ ] Before testing, the run compares the full 40-character `commit` from `GET /health` with the bound's SHA in
  the range file, and fails on any difference
- [ ] Test setup gets its account by send, then verify with the fixed code. It uses a fresh address under a name
  reserved by RFC 2606 or RFC 6761 and a fresh slug each time, and creates the workspace and token with the
  requests of decision 23
- [ ] No sign-in code, JWT or `mul_` value is in the repository or its history. Nothing in the effective
  configuration of the job that starts disposable servers supplies a secret other than the automatic `GITHUB_TOKEN`.
  That configuration includes workflow- and job-level `env` and what is passed to reusable workflows and actions.
  Neither the job nor any workflow that calls it uses `secrets: inherit`, and the job selects no `environment`
- [ ] The job that starts disposable servers sets `permissions` explicitly to `contents: read` and no other
  permission. A person or a separate workflow opens the pull request that adds its recorded exchanges. The run
  artifact as the handoff waits for the check in Open Questions
- [ ] No feature's compatibility claim cites decision 23 or a live run as its evidence, and no release relies on a
  live run in place of stored exchanges
- [ ] An exchange recorded against a disposable server names its bound by tag and full SHA. It names every setting
  that differs from upstream's defaults: at least the five of decision 24, and `DATABASE_URL`. It never gives the
  code's value or the value of `DATABASE_URL`. It reaches main only through a reviewed change
- [ ] Tests against a disposable server use Testcontainers in CI, with Podman as the engine. Whether the engine is
  Podman is not checkable until the engine-check question of decision 25 closes

## References

- [prd-003](prd-003-server-connection.md) - Related: Proposed constraints this record fits: support decided from
  declarations, never from the version a server reports (FR-031), the reported version shown (FR-003), Cloud and
  self-hosted alike (NFR-006), and a newer server's replies (US-5, FR-033 to FR-035)
- [AGENTS.md](../../AGENTS.md) - Leads to: The source rule for builders and reviewers
