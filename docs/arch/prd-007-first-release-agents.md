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

Until the first connection, every entry point opens setup. About remains reachable here, even after a failed check. Send nothing until the person chooses.
Put Multica Cloud first. Check it in place and open sign-in on success. For self-hosting, use one
screen for the API address, progress and corrections. Check after a 700 ms pause, show the final
address and reported version, and remember it only on **Continue**. Keep the action above the keyboard.
Back from first sign-in restores the server choice or checked address.
Editing cancels the previous check. Restoring text sends nothing.

Show reachability, connection security and Multica identity in order. Allow cancel and retry.
Name the failed step and give a useful fix. Never send credentials during setup or silently downgrade
a secure connection. Warn before sign-in over an allowed unencrypted private connection.

Offer an emailed code or a pasted personal access token. Support paste, autofill, resend, changing
the email and entering a code already sent. Explain wrong or expired codes, delivery problems and
refused tokens. Respect a stated retry time. Keep a session after a code and validate a token before
saving it. Never create a token for the person.

### Choose a workspace and read its agents

Open the only workspace automatically. For several, let the person choose, distinguishing duplicate
names by slug. For none, explain how to get access and offer refresh, sign-out and server change.
Remember the choice on this phone. Name the workspace above its agents and put the switcher one tap
away, with the current choice marked. Page long lists without duplicates. Keep loaded rows if the next page fails and offer retry there.
List every agent once. Show working, idle, blocked, failed
(the agent error state) or offline in words. Label unfamiliar states as unknown.

### Refresh and recover

Show the last successful workspace list and each workspace's agents immediately with their load times.
Refresh in the background on start and after an extended absence. Offer pull-to-refresh and a visible
alternative. Keep the list readable while loading. On failure mark it stale, explain what happened
and offer the next useful action. A successful refresh replaces the copy and clears the warning.
Without a copy, distinguish loading, nothing loaded yet, a failed load and a genuinely empty result.

Switch offline from the saved list. Never flash the previous workspace's agents. Recheck membership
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

After first connection keep Settings available, even after forgetting a server. Show the server,
reported version or its absence and last failure in diagnostics. About identifies the installed release,
running update or original build, and selectrica's independence from Multica. Use declared capabilities
for feature availability. A version alone never blocks a server.

Confirm sign-out. Clear local account data, keeping the server. Forgetting also clears the server.
A replacement takes effect only after successful sign-in. Cancel or failure leaves the old workspace
usable. Try to revoke a pasted token on all three exits. If unconfirmed, finish locally and explain
how to revoke it elsewhere.

Ship compatible updates without reinstalling. When a new build is necessary, link to the release page.
Keep the session, workspace, copies and unfinished address or email across restarts and both upgrade
paths. Never save a sign-in code.

### Speed and size

Open fast enough for a check-in of a few seconds, and stay light to download and update. Hold both to
committed budgets, the launch time and the size of the app's JavaScript, kept in `perf-budgets.json`
at the repository root. A change that breaks one is refused until it is fixed or the budget is raised
with a stated reason.

### What can wait

This release is read-only. Manual and foreground refresh cover the check-in, so leave live connections,
live indicators, editing agents and managing multiple active servers for later.

Accessibility is out of scope for 0.0.1: screen-reader support, reduced motion, the phone's contrast
setting and support for text sizes beyond the default wait for a later release.

## Acceptance

- **Connect.** On Cloud and a self-hosted server, reach agents from a fresh install. Exercise both
  sign-in methods. Cancel a check and correct a bad address without losing input. The workspace list
  loads end to end on both servers (formerly prd-003 SC-002).
- **Lose signal.** Open offline, switch between cached and uncached workspaces, interrupt a refresh
  and retry online. Verify the workspace, statuses and timestamps throughout, including a late reply.
- **Recover safely.** Expire a session, sign back in as the same and then a different account, cancel
  a server change and sign out offline. Check what remains visible and the revocation warning.
- **Use one hand.** Complete setup, read statuses and refresh in light and dark. Follow system appearance.
  Preserve contrast, full labels and 48-point targets. Use shared controls, Inter, open-licence
  icons, neutral surfaces and sparse selectrica red (`#f43c29`) accents. Colour alone never carries meaning.
- **Upgrade.** Test both upgrade paths over an existing installation, including an interrupted sign-in.
  Verify the retained state and the notice for an incompatible build.
- **Stay fast and light.** Make a change that slows the cold launch past its budget, or grows the
  JavaScript past its budget, and run the launch profile and the bundle size check. Each fails its command.
- **Release.** Rehearse a revision without publishing. Publish updates only from stable semantic-version
  tags on main. Upload the first build automatically to internal testing only. Stop dependent steps on
  check, version or upload failure. Report the revision, tag, delivery outcomes and recovery step.
  Resume a partial publication without duplicating any delivery.

## Open Questions

Should every subsequent release upload a store build, or only releases requiring a new install?

## References

- [Phone experience](../../AGENTS.md#the-goal-the-experience-on-a-phone) — Speed, recovery and one-handed use
- [Welcome storyboard](adr-013-welcome-screen/storyboard-light.svg) and [dark version](adr-013-welcome-screen/storyboard-dark.svg) — Flow examples. The earlier red button predates the neutral control direction.
