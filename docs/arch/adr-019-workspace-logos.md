---
name: "adr-019-workspace-logos"
description: "Load a workspace's logo without the sign-in, over https or from the person's own server, and keep one image per workspace; the signed-in person's own picture loads from the server alone. Load when fetching, storing, removing or logging a workspace logo or the person's own picture."
type: "adr"
status: "proposed"
---

# Workspace Logos: Where They Load From and What the Phone Keeps

> [!NOTE]
> Proposed to supersede in part [adr-004](adr-004-multica-client.md), for workspace logo requests only: in decision 1,
> that only two kinds of request go to an address other than the active server's; in decisions 3 and 14, that every
> request carries the client's identity, and every try an `X-Request-ID` and a place in an entry of its own; and in
> decisions 7 and 11, that every reply is decoded with a schema and every failure goes through the shared mapping.
> The rest of adr-004 stays as it is.

## Context

A workspace should look on the phone as it does in Multica, so a person with several finds the right one at a glance,
with or without a signal. The agreed design shows the initial at once and puts the logo in its place when there is
one. This record decides no screen. It settles what that design left open: which addresses the app loads a logo from,
what the request carries, and what stays on the phone.

The server gives each workspace an `avatar_url`, and the image is often not on the server itself. An earlier reading
of the server found two forms: a storage address that loads for anyone, and a signed path on the server. **That list
was incomplete.** There are four, and a signed path may also redirect to another host:

| Form of `avatar_url` | When the server sends it | What fetching it takes |
|---|---|---|
| 1. An `https` address on a storage network (CDN) | Storage with a CDN domain whose addresses are not signed | Nothing. The server infers that it is public and does not test it |
| 2. A path on the server, `/api/avatars/<signature>/<file>` | Other storage, local disk included | Nothing more: the signature in the path is the credential. The reply is the image, or a redirect to a signed storage address that works for 30 minutes by default |
| 3. Form 2 behind the server's configured public address | As form 2, when `MULTICA_PUBLIC_URL` is set | As form 2. The host may differ from the one the person typed |
| 4. Any other text, passed on unchanged | An owner or admin set it through the API: another site's address, `data:`, `emoji:`. Also an uploaded SVG, if it was set before the server began to refuse one | Unknown. Multica adds no credential and promises nothing |

None of them needs the person's sign-in. In forms 2 and 3 the path is the same, and the server that sent the address
is the one that signed it, so it can be asked for the image at the address the person typed. The phone cannot tell
form 1 from an `https` address in form 4, because it does not know which storage domain the server uses.

## Decision

Every decision here is proposed for the owner to accept, except decision 13, which the owner has made.

### Loading

1. **A logo request carries nothing of the app's, to any host, the person's own server included.** No sign-in, no
   cookie, no client identity headers and no `X-Request-ID`. Its outcome is only "loaded" or "failed": it does not
   become one of adr-004's failure kinds, so a 401 never signals the sign-in service or raises a prompt. This applies
   adr-014 decision 7 to images.

2. **An address whose path starts with `/api/avatars/` is loaded from the active server, whatever host it names.** The
   app takes the path and resolves it against the server's address, as it does a relative one. No other host is
   contacted for the first request, and the logo loads even when the server's public address is not reachable from
   the phone. This applies only to the address the list gave, never to a redirect's target, which is used as sent.

3. **A logo loads over `https` from any host, and over plain `http` only from the active server's own origin**, meaning
   the same scheme, host and port, when the person accepted that server over `http`. The rule is applied after
   decision 2, to the first address and to every redirect, before anything is sent there. The number of redirects is
   bounded.

   | Where plain `http` appears | Result |
   |---|---|
   | A signed path, on a server reached over `http` | Loads, like that server's other data. The sign-in already crosses that link and is worth more than the image |
   | Any other address on `http` | Loads only if it is the active server's own origin |
   | A redirect to `http` | Followed only from `http`, and only to the server's own origin. Never from `https` |

   The person was warned about one server and accepted it. That does not cover a host they never saw.

4. **What cannot be loaded falls into one of two groups**, and only the first removes a logo the phone holds. Neither
   shows an error.

   | Group | What is in it | What happens |
   |---|---|---|
   | **No usable address**, known before anything is sent | `avatar_url` absent, null, empty or not text; `data:`, `emoji:` or any other scheme; `http` that decision 3 refuses | Nothing is sent. A held logo is removed and the initial shows |
   | **Failed load**, anything after the first request is started | No connection, a time limit, any error status, a redirect that is refused or one too many, a reply that is not an image the phone can draw (SVG included), an image above the size limit, an image that could not be saved | A held logo stays, offline included; without one the initial shows. The load is due again after the next successful refresh |

5. **A logo is due whenever the phone holds no image from the address now listed.** This is checked for every listed
   workspace, on screen or not, after each successful refresh of the workspace list, so the picker is complete
   offline. An interrupted load, a failed save or a missing file is therefore made good by the next refresh, and an
   unchanged logo is not loaded again. The address compared is the one the list gave, never a redirect's target.
   Loads never delay the list, and only a few run at once.

6. **A load is a read, with the limits and repeats adr-004 decision 8 gives every read.** One dropped request then does
   not leave the initial until the next refresh. A repeat starts again from the listed address, because a redirect's
   target expires.

### Keeping

7. **The phone keeps one image per workspace, under its server and account, together with the address it came from.**
   They are saved as one: an interruption leaves the earlier pair or the new one, never a mix. The image is a file in
   the app's private storage, a third store beside the two of adr-014 decision 1, and outside backup like them. A logo
   that cannot be saved never costs the list or the agents copy.

   The address is kept only here, not in the saved workspace list. It may be signed, but all it opens is the image
   stored beside it, so it gives nothing more to someone who can already read the app's storage.

   This is the only copy. The logo is drawn from it, and the image request leaves nothing in a network or image cache
   on disk, which sign-out would not reach.

8. **A finished load is saved only if its address is still the listed one.** One overtaken by a newer address, or by
   the logo's removal, is discarded. So is one whose account, server or workspace has gone (adr-014 decision 14).

9. **The image leaves with the other copies of its workspace.**

   | What happens | The logo on the phone |
   |---|---|
   | A complete workspace list no longer has the workspace | Removed (adr-014 decision 10), also when an earlier incomplete list had already left the workspace out |
   | A list has entries that cannot be read | Kept for every workspace missing from it: such a list never establishes a loss |
   | Sign-out, or another account signs in | Removed (adr-014 decisions 11 and 13) |
   | The server is forgotten or replaced | Removed (adr-014 decision 9) |
   | The sign-in is refused, or there is no connection | Kept and shown (adr-014 decision 12) |

   Startup finishes a removal that sign-out, an account change or a server change had begun, and deletes images of a
   server or account the phone holds nothing else of. It never judges by the workspace list: a saved list that is
   incomplete or cannot be read deletes no image. A lost workspace's removal that was interrupted is finished by the
   next complete list.

### Logs

10. **No logo address is ever logged.** Whoever holds a signed address can load the image, and the phone cannot tell
    which addresses are signed, so all are treated as signed, redirect targets above all. None appears in the
    console, a trace, an error's text, diagnostics or its copied text.

    Diagnostics get at most one entry for logos per refresh, and none when no logo was due. It holds a fixed name, when
    the loads ran, how many loaded, and how many failed for each reason. The reasons are a fixed list, such as
    "redirect refused" or "too large", and carry no address, so the record says why a logo is missing. Many
    failing logos therefore cannot push out the 50 entries that adr-004 decision 14 keeps. The entry does not count as
    the server's last success.

### Compatibility

11. **The workspace list reads one more field, `avatar_url`, and no version is checked.** Every form is older than the
    lower bound of [adr-006](adr-006-multica-compatibility.md), `v0.15.0`, so no server in the supported range lacks
    them. On a server without the field or the signed path, the initial shows by decision 4.

    | Behaviour | First release | Upstream commit |
    |---|---|---|
    | `avatar_url` on a workspace, passed on as stored (forms 1 and 4) | Multica v0.3.14 | `700cd9740` |
    | The signed path (forms 2 and 3) | Multica v0.4.14 | `607209de7` |
    | The signed path for local disk too | Multica v0.8.2 | `4d8cdc3d0` |

    adr-006 is not amended. Its decision 9 is met, since the signed path exists at the lower bound. Its decision 13
    still asks the build for recorded exchanges at both bounds, and its decision 20 for no refusal by version.

12. **The saved workspace list does not change.** A list saved by an earlier build opens with initials until the next
    refresh, and an earlier build can read one saved by this build.

### The person's own picture

13. **The signed-in person's own picture loads only from the server the phone is connected to, and is kept on the
    phone.** The owner decided this on 2026-12-26.

    `GET /api/me` gives the person an `avatar_url`, in the forms in Context. For a person who signed in with Google it is
    an address on a Google host. **The app sends a request for the picture to the active server's own origin and to no
    other**, a redirect's target included. Decision 2 comes first, so a signed path behind the server's public address
    is asked for at the active server. An address on any other host is no usable address (decision 4): nothing is sent,
    a held picture is removed and the initials show. A redirect that leaves the server is a failed load. Workspace logos
    keep decision 3, and agent pictures keep adr-020.

    **The picture is saved like a logo (decision 7).** It shows offline and once the sign-in has ended with no new
    request, is loaded again only when its address changes, and leaves the phone at sign-out, when another account signs
    in, and when the server is forgotten or replaced.

    Otherwise decisions 1 to 10 apply, with the logo's limits and these readings:

    | In decisions 1 to 10 | For the person's picture |
    |---|---|
    | The workspace list, and its refresh | The account, read when the app starts, after a sign-in and on each return to the foreground |
    | One image per workspace (7) | One per account, in a folder of its own beside the account's workspaces |
    | A lost workspace (9) | Does not arise. The other rows of decision 9 apply |
    | One diagnostics entry per refresh (10) | An entry of its own, by the same rules |

    **The saved account gains three optional values:** the linked GitHub login, when the account was made, and what
    agents are told about the person. A value the server does not give is absent. The picture's address is not among
    them, by decision 7. An account saved by an earlier build opens without them until the next read, and an earlier
    build can read one saved by this build.

    A read of the account replaces the saved one only while that account is still signed in on that server
    (adr-014 decisions 13 and 14). A refused read ends the sign-in, as for any request. Any other failure changes
    nothing saved, the picture included. Every request for the account asks the platform's HTTP cache to keep nothing
    of the reply, since no sign-out reaches that cache.

## What This Changes in Other Records

| Record | Effect |
|---|---|
| adr-004 decision 1 | **Amended.** Loading a logo is a third kind of request that may go to another host. The server check's own redirect rules are unchanged |
| adr-004 decision 3 | **Amended.** A logo request sends no client identity |
| adr-004 decisions 7 and 11 | **Amended.** A logo's reply is an image, not decoded with a schema, and its failure is not mapped to a failure kind |
| adr-004 decision 8 | Applied, not changed |
| adr-004 decision 14 | **Amended.** A logo request sends no `X-Request-ID`, and one entry covers a refresh's logos. **Extended** by decision 10, on addresses |
| adr-004 decision 31 | Unchanged. Whether an agent's avatar loads from another host stays open |
| adr-006 decisions 9, 13 and 20 | Applied, not changed |
| adr-014 decision 1 | **Extended.** Image files are a third store, outside backup. The protected store still holds only the credential |
| adr-014 decision 6 | **Extended.** It left open whether the app loads images from another host. For workspace logos it does, without the sign-in, and that is still not a second server connection |
| adr-014 decision 7 | Applied, not changed |
| adr-014 decision 13 | **Extended** by decision 13. The saved account holds more, and is read again after sign-in |
| adr-014 decisions 9 to 14 | **Extended** to the image, by decisions 7 to 9 |

## Consequences

- A workspace is recognised by its logo, offline too, and the sign-in never travels with an image.
- **Accepted cost: another host sees the phone's IP address**, the time of the load and whatever the platform's own
  HTTP client sends. It may be the server's storage provider, or a site that an owner or admin of the workspace chose.
  Loading only from the person's own server would avoid this, but would drop the logo on every server whose storage is
  elsewhere, possibly Multica Cloud included.
- **Loading an unchanged logo once limits what that host learns, but does not remove it.** A host that keeps failing, or
  an admin who keeps changing the address, gets a request after each successful refresh, and so could see roughly when
  the app is used. A logo that is too large or cannot be drawn is likewise downloaded again after each refresh.
- **Accepted cost: some self-hosted servers show only initials for their logos.** This happens when the server
  redirects to its own storage over plain `http`. By default Multica sends the image itself for storage hosts it
  recognises as private, but `.ts.net` names and `100.64.0.0/10` addresses are not among them, although the app
  accepts a server there. The person sees no reason, only the initial. The operator can fix it by setting
  `ATTACHMENT_DOWNLOAD_MODE=proxy`, which makes the server send images and other attachments itself, or by serving the
  storage over `https`. Following such redirects would mean sending requests over `http` to hosts the person never
  accepted.
- If an owner sets the signed address of a logo on a different Multica server, decision 2 asks the wrong server.
  That is a failed load: an earlier logo stays, and without one the initial shows. Uploading the image fixes it.
- **Accepted limit: an image replaced behind an unchanged address does not update.** Every upload gets a new address,
  so a logo changed in Multica's settings is loaded after the next successful refresh. Only a form 4 address, or a file
  an operator overwrites in storage, can change unseen.
- **Accepted cost: a person whose picture is on another host shows as initials.** That is everyone whose picture comes
  from a Google sign-in, until they upload one, and everyone on a server that hands uploads out from a separate storage
  host, by address or by redirect. In exchange no other host learns the phone's IP address from the person's picture.
  Whether Multica Cloud serves uploads itself is an open point below.
- A person's picture is deleted at the next start if no workspace list was ever saved for the account, since startup then
  finds nothing else of it. The read at that start loads it again.
- An `https` address set by an admin can name a device on the phone's own network. The app would send it a bare `GET`.
- A server that changes its signing secret, public address or storage gives every logo a new address, at the cost of
  one more download each.
- The app must enforce the `http` rule itself: Android's cleartext setting is app-wide. An image component given the
  address directly follows redirects unchecked, so it cannot do the loading.
- Images in files need cleanup of their own. An app rolled back to a build from before logos would leave them behind
  at sign-out, until a newer build starts. Keeping them in app storage would avoid that, but they would then share its
  6 MB default limit on Android with every list ([adr-018](adr-018-agent-detail-copy.md), Evidence).

## Evidence

Read in `multica-ai/multica`, not run, at `bfdc2dcd86e9fbc7831f6d7e42c570aa1a876f5b` (v0.17.1). Paths are under
`server/`.

- **The field:** `internal/handler/workspace.go`, on every workspace, a guest's included. It can be null or empty.
- **The forms:** `internal/handler/avatar.go` (`resolveAvatarURL`, `absolutizeAvatarPath`, `acceptAvatarURL`),
  `internal/handler/file.go` and `internal/storage/s3.go`. Only an owner or admin can set the field
  (`cmd/server/router.go`).
- **SVG:** `acceptAvatarURL` refuses, with a 403, to set an SVG that the server recognises as its own upload
  (`avatarKeyIsPublishable` in `avatar.go`).
- **No sign-in:** the `/api/avatars/` route is registered outside the signed-in groups (`cmd/server/router.go`), and
  `ServeAvatar` in `avatar.go` reads none. It answers the same 404 for a bad signature and for a missing file.
- **Redirects:** `ServeAvatar` redirects to signed storage, or sends the image itself for local disk and private
  storage. The 30 minutes is the default of `ATTACHMENT_DOWNLOAD_URL_TTL`.
- **A new address per upload:** `file.go` gives each upload a new file name, and the signature depends only on that
  name and the server's secret.
- **The same path in forms 2 and 3:** `absolutizeAvatarPath` puts `MULTICA_PUBLIC_URL` in front of the path the server
  signed, and the signature does not cover the host. That the typed address serves it too is inferred, not run.
- **Storage hosts treated as private:** `shouldProxyAttachmentURL` in `file.go`, used when no download mode is set. The
  review of this record found it unchanged at v0.15.0, v0.17.0 and v0.17.1.
- **The range:** `avatar.go` is the same file at both bounds, `2e230d5e40549caa4ccafa71fb444274dfaccfbd` (v0.15.0) and
  `1d0a81802feb37dd60091fd7c365a6035c1ed99e` (v0.17.0), and at v0.17.1. The route is registered at each.

## Checks

- Load a logo from the server, from another host and through a redirect to another host, signed in each time. No
  request carries a sign-in, cookie, client identity or `X-Request-ID`. The check fails if one does.
- On a server accepted over `http`, its own logo loads. An `http` logo on another host shows the initial. A redirect
  from `https` to `http`, or to `http` on another host, is a failed load. Nothing is sent to any refused address.
- Connect by an address other than the server's `MULTICA_PUBLIC_URL`, and make the public one unreachable: an uploaded
  logo still loads, and nothing is sent to the public address.
- With a logo held, list each value of the first group of decision 4: the image is removed, the initial shows and
  nothing is sent. With a logo held, cause each failure of the second group: the held logo stays, offline after a
  restart too, and the next successful refresh tries again. Neither shows an error or a sign-in prompt, a 401 included.
- Refresh twice with the same address: one load. Upload a new logo and refresh: the new one shows. Drop the first
  request of a load: a repeat brings the logo without another refresh.
- Change the logo and stop the app after the list is saved but before the image is. Start it and refresh: the new logo
  shows. The same after a save that failed, and after the image file was deleted.
- While a logo loads, let a refresh list another address, then no logo: the late image is never shown or saved.
- With several workspaces, refresh without opening the picker, then go offline and open it: every logo shows.
- Remove a workspace's logo and refresh: the initial shows and the image is gone.
- Sign out, lose the workspace, forget the server, and sign out while a logo is loading: after each, no image is left
  in the app's files or caches. Stop the app during a sign-out and start it again: the same. Stop it while a lost
  workspace is being removed: the same after the next complete list.
- Load a list with one unreadable entry and restart, then restart with a saved list that cannot be read: no logo is
  deleted. A complete list without that workspace then deletes its logo.
- Search the console, traces, errors and copied diagnostics of these runs for each logo address and redirect target:
  none is found. With 30 failing logos, one refresh adds one diagnostics entry.
- Open a list saved by the build before this one, offline: every workspace shows its initial.
- Repeat the checks on requests, failures, removal and logs with the person's own picture. List one on another host, then
  one that redirects there: initials show, and nothing is sent to that host.
- Open an account saved by the build before this one, offline: initials, and no details. Fail the next read: the saved
  account is unchanged. Hold a read, sign out or sign in as someone else, then let it answer: nothing of it is saved.

## Open Points

For the build to set, each stated with its reason: the image size limit (decision 4), the redirect limit (decision 3)
and how many logos load at once (decision 5).

Only a running server can settle these. The first could reopen decision 2. The others change no rule, since a logo that
does not load shows the initial or the earlier logo:

- whether the address the app uses serves `/api/avatars/` without a sign-in of its own: Multica Cloud's API address, and
  the address the person typed for a self-hosted server behind a reverse proxy. Where it does not, every uploaded logo
  with a signed path fails, even if the server's public address would have worked;
- which form Multica Cloud sends, and which host it redirects to;
- whether a given storage address really is public, and what caching its CDN asks for.

## References

- [prd-007](prd-007-first-release-agents.md) - Source: choosing a workspace, and reading it offline
- [adr-004](adr-004-multica-client.md) - Supersedes in part: decisions 1, 3, 7, 11 and 14, for logo requests only
- [adr-006](adr-006-multica-compatibility.md) - Source: the supported range and the use of upstream source
- [adr-014](adr-014-phone-storage.md) - Extends: decision 1, with a third store; decision 6, on images from another host; and the removal rules
- [adr-018](adr-018-agent-detail-copy.md) - Source: the size limit of app storage on Android
