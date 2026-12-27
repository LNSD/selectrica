---
name: "adr-020-agent-pictures"
description: "Load agent and squad pictures by the workspace logo's rules, without the sign-in, and keep one per agent or squad beside its workspace's copy, within tighter limits. Load when fetching, storing, removing or logging an agent's or a squad's picture, or reading its avatar_url."
type: "adr"
status: "proposed"
---

# Agent Pictures: Where They Load From and What the Phone Keeps

> [!NOTE]
> Proposed to supersede in part, for agent pictures only:
>
> - [adr-019](adr-019-workspace-logos.md): in decisions 4 and 5, that a failed load is due after every refresh; and its
>   statement that agent avatars stay open.
> - [adr-018](adr-018-agent-detail-copy.md): in decision 2, that keeping the picture is a separate decision.
> - [adr-004](adr-004-multica-client.md): in decision 31 and its open points, that loading an avatar from another host
>   is open; and the parts of decisions 1, 3, 7, 11 and 14 that adr-019 replaces for logos.
>
> The rest of each record stays as it is.

## Context

Each agent in the list has an avatar: a picture, an emoji or a placeholder. The owner decided on 2026-12-24 that the
first agent rows show pictures, under a rule set here first. adr-019 already has one for workspace logos: load without
the sign-in, keep the image in a file, remove it with its workspace. This record applies it to agents and states only
what differs. It decides no layout.

Four things differ. The server's default picture has a path that adr-019 does not name, and that the oldest supported
server lacks. A list can hold hundreds of agents, where a phone has a few workspaces. Live events can reload the agent
list about once a second. And any member can set the picture of an agent they own, where only an owner or admin sets a
logo.

## Decision

Every decision here is proposed for the owner to accept. The owner settled two choices on 2026-12-24: pictures load from
any `https` host (decision 1), and each may take 2 MiB, stored as sent, with no total (decision 8).

### Loading

1. **An agent's picture loads by adr-019 decisions 1 to 6, through the same loading code**, with the changes below.
   The request never carries the sign-in, a cookie, client identity headers or an `X-Request-ID`, to any host, the
   person's own server included. Another host is contacted over `https` only, and any host may be, as for logos.

2. **Each form of `avatar_url` has one result.**

   | Form | What the app does |
   |---|---|
   | `emoji:` and one visible character, after white space around it is trimmed | Draws the character. Nothing is sent |
   | `/api/agent-avatars/v1/<number>.png`, the server's default picture | Loads it from the active server, as any relative path |
   | A signed path, `/api/avatars/…`, relative or behind the server's public address | Loads it from the active server, whatever host it names (adr-019 decision 2) |
   | Any other `https` address, a storage network's included | Loads it from that host |
   | Any other relative path, or an `http` address | Loads it only as adr-019 decision 3 allows |
   | Null, empty, absent or not text; `data:`; any other scheme; `emoji:` followed by nothing or by more than one visible character | Shows the placeholder. Nothing is sent |

   One visible character means one extended grapheme cluster, as Unicode defines it (UAX #29). A joined emoji such as
   `👩‍💻`, one with a skin tone and a flag are each one, although they are several code points. A single letter is
   one too, and is drawn, because Multica draws any text there. Longer text would not fit the avatar.

   A value the app cannot use never makes the agent unreadable.

3. **adr-019 decision 2 is not widened to the default path.** That decision replaces the host of a signed path, because
   the server may put its public address in front. The server always sends the default path without a host, so
   resolving it against the active server is enough. An absolute address with that path was typed by someone, and loads
   from the host it names, like any other.

4. **The default path is requested only when the list names it.** The route is new in Multica v0.15.1, after the lower
   bound of [adr-006](adr-006-multica-compatibility.md), so adr-006 decision 9 asks for a server declaration that covers
   it. This record maps one: an `avatar_url` that starts with `/api/agent-avatars/v1/`. The app never makes up such a
   path.

   The declaration is usual, not certain. A server that has the route builds the value from the same constant that
   registers it (Evidence). But the value can also be typed through the API, and a v0.15.0 server stores it without
   having the route. That is safe here. adr-006 decision 9 guards against an app that cannot tell a missing route from a
   missing item, and learns it only after the person acted. This is a read nobody asked for by hand, its failure
   never becomes one of adr-004's failure kinds, and it ends at the picture already held or the placeholder.

   Under adr-006 decision 13 the route owes a recorded exchange at the upper bound. At the lower bound, v0.15.0, it is
   listed as absent, with its first release, v0.15.1 (`ad2c3d2f2bed6d0e07b7bb53973fab090d00680e`), as the reason.

5. **A failed picture waits before it is tried again.** After a failed load, its address is not requested again for five
   minutes. The first list loaded after that makes it due.

   **The wait ends early when there is a reason to expect a different result:** the app restarts, the live connection is
   accepted again after a drop, a return to the app reloads the list, or the person refreshes by hand. The next
   list then makes the picture due. So a picture lost in a tunnel comes back with the signal.
   A load that began before the live connection came back, and fails after it, gets no wait and is tried once more at
   once, because the list that followed has already loaded.

   The wait belongs to one server, account, workspace, agent and address. The same path on another server, or on another
   agent, is not held back by it, and a new address is due with any list. It is kept in memory only and forgotten at
   sign-out.

   Any other list, one reloaded for a live event above all, leaves the wait running. Without it, live events could make
   the app download an unusable picture about once a second.

6. **Every agent in the loaded list is covered, on screen or not**, so the list and each detail are complete offline.
   The list shows first and never waits for a picture. Only the open workspace's list loads, so a workspace never
   opened on this phone has neither agents nor pictures.

7. **Logos load first, and only the open workspace's pictures load.** A free slot (decision 8) goes to a due logo, then
   to the open workspace's pictures in the order of its list. Leaving the workspace, by a switch or a sign-out, stops
   its queued and running picture loads. A stopped load has not failed, so it has no wait: it is due when that
   workspace's list next loads. Pictures already saved stay.

### Limits

8. **A picture has tighter limits than a logo**, because their cost is multiplied by the number of agents.

   | Limit | Logo, as built | Agent picture | Reason |
   |---|---|---|---|
   | File size | 5 MiB | 2 MiB | A picture cropped by the web app is 512×512, which is 1 MiB even uncompressed. The rest is room for pictures set by the CLI, which sends them uncropped |
   | Longest side | 4096 pixels | 2048 pixels | Drawn whole, one decodes to 16 MB, not 64 MB |
   | Loads at once | 3 | The same 3, shared with logos | More agents must not take the connection from the lists |
   | Redirects | 5 | 5 | No difference |

   A picture over a limit is a failed load. These limits hold for one picture, not for a screen: ten rows at the largest
   side, drawn whole, would still take about 160 MB. So a picture is decoded at the size it is drawn, as a logo is.
   A picture is stored as sent, and there is no limit on the total for a workspace.

### Keeping

9. **The phone keeps one image per agent, under its server, account and workspace, with the address it came from.** It
   is saved as adr-019 decisions 7 and 8 say: in the same file store, outside backup, image and address together, with
   no other copy in a cache. A load overtaken by a newer list is discarded.

   **The agents copy holds the emoji, never an address.** This keeps adr-018 decision 2 as it is for the copy. The
   screen shows the emoji in the copy, else the image on the phone, else the placeholder.

10. **A picture leaves with its agent, and with everything its workspace's copy leaves with.** What a list removes is
    removed only after the new agents copy is saved. If that save fails, the earlier copy stays and so do its pictures.
    A removal that was interrupted is finished by the next list that is saved.

    | What happens | The picture on the phone |
    |---|---|
    | The list has the agent with a new address | Kept until the new image is saved |
    | The list has the agent with an emoji or no usable address | Removed |
    | A list with no unreadable entry no longer has the agent: archived, deleted or no longer shared | Removed |
    | A list with unreadable entries lacks the agent | Kept: such a list never establishes a loss |
    | A load fails, the sign-in is refused, or there is no connection | Kept and shown |
    | The workspace is lost, sign-out, another account signs in, the server is forgotten or replaced | Removed, by the rules of adr-019 decision 9, interrupted removals included |
    | The workspace's logo is removed or replaced | Kept |

    As with the details (adr-018 decision 7), losing access to an agent reaches the phone only when that workspace's
    list next loads.

### Who sees what

11. **A guest sees the same pictures as a member**, for the agents in their list. The server sends a guest the same
    `avatar_url`, and no form needs more than the address.

12. **A list saved by an earlier build opens offline with placeholders**, emoji included, since that build kept neither.
    The next load fills them in. The stored format stays at version 1 (adr-018 decision 10). Pictures lie in the same
    place per server and account as logos, so an earlier build that knows logos removes them at sign-out too. It may
    also drop some sooner, and they load again.

### Logs

13. **adr-019 decision 10 applies: no picture address is ever logged**, the default path included, so there is one rule.
    Diagnostics get at most one entry for each list that started picture loads, with counts and reasons only.

### Squads

14. **A squad's picture follows every decision here, through the same code**, with "squad" in place of "agent".

    - `avatar_url` of a squad ([adr-004](adr-004-multica-client.md) decision 37) has the forms of decision 2. In place of
      the placeholder the app shows the squads' mark, never a letter or a part of the name.
    - The phone keeps one image per squad, in a folder beside the agents', so a squad and an agent with one ID never share
      an image. The squads copy holds the emoji, never an address.
    - A picture leaves with its squad, and with everything its workspace's copy leaves with (decision 10).
    - The slots of decision 8 are the same three. Any member who may manage a squad can set its picture, so the accepted
      costs on hosts hold for squads too.

## What This Changes in Other Records

These take effect only if this record is accepted, and for agent pictures only.

| Record | Effect |
|---|---|
| adr-019 decisions 1 to 3 and 6 to 10 | Applied to agent pictures, not changed |
| adr-019 decisions 4 and 5 | **Amended** by decision 5 here, on when a failed load is due again. The rest is applied. Logos keep the original |
| adr-019, effect on adr-004 decision 31 | **Superseded.** It left agent avatars open. This record settles them |
| adr-019, open point on a server address that asks for a sign-in | Answered for default pictures on Multica Cloud, which need none. Still open for signed paths |
| adr-018 decision 2, avatar row | **Settled.** The address stays out of the copy. The picture is kept in a file |
| adr-018 decision 6 | **Extended** to pictures, by decision 10 |
| adr-004 decision 31 and its open point, on an absolute address on another host | **Settled** by decisions 1 and 2 |
| adr-004 decisions 1, 3, 7, 11 and 14 | **Amended** exactly as adr-019 amends them for logos |
| adr-006 decisions 9 and 13 | Applied, by decision 4 |
| adr-014 decisions 1, 6 and 9 to 14 | **Extended** to agent pictures, as adr-019 extends them to logos |

## Consequences

- Agents look on the phone as they do in Multica, offline too, and the sign-in never travels with a picture.
- **Accepted cost: more people can choose a host that sees the phone.** A member can point their agent's picture at a
  site of their own. That site then learns the IP address of each phone that loads the list, and when. By changing the
  address while people have the list open, they learn who is online now. A picture that loads is requested once for
  each address. One that always fails, such as a 404 on purpose, is requested again whenever decision 5 allows it, so
  its host sees roughly when the app is in use without any change of address.
  Loading only from the person's own server would prevent this, but would also drop uploaded pictures on every server
  with public storage elsewhere, because the phone cannot tell that storage from any other site.
- **Accepted cost: an `https` address can name a device on the phone's own network.** The app sends it a bare `GET`. For
  a logo only an owner or admin can set such an address. Here any member who owns an agent can.
- **Accepted cost: a picture that failed while the live connection stayed up can stay a placeholder for five minutes or
  more**, until a list loads after the wait. So can a guest's, since a guest's live updates are stopped, unless the
  guest refreshes by hand or returns after time away. The repeats of adr-004 decision 8 cover a single dropped request.
- **Accepted cost: a host that does not answer delays the other pictures.** Each load can hold a slot for up to 30
  seconds, so 60 such pictures hold all three for about ten minutes. A due logo takes the next free slot, so it waits 30
  seconds at most behind them.
- **Accepted cost: a picture over 2 MiB or 2048 pixels never shows**, and the person sees no reason. The CLI accepts up
  to 5 MB. Uploading it in the web app crops it and fixes this.
- **Accepted cost: storage is bounded only by the number of agents.** 200 agents at the limit would take 400 MiB. Default
  pictures are about half a kilobyte each. Scaling pictures down when they are saved would take far less, but adds an
  image step the logo code does not have. A total for each workspace would need a rule for which agents lose theirs.
- A picture can stop loading at an unchanged address, because the server stops serving a file once it is attached to an
  issue, comment, chat or task. The phone keeps the image it has.
- **Accepted limit: an image replaced behind an unchanged address does not update**, as for logos.
- A `data:` picture is never drawn or stored, but it still arrives inside the list and slows it. Nothing here
  prevents that.

## Evidence

Read in `multica-ai/multica`, not run unless said. Paths are under `server/`. The range's bounds are
`2e230d5e40549caa4ccafa71fb444274dfaccfbd` (v0.15.0) and `1d0a81802feb37dd60091fd7c365a6035c1ed99e` (v0.17.0). The
source was read at v0.15.0 and at the later `bfdc2dcd86e9fbc7831f6d7e42c570aa1a876f5b` (v0.17.1). `avatar.go`,
`agent_avatar.go`, `guest.go` and the web app's crop are the same files at v0.17.0 and v0.17.1. `agent.go` and the CLI's
`cmd_agent.go` differ between those two; `canManageAgent` was read at v0.17.0 as well.

- **The forms:** `internal/handler/agent.go` and `avatar.go` (`resolveAvatarURL`, `absolutizeAvatarPath`). Agents and
  workspaces share this code, and `avatar.go` is the same file at both bounds.
- **Text after `emoji:`** is trimmed and drawn whatever it is: `packages/ui/lib/avatar-emoji.ts` at v0.17.0, from the
  repository root.
- **The default picture:** `internal/handler/agent_avatar.go`. `RobotAvatarPath` both builds the stored value and
  registers the route in `cmd/server/router.go`. First release v0.15.1, by commit `fe69d008`. At v0.15.0 the default is
  a random emoji and the route does not exist. No migration of existing agents was found.
- **Who can set it:** `CreateAgent` and `canManageAgent` in `agent.go`: a member who may use the runtime creates an
  agent, and its owner or a workspace owner or admin changes it. An address outside the server's storage is stored
  unchecked (`acceptAvatarURL`). Guests receive the same field (`guest.go`).
- **Files that stop being served:** `avatarKeyIsPublishable` in `avatar.go`.
- **Sizes:** all 648 default pictures are 346 to 517 bytes (run locally from the v0.17.1 code). The web app crops to
  512×512 (`packages/views/common/avatar-crop.ts`, from the repository root). The CLI allows 5 MB
  (`cmd/multica/cmd_agent.go`) and an upload 100 MiB.
- **Multica Cloud:** on 2026-12-24 a request without a sign-in for `/api/agent-avatars/v1/0.png` returned the image.
- **v0.17.2** (`a1b38eb190cb0c5f07378279d05f3f5960c37cc8`): `avatar.go`, `agent_avatar.go` and the file that draws the
  default pictures are the same files as at v0.17.1. The rest was not compared.

## Checks

- Load a default picture, a signed path, a public storage address and a redirect to another host, signed in each time.
  No request carries a sign-in, cookie, client identity or `X-Request-ID`. The check fails if one does.
- Load a list with every form in decision 2: each shows its result, every agent is listed, and nothing is sent for the
  last row.
- **Offline after a restart, a picture the phone has shows, in the list and the detail. One never fetched is a
  placeholder, with no spinner and no error. An emoji shows.**
- List `emoji:` with a joined emoji, one with a skin tone, a flag, a letter, and an emoji with a space before it: each
  is drawn. List it with nothing, with only a space, and with two emoji: each shows the placeholder.
- With a picture held, make its load at a new address fail: the held one stays.
- Serve a picture that is too large, then reload the list by ten live events within a minute: it is requested once.
  After five minutes the next list requests it again.
- Let the list load, then drop the connection so that every picture fails, and restore it within the five minutes:
  the pictures load with the list that follows. The same after a return that reloads the list, and after a refresh by
  hand, as a guest too.
- Restore the connection while a picture load is still running, then make that load fail: the picture still arrives,
  with no further list.
- Let a default path fail on one server, then use another server that lists the same path: it is requested there at
  once. The same for two agents that list one failing address.
- With pictures queued, switch workspace: no further request is sent for the first one. Switch back: they load
  with its list, without a wait.
- With all three slots held by a host that does not answer and more pictures queued, make a logo due: it is
  requested next.
- Load a list of 200 agents with pictures: the rows show before any picture, and at most three images load at once.
- Archive an agent, and separately change its picture to an emoji: after the next list, no image of it is on the phone.
  Load a list with one unreadable entry: no image of a missing agent is removed.
- Make the save of the agents copy fail for a list that lacks an agent: offline after a restart, the earlier copy opens
  and that agent still has its picture.
- Remove a workspace's logo: its agents' pictures stay.
- Sign out, lose the workspace, forget the server, and sign out while pictures load: after each, no picture is left in
  the app's files or caches.
- As a guest, load the list: the pictures a member sees for those agents show.
- Open a list saved by the build before this one, offline: every agent is listed with a placeholder.
- Search the console, traces, errors and copied diagnostics of these runs for each address: none is found. The stored
  agents copy holds no address.

## Open Points

For evidence to settle. None changes a rule, since a picture that does not load shows the placeholder:

- **Whether a self-hosted server behind a reverse proxy serves `/api/agent-avatars/` without a sign-in of the proxy's
  own.** Where it does not, every default picture is a placeholder. A request without a sign-in to such a server
  settles it for that setup.
- **Which form and host Multica Cloud uses for uploaded pictures.** This decides which host sees a Cloud user's phone.
  A signed-in list read of an agent with an uploaded picture, and its redirect, settle it.
- **Whether the art behind a default path can change.** If it did, phones would keep the old art (decision 9). Source
  comments ask maintainers to keep it stable, which is no guarantee. Comparing the drawing code each time the upper
  bound moves settles it for that release.

## References

- [prd-007](prd-007-first-release-agents.md) - Source: reading a workspace's agents, offline too
- [adr-019](adr-019-workspace-logos.md) - Supersedes in part: decisions 4 and 5, on when a failed load is due, and the open statement on agent avatars, for agent pictures; applies the rest
- [adr-018](adr-018-agent-detail-copy.md) - Supersedes in part: decision 2, on keeping the picture; extends its removal rules
- [adr-004](adr-004-multica-client.md) - Supersedes in part: decision 31 and its open point, on avatars from another host, and decisions 1, 3, 7, 11 and 14, for agent pictures
- [adr-006](adr-006-multica-compatibility.md) - Source: the supported range, and the declaration a newer route needs
- [adr-014](adr-014-phone-storage.md) - Extends: the third store and the removal rules
