---
name: "prd-007-first-release-agents"
description: "Check on agents from a phone in seconds, even when the connection drops."
type: "prd"
status: "draft"
---

# First release — check on agents

## Problem

A workspace member has a few seconds away from their desk to find out which agents need attention.
Opening the app should answer that question even on a train with no signal.

## Scope

### Connect and sign in

Until the first connection, every entry point opens setup. About remains reachable here, even after a failed check.
Send nothing until the person chooses. Ask what to connect to, with one button for each answer. Put Multica Cloud
first. It opens sign-in directly, unchecked, and the first request is the one sign-in makes. For self-hosting, use one
screen for the API address, progress and corrections. Check after a 700 ms pause, show the reported version, and
remember the final address only on **Continue**. Sign-in names that address before any credentials are entered. Keep
the action above the keyboard. Back from first sign-in returns to the server choice on Cloud, or to the checked
address. Editing cancels the previous check. Restoring text sends nothing.

For a self-hosted server check reachability, connection security and Multica identity in order. Allow cancel and
retry. Say in one line that the server was reached, with its version. Name the failed step and give a useful fix.
Never send credentials during setup or silently downgrade a secure connection. Warn before sign-in over an allowed
unencrypted private connection.

Offer an emailed code or a pasted personal access token. Support paste, autofill, resend, changing
the email and entering a code already sent. Explain wrong or expired codes, delivery problems and
refused tokens. Respect a stated retry time. Keep a session after a code and validate a token before
saving it. Never create a token for the person.

### Choose a workspace and read its agents

Open the only workspace automatically. For several, open the first one the app can read, in the
server's order, until the person switches to another. Distinguish duplicate names by slug. For none,
explain how to get access and offer a check again and sign-out.
Remember the choice on this phone.

The app opens on Home, at once and offline too: it names the workspace and offers three tiles, Team, Auto and Settings. Team
stands for a group of views and takes a full row. Its line says the first two that apply of how many agents need
attention, how many computers are offline, how many agents are at work, how many agents there are and how many
computers are online, and only its date while a list behind it is a saved copy. Auto says how the autopilots stand and
opens them. The last tile opens Settings and says
how the connection stands.

Team opens Team home: first the agents that need attention, those at work and the computers that are offline, at most
three, two and one, each opening its own page, and a group with more opens its list there. The heading of a group says
the state, and its rows do not repeat it. When there is nothing to act on it says so. Under that, one tile per view,
each with a line of state that helps decide whether to open it: Agents, Squads, Skills and Runtimes. From a saved copy
the tiles keep their counts, and one line at the top says when the lists were saved. Agents and Squads each take a
full row, and Skills and Runtimes share one, or stand one under the other where the text is too large for two. No name
or state is cut. Team home asks the server for nothing of its own. Its rows change in place and move only once the new
lists are in. Each view is one tap further, and Back returns to Team home, then to Home. Name the workspace above them
all and put the switcher one tap away, with the current choice marked. One tap on another workspace opens it. Page
long lists without duplicates. Keep loaded rows if the next page fails and offer retry there. List every agent once,
in three groups with their counts: those that need attention, those at work and the idle ones. An agent needs
attention when it failed or is blocked, has no runtime, or has tasks waiting while its runtime is not online. An empty
group is left out. The heading of a group says its state, and under its name each row shows the mark of its tool, the
model and the effort. A third line says what an agent at work is on and for how long, or why one needs attention. An
agent's page and a squad's members show working, idle, blocked, failed (the agent error state) or offline in words, or
that the agent waits for its computer, which is never called idle. Label unfamiliar states as unknown. A row opens the
agent's own page, to read only: its state, model and effort, its description, what it is doing now, how its last seven
days went, its recent work, whose it is, its runtime, who may use it, how many tasks it may run at once, its skills
and its instructions. When it needs attention, the page says why and what ends it, above what it is doing. An agent
that never ran says so in one sentence in place of what it is doing, its week and its recent work. The week tells how
many runs ended, the share that succeeded, their average time and the days on which some failed. Recent work lists the
latest runs that ended, three at first and ten more each time, and a failed one says why in the app's own words, never
the server's. What it is doing, its week and its recent work each load, fail and are tried again apart from the rest
of the page. A person the server refuses one of them does not see that part. Leave out what is not set or what the
server did not send.

### See which computers are up

When an agent does not start, the first question is whether its computer is up. Runtimes answers it: the computers
that run the workspace's agents, one entry each, with whether it is online, when it was last seen, its tools, whether
it is the person's own, and the agents on it. A computer is online when any of its tools is. An entry opens the
computer's own page: its state and what that means for its agents, each tool with its version and its own state, its
Multica version, and each agent with its tool and, while the computer is online, its state. A computer that leaves
the workspace while its page is open is said to have left. Runtimes shows what the person may see, and an account
that may see none gets the empty state, not an error.

The line on Team home's Runtimes tile answers it without opening anything: how many computers are offline and how many
there are, or how many are online when none is offline. It says "No runtimes" when there are none, and that it is
loading or not loaded yet while the phone has no copy, never a number it does not know. It reads the same list as the
screen.

It is read-only and live, and it opens offline from its own dated copy, by the rules below. A computer that loses power or
its connection shows offline a few minutes later, when the server notices.

### Read what the skills are for

Skills lists what the workspace's agents know how to do, one card per skill in the server's order: its whole name, two
lines of what it is for, and the first two agents that use it, with how many more there are, or that no agent uses it.
An agent that has a skill turned off does not count as using it.

A card opens the skill's own page: how many agents use it, when it was last edited, where it was imported from if it
was, its description, and each agent that uses it, which opens that agent's page. It names the agents that have it
turned off. A long description and a long list of agents show their start, and the rest in place when asked. A skill
that leaves the list while its page is open is said to be no longer available.

Under that come the paths of its files, if it has any, and last its content, whole, with its Markdown drawn. What the list
says shows at once, and the content, the files and the version follow when the server answers. A file opens on a page of
its own, from its path or from a link in the content: Markdown is drawn, and any other file shows as written. Nothing in
these texts runs, loads an image or leaves the app. A skill that was opened before opens whole offline, as far as the
phone has room for it, and one that was not says that its content is not saved on the phone.

The line on Team home's Skills tile says how many skills there are, "No skills", or that it is loading or not loaded
yet. Who uses a skill comes from the agents the phone already has. Where that copy is too old to tell, the app says
that it does not know yet, never that no agent uses the skill.

An agent's own page says what each of its skills is for, and opens it. Those turned off for the agent come last and say
so. A skill the person may not open, or that the workspace no longer has, gives the reason and opens nothing. More than
six show the first five, and the rest in place when asked.

It is read-only and live, and it opens offline from its own dated copy, by the rules below.

### Check the autopilots

An autopilot starts an agent on a schedule, on a call from outside or on request. Away from their desk a person wants to
know whether any of that work needs them. The line under the title of Autopilots counts them by kind, what needs a person
first: how many failed, were stopped by the server, are late, are running, have a next run, run on request or are paused.
From a list that may be out of date it says neither what is late nor what runs. It asks the server for nothing of its own.

Autopilots has four groups: those that need the person, those with a next run, those that run on request and
those a person paused. An empty group is left out, and the list can be narrowed to the active or the paused. A row says
how it stands, then who runs it. One with a next run gives that run alone, unless its last run needs telling: it
failed, was skipped, is still going or came since the last visit. Any other says how the last run ended and what is
next. One that the server stopped says so and why, and is never called paused. One whose time is more than five minutes
past reads as late, only from a list loaded after that time. From an older one the row says when the next run was due.
A state or a name the app does not know is said to be unknown. What ran since the list was last shown is marked and
counted.

The list loads again when it opens, on a live message about an autopilot and when the person pulls it down. The pull is
kept because the server sends no message when it drops a run it reached too late. A guest is told that autopilots are
not available to them. Nothing here changes an autopilot.

A row opens the page of one autopilot, which answers first why it last failed or what it made, and when it runs next.
Each answer has at most one way on: a failure opens the agent, a skipped run opens Runtimes and an issue opens in the
phone's browser. An issue opens only when the server names an `http` or `https` address for its web app, which Multica
Cloud does not. Without one its key and title are words alone. Below are the prompt, the runs before the last one, the
triggers and the properties. All the runs have a screen of their own, twenty at a time.

The page says a schedule in words and in the phone's time zone, and adds what it is set as in another. A schedule it has no
words for shows as written. It never shows the address or token of a webhook. The top comes from the list and shows at once.
The prompt with the triggers, and the runs, load apart, so one that fails keeps the rest and has its own way to try again.

Offline, the list and the triggers of each autopilot opened before show from the phone with their date. The prompt and the
runs say that they are not saved on this phone. From the saved list no autopilot reads as late. The time the list was last
shown is kept too, so what ran since is still marked after a restart.

### See which squad needs you

A person who hands work to squads asks first whether one of them is stuck. The line on Team home's Squads tile answers
it: how many squads there are, and how many have a member that needs attention or, when none does, one at work. It
counts squads and not members. It says "No squads" when there are none.

Squads lists them in the server's order, one row each: its picture, its whole name, the start of its description, who
leads it and how many are in it, and what its members are doing when one needs attention or works. A row opens the squad's
own page: the same, then its members with the leader first, the five of its issues that changed last, how work moves in
it, and its instructions. Each agent stands there with its role in the squad and in the words of the Agents list, and
opens its own page. Back returns to the same place on the squad's. A person is named with a role and no state. An agent
the person may not see is said not to be shown. How work moves is a statement of the mode in force, with the limits of a
direct handoff.

An issue shows its key, its status in the server's words, how long ago it changed and its title, and opens nothing.
They are read when the page opens and update while it stays open. Offline, those this phone read before say the time
or the date they changed, and a squad whose issues it never read says that they are not saved. A failed read says so
there alone, with its own try again, and a server too old to give a squad's issues has the part left out.

Both are read-only and open offline from their own dated copy, every squad once the list has loaded. A squad whose members
could not be read says so, shows how many it has and claims nothing about what they do. One that leaves the workspace while
its page is open is said to have left. A member's state updates live with the agents. Who is in a squad updates when it
changes and each time its page opens.

### Refresh and recover

Show the last successful workspace list and each workspace's agents, their tasks, squads, runtimes, skills and
autopilots immediately, and refresh them in the background on start, after an extended absence and each time a dropped
connection returns. Every list catches up by itself, in place, and offers no refresh control. Only Autopilots, the page of
one and its runs, Squads and a squad's page can be pulled down.

The open Agents screen, Team home and the Team line on Home update live: a run that starts or ends, an agent added or
archived and a machine that goes offline or returns show within seconds of the server knowing, in place, with no date.
Runtimes and Skills update live the same way. When a list stops being current, because live updates dropped or are not
available or a reload failed, show when it loaded. The connection bar is the place to try again. A drop that recovers within a
few seconds shows nothing.

The workspace list also loads each time the switcher opens, and shows its load time only while it is not
current, as Agents does. On failure mark it stale, explain what happened and offer the next useful action. A successful refresh replaces a copy and clears its warning.
Keep both lists readable while loading.
Without a copy, distinguish loading, nothing loaded yet, a failed load and a genuinely empty result.

From a saved copy nothing claims to be live: one line on a page says when what it shows was saved, and a task reads as
running then. Recent work is not saved, and says so offline.

Switch offline from the saved list. Never flash the previous workspace's agents, tasks, squads, runtimes or skills. Recheck membership
after an access error. Only a complete successful list can establish loss of access. Remove copies
for missing workspaces, name a lost selection once and apply the same zero, one or many choices again.

Keep unreadable rows from hiding valid ones. Bound waits and block duplicate submissions.
If an action may have succeeded, explain how to check before trying again.

A network failure or the phone's clock cannot end a session. On credential refusal offer sign-in
once, keeping the dated copy readable. Restore the same account's place and input. Clear the old
account's data before displaying another account. Explain deleted or disabled accounts directly.
Never expose secrets or raw replies in errors or diagnostics. Show a status code and a request ID only in
the diagnostics detail and its copied text, so the person who runs the server can find the request in its log.

### Settings and updates

After first connection keep Settings available. Show the server, reported version or its absence and last failure in
diagnostics. Opening Connection while signed in checks the server once, without a tap. About identifies the installed
release and selectrica's independence from Multica. Use declared capabilities for feature availability. A version
alone never blocks a server.

Signing out is the one way to leave a server, or to connect to another. Confirm it. Clear the account,
what was loaded and the server, then open Welcome as on a new phone. Try to withdraw a pasted token. If
unconfirmed, finish locally and explain how to withdraw it elsewhere.

Every new version is a new build, installed over the old one. Keep the session, workspace, copies and
unfinished address or email across restarts and that upgrade. Never save a sign-in code.

### Speed and size

Open fast enough for a check-in of a few seconds, and stay light to download and update. Hold both to
committed budgets, the launch time and the size of the app's JavaScript, kept in `perf-budgets.json`
at the repository root. A change that breaks one is refused until it is fixed or the budget is raised
with a stated reason.

### What can wait

This release is read-only. The agents, the skills, the runtimes and the autopilots update live, on their screens, on
Team home and on Home. Leave live updates elsewhere, live indicators, editing agents and managing multiple active servers
for later. For runtimes, leave starting, renaming, sharing or removing one, usage limits, cost and queued work. For
skills, leave adding, editing, removing, searching and sorting them. For squads, leave making or changing one, giving it
work, its recent work and what its members are told.

Over-the-air updates and release automation wait for a later release: updating without a reinstall, the
notice that a new build is needed, publishing from a version tag and uploading to the store. Until then
builds are made and published by hand.

Accessibility is out of scope for 0.0.1: screen-reader support, reduced motion, the phone's contrast
setting and support for text sizes beyond the default wait for a later release.

## Acceptance

- **Connect.** On Cloud and a self-hosted server, reach agents from a fresh install. Exercise both
  sign-in methods. Cancel a check and correct a bad address without losing input. The workspace list
  loads end to end on both servers (formerly prd-003 SC-002).
- **Lose signal.** Open offline, switch between cached and uncached workspaces, interrupt a refresh
  and retry online. Verify the workspace, statuses and timestamps throughout, including a late reply.
- **Recover safely.** Expire a session, sign back in as the same and then a different account, and
  sign out offline. Check what remains visible and the revocation warning.
- **Use one hand.** Complete setup, read statuses in light and dark. Follow system appearance.
  Preserve contrast, full labels and 48-point targets. Use shared controls, Inter, open-licence
  icons, neutral surfaces and sparse selectrica red (`#f43c29`) accents. Colour alone never carries meaning.
- **Upgrade.** Install a new build over an existing installation, including an interrupted sign-in.
  Verify the retained state.
- **Stay fast and light.** Make a change that slows the cold launch past its budget, or grows the
  JavaScript past its budget, and run the launch profile and the bundle size check. Each fails its command.

## References

- [Phone experience](../../AGENTS.md#the-goal-the-experience-on-a-phone) — Speed, recovery and one-handed use
