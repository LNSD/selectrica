---
name: "adr-013-welcome-screen"
description: "The adopted design of the welcome screen and its address screen: a short landing that settles into two choices with Multica Cloud put forward, Multica Cloud checked in place with sign-in opening by itself, a self-hosted address checked after a pause and continued explicitly from a bar docked above the keyboard, every failure told as the failed step, its kind, and its causes with a next step each, and the frames, storyboard and sequence that record it."
type: "adr"
status: "proposed"
---

# The Welcome Screen

## Context

[prd-005](prd-005-welcome-screen.md) states what the first screen of an app with no server configured must let a
person do and be told: choose Multica Cloud in one tap or enter the address of a self-hosted server, see that
server checked in named steps before any credential is asked for, and be told, for every failure, which step
failed, why, and what to do. It leaves the layout, the order of the steps on screen, the wording and the timings to
the design. This record turns one design into the decision, so that the build cites a decision and not a drawing.

The design was drawn for selectrica against prd-005 as merged, and reviewed by the product owner. The owner asked,
during that review, for a landing in front of the choices with the logo moving into place and the choices fading
in; for that landing on a plain page in the theme's own colour, with no gradient; for the red logo square with the
white mark in both themes; for "Multica" as the title shown beside the logo; and, in light mode, for a red main
button on a white page. The owner accepted the resulting set on 2026-12-20. That acceptance is of the drawings;
the decisions below are proposed, and are accepted only when the owner accepts this record.

The forces that shape the decisions:

- **The goal for the experience on a phone** ([AGENTS.md](../../AGENTS.md#the-goal-the-experience-on-a-phone)): a
  tap answers at once, an error says what failed and what to do next, the common action is one tap away, and the
  surface stays small. This screen is the first thing a new user sees, and nothing else in the app is reachable
  until it succeeds.
- **The small phone.** prd-005 leaves the smallest supported screen to the design (Key Entities), and FR-005 and
  NFR-008 cannot be checked until it is named. A small phone held in portrait with the keyboard open leaves little
  room for the field, its status and Continue.
- **Three ways to continue on the address screen** (FR-062, FR-065): a tap, the keyboard's Return and a screen
  reader action, all gated on a check that passed for exactly the address in the field.
- **Nothing sent before a choice, and no credential before the check** (FR-003, FR-022).
- **The failure vocabulary of [prd-003](prd-003-server-connection.md)** (FR-012, FR-056), which this screen reuses
  and, for the outcomes prd-005 names as exceptions, extends.

Out of scope, and decided elsewhere: what the person may type and how an address is normalised, what the check
asks a server and how it judges the replies, the rules for HTTPS and plain HTTP, and how a tailnet address is
recognised. Each of those is a decision record of its own, none of them written yet. This record shows their
outcomes as prd-005 states them and decides none of them.

## The Design Record

The adopted design is kept beside this record, in [adr-013-welcome-screen/](adr-013-welcome-screen/). Each frame is
an editable, self-contained SVG, named by its frame ID and theme as `<frame>-light.svg` and `<frame>-dark.svg`; the
frames drawn at 200% text add `-text200`. The numbered storyboard is `storyboard-light.svg` and
`storyboard-dark.svg`. The interaction sequence is `sequence.svg`, drawn from its editable source `sequence.mmd`.
The frame IDs are the same in the frames, the storyboard, the sequence and this record:

- **L01 to L03:** the landing on first launch.
- **W01 to W07:** the welcome screen, with the check of Multica Cloud in place.
- **A01 to A21:** the address screen for a self-hosted server.
- **S01:** where sign-in opens; sign-in itself is a feature of its own.
- **W01-B and A04-B:** the alternatives the design drew and this record rejects.

Where a decision departs from a drawing, the decision governs and the frame's caption says so: the address
field at 200% text (decision 12), and the Settings button that W02 to W06 carry once the app has connected
(decision 13). The frames' text equivalents mark the status line as a live region; decision 17 supersedes that
annotation, and neither the status line nor the step list is one. The alt text below calls it the status line.
Outcomes no frame draws take a drawn frame's layout, as the transitions state.

The storyboard and the sequence were drawn before revisions of this record, and four of their points are
superseded. The decisions and transitions govern, and the captions under both drawings name the points:

- **(a) A Cloud time-out.** The sequence shows "timeout 10 s" leading to W04, W05 or W06 as a failure to reach,
  and the storyboard's path S2 stands for every Cloud failure to reach. A time-out is "The server took too long"
  at the step that was running (T42; decision 14).
- **(b) Readiness at 10 s.** The sequence fails the check on any time-out, on either path; the storyboard draws no
  time-out. A check whose only unanswered question at 10 s is readiness passes, saying nothing about readiness
  (T50; decision 14).
- **(c) When W07 shows.** Both, and W07's frame title, show W07 only after a server is forgotten. W07 shows
  whenever the app has connected at least once (T02, T11, T40; decision 13).
- **(d) Back from sign-in.** Both show the way back from sign-in returning to A06 only. It returns to A06, A07 or
  A18 for a self-hosted server, and to W07 for Multica Cloud (T20; decisions 1 and 13). The frames assume
the small phone of decision 17. The wording on them is the adopted wording of decision 15, and
"Multica" stands where the product name goes. The frames were drawn and measured, not tried on a phone; what was and
was not checked is under [Consequences](#consequences).

## Decision

Each decision names the prd-005 requirements it answers, its reason, and the alternatives it rejects. An
alternative that a requirement already rules out is marked *Ruled out by* that requirement; it records no choice
and is kept only so that a reader does not propose it again. A requirement cited only to argue a reason or to rule
out an alternative is not one the decision answers, and is not in its heading. Each ID is stable: a later revision retires an ID
rather than reusing it.

### The flow

1. **The flow from first launch to sign-in is the storyboard's** (DEC-WELCOME-01; FR-001, FR-002, FR-006 to
   FR-009, FR-022, FR-038, FR-039, FR-047, FR-062, FR-066, FR-068).
   - On every start with no server configured, the landing (L01 to L03) settles into the two choices: W01 while
     the app has never connected, W07 once it has (decision 13). With a server configured, neither appears
     (FR-002).
   - **Multica Cloud:** one tap on W01 starts its check on the same screen (W02). When every step passes, W03 says
     so, the server is remembered and the first connection counts, and sign-in opens by itself after the pause of
     decision 14 (S01). The person types and taps nothing more.
   - **No credential before a check passes.** Each check asks the server only what needs no credential, and
     sign-in opens only after a pass (FR-022).
   - **A self-hosted server:** one tap on W01 opens the address screen (A01), the only screen between the welcome
     screen and sign-in. The address is checked after a pause in typing (A02 to A05). A passed check makes Continue
     available (A06, A07, A18) and opens nothing; Continue, by tap, Return or a screen reader action, remembers the
     server and opens sign-in without checking again (S01).
   - **Back from sign-in,** before signing in, forgets the server. For a self-hosted server it returns to A06, A07 or A18,
     whichever its check passed with, with the address, the passed outcome and Continue available; for Multica Cloud it returns to W07, since the first
     connection has counted and App settings stay reachable (FR-047, FR-066, FR-068).
   - *Rejected:* a separate checking screen between the tap on Multica Cloud and sign-in. It moves the person away
     from the self-hosted choice exactly when a failure makes that choice useful (FR-046). For a self-hosted server
     it is *ruled out by FR-009*.
   - *Ruled out by FR-039:* a confirmation tap after Multica Cloud passes.

2. **A landing precedes the welcome screen on a start with no server configured** (DEC-WELCOME-02; FR-001, FR-003,
   FR-005, FR-045, FR-057, NFR-006).
   - **L01** is a plain page in the theme's page colour, `#FFFFFF` in light and `#0A0A0B` in dark, with the logo
     centred and the title under it. It is the same picture as the phone's own launch screen, so the hand-over shows
     no jump, and it holds until the app is ready.
   - **L02 and L03** take about 400 ms together: the logo shrinks and moves into the app bar while the title
     crossfades into the app-bar title, then the heading, the introduction and both choices fade in without moving.
     The background colour does not change from L01 to W01.
   - Taps are taken once W01 is fully shown. With the phone's setting to remove animations on, L01 cuts straight to
     W01. Nothing is sent during the landing (FR-003).
   - **When it plays:** only when the app starts from closed with no server configured, and the screen it ends on
     is the welcome screen (W01 or W07). It does not play on a return from the background; when the app reopens on
     the address screen restored over the welcome screen (A20; FR-045, FR-057); or when a server is forgotten while
     the app is open, which goes straight to W07 (T41).
   - *Why:* the owner asked for it. It costs about 400 ms once per such start, before the first tap; success
     criterion SC-001 still counts one tap after the welcome screen appears.
   - *Rejected:* a landing with a gradient behind the logo, in each form the design drew (washes, ribs, clouds and
     a wave). The owner chose a plain page; a plain page also matches the phone's own launch screen, which can show
     only one flat colour and an icon.
   - *Rejected:* no landing, W01 straight after the phone's launch screen. It was the first design, and the owner
     asked for the landing. It is also the fallback if open question 1 is decided against the logo.
   - *Open:* the logo and the title in the app (see [Open Questions](#open-questions), item 1).

### The two ways in

3. **Multica Cloud is put forward as the filled button; the self-hosted server is a full-width outlined button
   under it** (DEC-WELCOME-03; FR-004 to FR-007, NFR-004). W01 holds the app bar with the logo and the title, one
   heading, one line of introduction, **Use Multica Cloud** (filled), **Use a self-hosted server** (outlined), and
   the note "Nothing is sent until you choose." Both buttons are full width, each one tap, with a 48 dp target.
   - *Why:* the tap on Multica Cloud starts a check at once, so the button that acts looks like the action; and a
     person who uses Multica Cloud reads one label and taps.
   - *Rejected:* two tiles of equal weight with a line of description each (W01-B). It reads more for every person.
     W01-B was not drawn at 200% text; that its descriptions would push the second choice further down at large
     text is predicted from its layout, not seen. It would suit better if most people self-hosted, which nothing
     yet shows.

4. **Multica Cloud is checked in place, on the welcome screen** (DEC-WELCOME-04; FR-007, FR-008, FR-024, FR-039,
   FR-040, FR-046). The Cloud button turns into a panel that holds the three named steps, **Cancel check** and
   **Check again** (W02); the self-hosted choice stays under it. On a pass, the panel says "Multica Cloud reached"
   and "Opening sign-in…", every step done, with nothing to dismiss (W03), and the self-hosted choice is dimmed while
   sign-in opens. On a failure the panel follows the welcome-screen order of decision 7 (W04 to W06), and both
   choices stay offered.
   - *Rejected:* the Cloud check in a dialog over the welcome screen. A dialog hides the self-hosted choice that
     FR-046 keeps offered, and needs dismissing on a failure.

### The address screen and its states

5. **The address screen holds one field, one status line, and Continue in a bar docked above the keyboard; its
   state is one of those listed below** (DEC-WELCOME-05; FR-009 to FR-021, FR-047 to FR-053, FR-057, FR-058,
   FR-060 to FR-065).
   - The app bar has the title "Self-hosted server" and the way back to the choices (FR-048). Under it: the advice
     on which address to enter (FR-015), the field with its label, the clear button (FR-014), the status line, the
     actions of the current state, the outcome, and the docked **Continue to sign-in**.
   - **The status line** always says, in one line, why Continue is or is not available (FR-064). What a screen
     reader hears is decision 17's.
   - **The states, and what moves the screen between them:**

     | State | Frames | Status line says | Check again | Continue | Entered by |
     |---|---|---|---|---|---|
     | Empty | A01, A03 | No address yet. | Not offered | Unavailable | Opening the screen with no kept text; clearing the field, by the clear button or by deleting its last character |
     | Edited, waiting for the pause | A02 | Not checked yet. | Not offered | Unavailable | Any edit that leaves text in the field, a paste and a one-tap fix included |
     | Refused before sending | A08, A09, A21 | What is wrong with the entry | Not offered | Unavailable | The pause ends on an entry FR-016, FR-019 or FR-053 refuses; or kept or restored text that they refuse, at once |
     | Checking | A04, A05 | Checking… step *n* of 3 | Offered, beside Cancel check | Unavailable | The pause ends on an entry not refused; Check again |
     | Passed | A06, A07, A18 | Server reached. You can sign in. | Not offered | Available | Every step passes for the address in the field; the way back from sign-in (FR-047) |
     | Failed | A10 to A17 | The outcome and the failed step, *step n of 3* | Offered | Unavailable | A step fails, or the time limit ends the check |
     | Cancelled | A19 | Check cancelled. Continue is available once a check passes. | Offered | Unavailable | Cancel check |
     | Kept or restored, not checked | A20 | Not checked yet. | Offered | Unavailable | Choosing a self-hosted server again after the way back to the choices (FR-048); the app reopening after the system ended it (FR-057) |

   - **Every edit** that leaves text in the field moves the screen to "Edited" at once; one that empties it moves
     it to "Empty" at once, and starts no preview. Either way it drops any check of the earlier text and its
     outcome (FR-063). A reply to a dropped check is disregarded whenever it arrives.
   - **Kept or restored text** is judged when the screen shows it, without sending anything: empty text shows
     "Empty", text FR-016, FR-019 or FR-053 refuses shows "Refused" with its message, and any other text shows
     "Kept or restored", where Check again starts its check with one tap (FR-061). No preview starts for it
     (FR-060). A passed result is never restored after the system ended the app: the text comes back unchecked.
   - The address checked is shown where it differs from the entry, as in "Checked https://multica.example.com"
     (FR-021); a removed path is named (A18, FR-052); a plain HTTP address on a private network carries the notice of
     decision 15 beside the field, on the "secure" step and in the passed outcome (A07, FR-020).
   - *Rejected:* the status in a banner at the top of the screen. It sits away from the field the person is
     correcting, and at 200% text it scrolls away with the app bar while the keyboard is up.
   - *Ruled out by FR-060:* a Check button the person must press, with no check after a pause.

6. **Progress is shown as the three named steps, each with its state in words and an icon** (DEC-WELCOME-06;
   FR-023 to FR-025, FR-027, NFR-002, NFR-003).
   - The steps read **Reach the server**, **Secure the connection** and **Confirm it's Multica**, in that order. A
     step is Waiting, Checking…, Done, Failed, Not run, or, for plain HTTP to a private address, Not encrypted.
     Each state has its word and its icon, never colour alone (NFR-003, through prd-003 NFR-004).
   - On the welcome screen the steps fill the Cloud panel. On the address screen, with the keyboard up, the status
     line carries "Checking… step *n* of 3", with **Cancel check** and **Check again** beside it, and the full step
     list with the address checked sits under them (A04); with the keyboard down every step is in view (A05).
   - *Rejected:* the full step list above the keyboard while checking. It pushed Cancel check and Check again
     under the Continue bar on the small phone, which hid both while the check ran.
   - *Ruled out by FR-024:* one spinner or progress bar with no named steps.

### Failures, correction and retry

7. **A failure is told as the failed step, its kind, a way to try again and the likely causes, in an order fixed
   for each screen** (DEC-WELCOME-07; FR-029 to FR-037, FR-046, FR-052, FR-054 to FR-056, FR-059).
   - **On the address screen** (A10 to A17), the order is: the status line naming the outcome and the step, as
     "Couldn't reach this address (step 1 of 3)."; **Check again**; the prd-003 kind in a sentence, such as "The
     server can't be reached."; **Likely causes**, numbered in the order prd-005 gives them, each with its next
     step; then the step list. The address stays in the field, ready to edit (FR-030).
     - *Why the causes come before the steps here:* the field, its status and the docked bar leave little room,
       and in the first drawing the causes, and the one-tap fixes among them, sat below the fold. The step list
       only repeats what the status line says.
     - *Rejected:* the step list first and the causes after it, as first drawn for the address screen.
   - **On the welcome screen** (W04 to W06), the order is: the panel's heading naming the outcome; the step list
     with the failed step marked; the kind; **Try Multica Cloud again**; then **Likely causes**.
     - *Why the steps come first here:* the panel is where the steps already stood while the check ran (W02), so a
       failure changes one step's state in place rather than rearranging the panel. With no field and no keyboard,
       three steps take little room, and the retry still sits above the fold on the small phone.
     - *Rejected:* the causes before the retry, as first drawn for the welcome screen. It put Try Multica Cloud
       again off screen after a failure.
   - **On both:** a failure shows none of what answered, and no status code (FR-036; prd-003 FR-013). A server
     that says it is not ready fails under "Confirm it's Multica" as "The server had a problem", never as "not a
     Multica server" (W06, A15, FR-056). A redirect from HTTPS to plain HTTP fails at the "secure" step with nothing
     sent to the plain address (A17, FR-055).
   - **Outcomes with no frame of their own** take the layout of the drawn frame the transitions name, with their
     own kind, causes and next steps from prd-005 (T42 to T50).
   - *Rejected:* a failure in a dialog or a separate screen. It takes the address out of reach while the person
     reads what to change in it.

8. **Correction is an edit, and every retry is the person's** (DEC-WELCOME-08; FR-019, FR-026, FR-027, FR-030,
   FR-044, FR-054, FR-060, FR-061, FR-063).
   - **The only automatic step is the preview:** a check starts by itself once, after the pause that follows an
     edit. Nothing else starts a check without the person: not a return from another app, not a change of network,
     and not the end of a failure.
   - **Retries the person starts:** Check again on the address screen, Try Multica Cloud again on the welcome
     screen, or an edit followed by the pause. Check again during a running check ends it and starts a new one
     (FR-027).
   - **One-tap fixes where the next step is a known edit:** **Use https:// instead** on a public plain HTTP address
     (A09), and **Use http://** with the full address on a private address whose server speaks only plain HTTP
     (A13). Each rewrites the field, which counts as an edit, so the check follows after the pause; neither checks
     at once.
   - *Rejected:* one-tap fixes that check at once. They would bypass the pause and the refusal before sending that
     every other entry goes through.
   - *Rejected:* fixes offered as text only, leaving the person to type the scheme. Typing `http://` or
     `https://` at the start of an address on a phone keyboard is the slowest edit on this screen.
   - *Ruled out by FR-044:* checking again by itself when the person returns from another app.

9. **Continue is docked above the keyboard** (DEC-WELCOME-09; FR-062, FR-065, NFR-008). **Continue to sign-in**
   sits in a bar that stays above the keyboard, and at the bottom of the screen when the keyboard is closed, in
   every state of the address screen; it is dimmed, and the status line says why, while it is unavailable.
   - *Why:* it stays in one place in every state, so the person and a screen reader user always find it in the same
     place, and it is in view whatever the outcome above it.
   - *Rejected:* Continue inline under the field's actions (A04-B). It moves with the text above it, and after a
     failure it sits under the causes and steps, off screen, so a person who corrects the address has to scroll to
     find it once the check passes.

10. **A next step that leaves the app is a button only where the phone can open it** (DEC-WELCOME-10; FR-031,
    FR-032, FR-046, FR-059).
    - **Open Tailscale** (A11) shows on Android when the Tailscale app is installed; **Internet settings** (W04)
      shows on Android 10 and later, where the system's internet panel opens over the app. Elsewhere the cause and
      its next step show as text only.
    - Coming back from either starts nothing (decision 8).
    - *Why:* FR-059 asks that a next step be offered; a button that does it saves the person finding the app or
      the setting. A button that does nothing when tapped is worse than none.
    - *Rejected:* text only on every phone. It drops a working shortcut on Android.
    - *Rejected:* the button on every phone, including where it cannot open its target.
    - *Rests on:* the design's statement that iOS offers no public way to open its network settings and that the
      Tailscale app cannot be opened there. It is not yet confirmed from public documentation; if either can be
      opened on iOS, the button shows there too, under the same rule.

11. **Choosing a self-hosted server during the Cloud check cancels that check** (DEC-WELCOME-11; FR-006, FR-026,
    FR-041, FR-046). While W02 runs, **Use a self-hosted server** stays available. A tap on it cancels the Cloud
    check as Cancel check does: nothing is remembered and no result of it appears later. Then it opens A01.
    - *Why:* the choice is offered on the same screen, and a person who tapped Multica Cloud by mistake should not
      wait for a check they no longer want.
    - *Rejected:* dimming the self-hosted choice until the Cloud check ends. It holds the person for up to the time
      limit, for a server they did not mean to choose.

### The address field

12. **The field is focused when the screen opens from the welcome screen, grows to show the address within the
    room the keyboard leaves, and pastes with the phone's own paste** (DEC-WELCOME-12; FR-011 to FR-015, FR-045,
    FR-057, FR-065, NFR-005, NFR-008).
    - **Focus.** Opened by the tap on W01 or W07, the field takes focus, so the keyboard for web addresses is up at
      once (A01). Restored after the system ended the app (A20), or reached by the way back from sign-in (A06), the
      field does not take focus, so the keyboard does not cover the restored state.
      - *Why:* one tap fewer on the path every self-hosting person takes.
      - *Cost:* with the keyboard up on the small phone the advice on which address to enter scrolls partly out of
        view (A01). A screen reader reads it with the field.
      - *Rejected:* no focus on open. It costs every person a tap to keep the advice in view on first sight.
      - *Open:* whether the advice still sits "beside the field" (FR-015) with the keyboard up is for review on a
        phone (see [Open Questions](#open-questions), item 6). If it does not, the fallback is no focus on open:
        the field takes focus on the person's tap, and the advice stays in view until then.
    - **Lines.** The field holds one entry and never takes a line break: Return acts as Continue does, and while
      Continue is unavailable it does nothing (decision 9, FR-065). The field grows a line at a time to show the
      whole address, up to three lines, as long as its label, the status line and the Continue bar all stay in view
      above the keyboard (NFR-008). Past that it scrolls inside itself and keeps the line with the cursor in view.
      With the keyboard closed it grows, with no limit, to show the whole address, and the screen scrolls if it
      must (NFR-005).
      - *Why:* NFR-005 keeps text whole, and at 200% text a single-line field showed only the end of the address
        the person was correcting. NFR-008 keeps the field, its label, Continue and any message in view with the
        keyboard up. Where both cannot hold, NFR-008 wins while the person types, and the whole address shows once
        the keyboard closes.
      - *Supersedes the drawings on this point:* the seven frames at 200% text draw a single-line field. On the small
        phone at 200% with the keyboard up the rule above gives the same single line, so A01, A04 and A04-B at 200%
        hold. A06 and A10 at 200%, drawn with the keyboard closed, would show a long address on as many lines as it needs;
        W01 and W04 have no field. The growing field was not drawn.
      - *Rejected:* a single-line field that scrolls sideways at every size. It hides the address the person is
        correcting.
      - *Rejected:* a field that grows without limit while the keyboard is up. At 200% text a long address would
        push Continue or the status line under the keyboard, against NFR-008.
    - **Paste.** The phone's own paste, from the field's menu or the keyboard's clipboard suggestion, is the way to
      paste (A03). There is no Paste button of the app's own.
      - *Rejected:* an in-app Paste button. On iOS, reading the clipboard from the app asks the person for
        permission, an interruption on the first screen.
    - The keyboard corrects, completes and capitalises nothing (FR-013). The label "Server address" stays visible
      once the person has typed, and the clear button empties the field in one tap (FR-014).

### Coming back

13. **What the person had stays as they left it, and App settings stay one tap away once the app has connected**
    (DEC-WELCOME-13; FR-002, FR-008, FR-038, FR-041 to FR-045, FR-047, FR-048, FR-057, FR-066 to FR-068,
    NFR-009).
    - **Returning during a check,** on either screen, shows the same check's progress (W02, A05), with no second
      check (FR-043). **Returning after it ended,** while away or before leaving, shows where it stands and starts
      nothing: sign-in if the Cloud check passed; its outcome, with the address ready to edit and a way to check
      again, if a check failed or was cancelled; and for the address screen, a pass with Continue available and
      sign-in not opened (FR-044).
    - **After the system ended the app** while the address screen showed, the screen reopens over the welcome
      screen with the typed text, as decision 5's "Kept or restored" (A20; FR-045, FR-057). If the system ended
      it while the Cloud check ran, the app starts as any start with no server configured: the landing, then the
      welcome screen with no check running, so one tap on Use Multica Cloud checks it again (FR-008 applying
      FR-045; FR-041).
    - **The way back** from the address screen keeps the text for the next time the person chooses a self-hosted
      server (FR-048).
    - **A full close by the person** before a server is remembered starts clean: the typed text is not kept, and
      the next start shows the landing and the welcome screen (T56). Once the Cloud check has passed (T04), the
      server is remembered even if the person closes the app during W03's pause, so the next start goes to sign-in
      (FR-002, FR-038).
    - **Once the app has connected** (FR-066), the welcome screen is W07 whenever it shows: W01 with a
      **Settings** button at the right of the app bar, which leads to App settings and the connection manager
      (FR-067, FR-068). That holds after a server is forgotten, after the way back from sign-in for Multica Cloud
      (FR-047), and after the way back from the address screen. Settings stays in the app bar in every state of the
      welcome screen, W02 to W06 included. The address screen reaches it through its way back, one tap. The address
      field is empty after a server is forgotten (FR-042).
      - *Not drawn:* W02 to W06 were drawn without Settings; once the app has connected they carry W07's button.
    - **Before the first connection,** the app offers only setup (FR-066): no Settings button, and a link that
      opens the app lands on the welcome screen, or on the address screen where decision 5 restores it, and does
      nothing else.
    - **A change of text size or appearance** while either screen shows keeps the typed text, the running check,
      the outcome shown and the focus. It neither restarts nor ends a check, and does not count as an edit, so it
      starts no preview (NFR-009).
    - What App settings and the connection manager offer, and the one-tap way to them from sign-in (FR-067), belong
      to the features that own those screens; S01 only marks where sign-in keeps that way and the way back.
    - *Rejected:* Settings as a text link under the two choices. On the small phone it competes with the choices
      for the room FR-005 requires them to share without scrolling.
    - *Rejected:* Settings in an overflow menu. It hides a way out of a failed connection behind a control the
      person has to discover.
    - *Rejected:* Settings shown only after a server is forgotten. It leaves a person who went back from Multica
      Cloud's sign-in without App settings, which FR-047 keeps reachable.

### Timings

14. **The timings are 700 ms, 600 ms, 10 s and about 400 ms** (DEC-WELCOME-14; FR-028, FR-040, FR-056, FR-060).

    | Timing | Value | Requirement |
    |---|---|---|
    | Pause after the last edit before the preview starts | 700 ms | FR-060, as prd-005 proposes |
    | Pause on W03 before sign-in opens by itself | 600 ms | FR-040 |
    | Time limit for the check, redirects included | 10 s | FR-028, FR-056 |
    | Landing motion, L02 and L03 together | About 400 ms | None; decision 2 |

    - **What the 10 s limit ends.** If reaching the server, securing the connection, or the health and
      configuration questions have not all been answered when 10 s have passed, the check fails as "The server took
      too long", at the step that was running (FR-028). If only the readiness question is still unanswered at 10 s,
      the check passes without it and says nothing about readiness (FR-056).
    - *Why 600 ms:* long enough for the screen reader to start "Multica Cloud reached. Opening sign-in." and for a
      sighted person to see every step done, short enough not to feel like a stop.
      - *Rejected:* opening sign-in at once, with no pause. Neither the announcement nor the steps done would be
        noticed.
      - *Rejected:* a second or more. It reads as the app stalling, on the path SC-001 counts as one tap.
    - *Why 10 s:* a person on the first screen, often at an address that is wrong or on a network that is off,
      should learn of it sooner than after the 30 s that [adr-004](adr-004-multica-client.md) allows a request
      once signed in (PAR-001).
      - *Rejected:* 30 s, as adr-004's PAR-001. It holds a person with a wrong address for half a minute before the
        first thing they can fix.
      - *Rests on:* nothing measured. How long the check takes over a relayed tailnet path or a slow mobile network
        is not known; a shorter limit risks failing a slow but working server.
    - **The check repeats no question, as an interim default.** The 10 s bounds the whole check, and a question
      that fails is not asked again inside it; the person retries with one tap (decision 8). The rule holds until
      the decision on checking a server is written, which owns how the check spends its time and may replace it
      (open question 4). This departs from
      [adr-004](adr-004-multica-client.md), which repeats a repeat-safe request up to twice (PAR-003) with up to
      9 s per attempt (PAR-002): three questions asked one after another cannot each have that within 10 s.
      - *Rejected:* adr-004's repeats inside a longer limit. It brings back the 30 s wait decision 14 rejects.
      - *Rejected, for the interim:* adr-004's repeats with shorter attempts inside the 10 s. It splits the time
        three ways before any is known to be needed, and settling attempt lengths would take the decision on
        checking a server's place rather than hold it.
    - *Rejected:* a longer landing. Every millisecond of it comes before the first tap.
    - None of the four was tried on a phone. The 10 s limit is open against the decision on checking a server
      (see [Open Questions](#open-questions), item 4).

### Wording

15. **Some wording is fixed by this decision, and the rest is the build's** (DEC-WELCOME-15; FR-014, FR-020,
    FR-024, FR-029, FR-032, FR-050, FR-053, FR-064).
    - **Fixed by this decision.** A change needs a revised record, because tests, the screen reader's
      announcements and the help a person is given refer to it:

      | Where | Wording |
      |---|---|
      | The two choices | "Use Multica Cloud" · "Use a self-hosted server" |
      | The steps | "Reach the server" · "Secure the connection" · "Confirm it's Multica" |
      | The states of a step | "Waiting" · "Checking…" · "Done" · "Failed" · "Not run" · "Not encrypted" |
      | Actions | "Cancel check" · "Check again" · "Try Multica Cloud again" · "Continue to sign-in" · "Clear address" |
      | The field's label | "Server address" |
      | Where the step is named | "(step *n* of 3)" after the outcome, as "Couldn't reach this address (step 1 of 3)." |
      | Plain HTTP to a tailnet address | "Not encrypted unless your phone reaches it through Tailscale." (FR-020, FR-050) |
      | The Tailscale cause | Opens with "If this is a Tailscale address," and never states that Tailscale is off (FR-032) |
      | An IPv6 address without brackets | "Write an IPv6 address in square brackets, like http://[fd00::1]:8080." (FR-053) |

    - **Left to the build.** The build may reword these, keeping what each says, its order and its next step, and
      shows the change from the person's side in its pull request: the heading and introduction of W01, the
      advice on which address to enter, the field's hint, the status lines, the panel headings, each sentence of a
      likely cause, the one-tap fix labels, the version and checked-address notes, and the other messages for an
      entry refused before sending. The adopted wording for each is on the frames; the kinds follow prd-003
      FR-012.
    - *Rejected:* fixing every string here. It makes a copy fix a decision record, which the
      [brief-led changes](../../AGENTS.md#brief-led-changes) rule leaves to the implementer.
    - *Rejected:* fixing no string here. The step names and actions are what a person is told to look for and tap,
      and what an announcement and a test match on.

### Look and access

16. **The look is a plain page with one red main action in light mode** (DEC-WELCOME-16; NFR-003, NFR-006).
    - **Light:** a white page; the filled main button is red `#DF1F0B` with white text; every other button, the
      field's focus outline and the text are black or grey.
    - **Dark:** a near-black page, `#0A0A0B`; the filled main button is near-white with dark text.
    - **In both:** errors are red, and "Not encrypted" is amber. Each always carries an icon and words (NFR-003,
      through prd-003 NFR-004).
    - **In both, open:** the logo is the red square with the white mark, in the app bar and on the landing (see
      [Open Questions](#open-questions), item 1).
    - *Why `#DF1F0B`:* it is the shade closest to the logo's red that keeps white text at 4.5:1 (it measures
      4.84:1). The logo's own red gives 3.8:1.
    - *Why red is kept to the main button:* errors are red too. The Cloud failure panel has a neutral edge, and the
      field's focus outline is black, so a focused field does not read as a field in error.
    - *Rejected:* the red on every action, focus and progress. The way out of a failure then reads as part of the
      error, and a red first action reads, on both platforms, as a destructive one.
    - *Open:* the colours and the typeface depend on decisions not yet accepted (see
      [Open Questions](#open-questions), item 2).

17. **The small phone is 360 × 640 dp in portrait, and the screens meet prd-005's access qualities on it**
    (DEC-WELCOME-17; FR-005, FR-020, FR-024, FR-061, NFR-001 to NFR-008).
    - **The small phone** for FR-005 and NFR-008 is 360 × 640 dp in portrait, with three-button navigation and a
      web-address keyboard 272 dp tall. With the keyboard up, 168 dp remain between the app bar and the Continue
      bar.
      - *Rests on:* the design's assumption. The keyboard height and the largest text size each platform offers
        are not yet taken from a published source, and only Android's 200% text was approximated.
      - *Rejected:* a phone 320 dp wide. The design was not drawn for it, and choosing it would revisit every
        frame; a revision of this record can lower the size if the release needs it.
    - **Reading order** is the screen's order from top to bottom, then the docked bar.
      - Focus lands on the welcome screen's heading when the landing ends.
      - **Where focus goes when a control disappears.** On both screens, focus follows the control the person
        used, never the outcome, and is never left on a control that no longer exists, so no platform resets it to
        the top of the screen and reads the heading again. Focus moves because the control that held it is gone,
        not to announce a change, so FR-024's step announcements still move no focus.
      - **Speech order.** When a change both moves focus and makes an announcement, focus moves first and the
        announcement follows, so the announcement interrupts the new control's name rather than being cut off by
        it. The order is predicted from platform behaviour and is for a TalkBack and VoiceOver check on a build.
      - **On the Cloud path:**
        - At T03 the activated **Use Multica Cloud** is replaced by the panel, and focus moves to **Check again**.
          That reads a button's name, not the check's state.
          - *Why Check again:* a screen reader user who activates a second time out of habit, when the first tap
            seems to do nothing, then restarts the same check, which costs nothing; Cancel check would abandon it.
            Cancel check is one swipe away.
          - *Rejected:* focus on **Cancel check**, as first drafted, for that accidental
            cancel.
        - On a failure, Cancel check and Check again are replaced. If focus was on either, it moves to **Try Multica
          Cloud again**, which takes their place; anywhere else it stays. The outcome is heard once, from the
          announcement, and the person swipes on to the causes.
        - On a pass (W03), focus on Cancel check or Check again moves to the panel's first step, "Step 1 of 3,
          Reach the server, done", which the pass announcement does not repeat; sign-in then opens and its title is
          read.
        - After Cancel check (T11), focus moves to Use Multica Cloud, as the announcements below say.
      - **On the address screen:**
        - Opened from W01 or W07 (T14), focus is in the field, whether the field is empty, holds kept text, or holds
          kept text that is refused (decision 12).
        - Restored after the system ended the app (A20 reached by T39), focus starts on the screen title.
        - Reached by the way back from sign-in (T20), focus starts on the screen title, with Continue available.
        - Focus in the field stays in the field through every change, so the person can correct the address.
        - On a pass (A06, A07, A18), focus on Cancel check or Check again moves to **Continue to sign-in**.
        - On a failure (A10 to A17), focus on Cancel check moves to **Check again**, which stays; focus on Check
          again stays.
        - On a cancel (T35, A19), focus on Cancel check moves to **Check again**.
        - When the field is emptied by **Clear address** (T57), the clear button goes, and focus moves to the field.
    - **What the screen reader hears.** Neither the status line nor the step list is a live region. The screen
      has one way to speak, an announcement the app makes, so nothing is heard twice:
      - When a check starts, and at each change of the steps' states, one polite announcement names every step
        whose state changed, as "Step 1 of 3, Reach the server, done. Step 2 of 3, Secure the connection,
        checking." (FR-024, NFR-002).
      - When a check fails, one assertive announcement replaces the step announcement for that change. It gives
        the outcome, the failed step and the steps not run, then the kind, as "Couldn't connect securely, step 2 of
        3. Secure the connection, failed. Confirm it's Multica, not run. The connection isn't secure."
      - When a check passes, one polite announcement gives the last step and the outcome, as "Step 3 of 3, Confirm
        it's Multica, done. Server reached. You can sign in." For plain HTTP to a private address it adds the
        notice of FR-020, as "… Server reached. You can sign in. Not encrypted unless your phone reaches it through
        Tailscale." (A07; FR-061). On W03 the outcome is "Multica Cloud reached. Opening sign-in."
      - A refusal before sending, and a cancelled check on the address screen, are one polite announcement of the
        status line's text.
      - A Cloud check cancelled by Cancel check (T11) is one polite announcement, "Check cancelled.", and focus moves
        to Use Multica Cloud, which takes the panel's place. A Cloud check cancelled by Use a self-hosted server
        (T13) announces nothing of the cancel; the address screen opens and its title is read as any screen's.
      - Return pressed while Continue is unavailable repeats the status line's text, politely.
      - **One failing check, in full,** on the address screen, for an address whose certificate is not trusted:
        (1) polite, "Checking https://multica.example.com. Step 1 of 3, Reach the server, checking."; (2) polite,
        "Step 1 of 3, Reach the server, done. Step 2 of 3, Secure the connection, checking."; (3) assertive,
        "Couldn't connect securely, step 2 of 3. Secure the connection, failed. Confirm it's Multica, not run. The
        connection isn't secure." Nothing else is announced; focus stays in the field.
      - *Rejected:* the status line and the step list as live regions. A failure would be heard two or three
        times, once from each.
      - *Rejected:* moving focus to the Cloud panel's heading after a failure, as the frames' notes first had it.
        The screen reader would read the heading after the announcement, so the outcome would be heard twice, and
        focus would move on a change FR-024 asks to announce without moving it.
      - *Rejected:* announcing only the status line. The step names would never be heard, which FR-024 requires.
    - **Large text.** At 200% text with the keyboard up, the app bar scrolls away, and the field, its status and
      Continue stay above the keyboard; Cancel check and Check again move under it, reachable by closing the
      keyboard or scrolling. Without the keyboard, W01's second choice and W04's retry are one scroll away, as
      FR-005 allows above the default size.
    - **Contrast** on the drawn frames is at least 6.2:1 in light and 9.6:1 in dark for text, 4.84:1 for the red
      button's label, and 3.8:1 for the logo square against white.

## Screens

Every frame is shown here in light mode at the default text size, with its dark counterpart linked. Each caption
names the frame, the decisions it shows, and the prd-005 requirements it answers.

### Landing on first launch

| | | |
|---|---|---|
| <img src="adr-013-welcome-screen/L01-light.svg" width="220" alt="L01, Splash, light theme. Plain page colour (#FFFFFF light, #0A0A0B dark), the red logo square with the white mark, &#x27;Multica&#x27; under it. Shown while the app starts; it matches the system splash, which can only show a flat colour and an icon. Nothing is sent."><br>**L01** Splash. DEC-WELCOME-01, DEC-WELCOME-02, DEC-WELCOME-16, DEC-WELCOME-17. FR-001, FR-003, NFR-006, NFR-007. [Dark](adr-013-welcome-screen/L01-dark.svg). | <img src="adr-013-welcome-screen/L02-light.svg" width="220" alt="L02, Logo moves to the app bar, light theme. The logo shrinks and moves to the app bar; the name crossfades to the app-bar title. Background unchanged."><br>**L02** Logo moves to the app bar. DEC-WELCOME-01, DEC-WELCOME-02. FR-001. [Dark](adr-013-welcome-screen/L02-dark.svg). | <img src="adr-013-welcome-screen/L03-light.svg" width="220" alt="L03, Welcome content fades in, light theme. Logo in place; the W01 text and both choices fade in. Taps are taken only once W01 is fully shown."><br>**L03** Welcome content fades in. DEC-WELCOME-01, DEC-WELCOME-02, DEC-WELCOME-03, DEC-WELCOME-17. FR-001, FR-005. [Dark](adr-013-welcome-screen/L03-dark.svg). |

### The welcome screen and Multica Cloud

| | | |
|---|---|---|
| <img src="adr-013-welcome-screen/W01-light.svg" width="220" alt="W01, First view, light theme. Image+text: Multica logo. Heading: Choose where your work lives. Text: Your Multica workspaces and agents, on your phone. First, pick the server they live on. Button: Use Multica Cloud. Button: Use a self-hosted server. Text: Nothing is sent until you choose."><br>**W01** First view. DEC-WELCOME-01, DEC-WELCOME-02, DEC-WELCOME-03, DEC-WELCOME-11, DEC-WELCOME-17. FR-001, FR-003, FR-004, FR-005, FR-006, NFR-004. [Dark](adr-013-welcome-screen/W01-dark.svg). | <img src="adr-013-welcome-screen/W02-light.svg" width="220" alt="W02, Multica Cloud being checked, light theme. Image+text: Multica logo. Heading: Choose where your work lives. Text: Your Multica workspaces and agents, on your phone. First, pick the server they live on. Heading: Checking Multica Cloud. List item: Step 1 of 3, Reach the server, Checking… List item: Step 2 of 3, Secure the connection, Waiting. List item: Step 3 of 3, Confirm it&#x27;s Multica, Waiting. Button: Cancel check. Button: Check again. Button: Use a self-hosted server."><br>**W02** Multica Cloud being checked. DEC-WELCOME-01, DEC-WELCOME-03, DEC-WELCOME-04, DEC-WELCOME-06, DEC-WELCOME-08, DEC-WELCOME-11, DEC-WELCOME-13, DEC-WELCOME-15, DEC-WELCOME-17. FR-007, FR-008, FR-022, FR-023, FR-024, FR-025, FR-027, NFR-002. Once the app has connected, the app bar also carries W07's Settings button, not drawn (decision 13). [Dark](adr-013-welcome-screen/W02-dark.svg). | <img src="adr-013-welcome-screen/W03-light.svg" width="220" alt="W03, Multica Cloud reached, light theme. Image+text: Multica logo. Heading: Choose where your work lives. Text: Your Multica workspaces and agents, on your phone. First, pick the server they live on. Heading: Multica Cloud reached. List item: Step 1 of 3, Reach the server, Done. List item: Step 2 of 3, Secure the connection, Done. List item: Step 3 of 3, Confirm it&#x27;s Multica, Done. Status: Opening sign-in… Button: Use a self-hosted server, dimmed (unavailable)."><br>**W03** Multica Cloud reached. DEC-WELCOME-01, DEC-WELCOME-04, DEC-WELCOME-13, DEC-WELCOME-14. FR-038, FR-039, FR-040, FR-066. Once the app has connected, the app bar also carries W07's Settings button, not drawn (decision 13). [Dark](adr-013-welcome-screen/W03-dark.svg). |
| <img src="adr-013-welcome-screen/W04-light.svg" width="220" alt="W04, Multica Cloud failed: no connection, light theme. Image+text: Multica logo. Heading: Choose where your work lives. Text: Your Multica workspaces and agents, on your phone. First, pick the server they live on. Heading: Couldn&#x27;t reach Multica Cloud. List item: Step 1 of 3, Reach the server, Failed. List item: Step 2 of 3, Secure the connection, Not run. List item: Step 3 of 3, Confirm it&#x27;s Multica, Not run. Text: The server can&#x27;t be reached. Button: Try Multica Cloud again. Heading: Likely causes. List item: 1. Your phone may be offline. Turn off airplane mode, or connect to Wi-Fi or mobile data. Button: Internet settings. List item: 2. A Wi-Fi network may want you to sign in. Sign in to it in your browser, then try again. List item: 3. Multica Cloud may be unavailable. Try again in a few minutes. Button: Use a self-hosted server."><br>**W04** Multica Cloud failed: no connection. DEC-WELCOME-04, DEC-WELCOME-06, DEC-WELCOME-07, DEC-WELCOME-08, DEC-WELCOME-10, DEC-WELCOME-11, DEC-WELCOME-13, DEC-WELCOME-15, DEC-WELCOME-16, DEC-WELCOME-17. FR-029, FR-031, FR-046, FR-059, FR-041, NFR-003, prd-003 FR-012, prd-003 FR-056. Once the app has connected, the app bar also carries W07's Settings button, not drawn (decision 13). A Cloud time-out takes this layout with its own kind (T42). [Dark](adr-013-welcome-screen/W04-dark.svg). | <img src="adr-013-welcome-screen/W05-light.svg" width="220" alt="W05, Multica Cloud failed: a Wi-Fi sign-in page answered, light theme. Image+text: Multica logo. Heading: Choose where your work lives. Text: Your Multica workspaces and agents, on your phone. First, pick the server they live on. Heading: Couldn&#x27;t connect securely to Multica Cloud. List item: Step 1 of 3, Reach the server, Done. List item: Step 2 of 3, Secure the connection, Failed. List item: Step 3 of 3, Confirm it&#x27;s Multica, Not run. Text: The connection isn&#x27;t secure. Button: Try Multica Cloud again. Heading: Likely causes. List item: 1. This Wi-Fi may want you to sign in first. Open your browser, sign in to the network, then try again. List item: 2. Multica Cloud may be unavailable. Try again in a few minutes. Button: Use a self-hosted server."><br>**W05** Multica Cloud failed: a Wi-Fi sign-in page answered. DEC-WELCOME-04, DEC-WELCOME-07, DEC-WELCOME-08, DEC-WELCOME-10, DEC-WELCOME-11. FR-033, FR-046, FR-059, FR-034. Once the app has connected, the app bar also carries W07's Settings button, not drawn (decision 13). [Dark](adr-013-welcome-screen/W05-dark.svg). | <img src="adr-013-welcome-screen/W06-light.svg" width="220" alt="W06, Multica Cloud failed: not ready, light theme. Image+text: Multica logo. Heading: Choose where your work lives. Text: Your Multica workspaces and agents, on your phone. First, pick the server they live on. Heading: Multica Cloud has a problem. List item: Step 1 of 3, Reach the server, Done. List item: Step 2 of 3, Secure the connection, Done. List item: Step 3 of 3, Confirm it&#x27;s Multica, Failed. Multica server, not ready. Text: The server had a problem. Button: Try Multica Cloud again. Heading: Likely causes. List item: 1. Multica Cloud is unavailable right now. Try again in a few minutes. Button: Use a self-hosted server."><br>**W06** Multica Cloud failed: not ready. DEC-WELCOME-04, DEC-WELCOME-07, DEC-WELCOME-08, DEC-WELCOME-10, DEC-WELCOME-11, DEC-WELCOME-14. FR-056, FR-037, FR-046. Once the app has connected, the app bar also carries W07's Settings button, not drawn (decision 13). [Dark](adr-013-welcome-screen/W06-dark.svg). |
| <img src="adr-013-welcome-screen/W07-light.svg" width="220" alt="W07, After a server was forgotten, light theme. Button: Settings. Image+text: Multica logo. Heading: Choose where your work lives. Text: Your Multica workspaces and agents, on your phone. First, pick the server they live on. Button: Use Multica Cloud. Button: Use a self-hosted server. Text: Nothing is sent until you choose."><br>**W07** After a server was forgotten. DEC-WELCOME-01, DEC-WELCOME-02, DEC-WELCOME-03, DEC-WELCOME-13, DEC-WELCOME-17. FR-042, FR-068, FR-005. Shown whenever the app has connected at least once (decision 13). [Dark](adr-013-welcome-screen/W07-dark.svg). |  |  |

### The address screen: entering and checking

| | | |
|---|---|---|
| <img src="adr-013-welcome-screen/A01-light.svg" width="220" alt="A01, Address screen opened, keyboard up, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, empty, hint &quot;multica.example.com&quot;. Status line: No address yet. Text: The address is checked when you stop typing. No password or sign-in is sent. Button: Continue to sign-in, dimmed (unavailable)."><br>**A01** Address screen opened, keyboard up. DEC-WELCOME-01, DEC-WELCOME-05, DEC-WELCOME-08, DEC-WELCOME-09, DEC-WELCOME-12, DEC-WELCOME-13, DEC-WELCOME-14, DEC-WELCOME-15, DEC-WELCOME-17. FR-009, FR-048, FR-012, FR-013, FR-014, FR-015, FR-060, FR-064, NFR-008. [Dark](adr-013-welcome-screen/A01-dark.svg). | <img src="adr-013-welcome-screen/A02-light.svg" width="220" alt="A02, Typing, before the pause, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.co&quot;. Button: Clear address. Status line: Not checked yet. Text: The address is checked when you stop typing. No password or sign-in is sent. Button: Continue to sign-in, dimmed (unavailable)."><br>**A02** Typing, before the pause. DEC-WELCOME-01, DEC-WELCOME-05, DEC-WELCOME-08, DEC-WELCOME-09, DEC-WELCOME-14, DEC-WELCOME-15. FR-010, FR-060, FR-062, FR-063, FR-064. [Dark](adr-013-welcome-screen/A02-dark.svg). | <img src="adr-013-welcome-screen/A03-light.svg" width="220" alt="A03, Pasting from the clipboard, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, empty, hint &quot;multica.example.com&quot;. Status line: No address yet. Text: The address is checked when you stop typing. No password or sign-in is sent. Button: Continue to sign-in, dimmed (unavailable)."><br>**A03** Pasting from the clipboard. DEC-WELCOME-05, DEC-WELCOME-12. FR-011, FR-051. [Dark](adr-013-welcome-screen/A03-dark.svg). |
| <img src="adr-013-welcome-screen/A04-light.svg" width="220" alt="A04, Checking, keyboard up, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: Checking… step 1 of 3. Button: Cancel check. Button: Check again. Heading: Checking https://multica.example.com. List item: Step 1 of 3, Reach the server, Checking… List item: Step 2 of 3, Secure the connection, Waiting. List item: Step 3 of 3, Confirm it&#x27;s Multica, Waiting. Button: Continue to sign-in, dimmed (unavailable)."><br>**A04** Checking, keyboard up. DEC-WELCOME-01, DEC-WELCOME-04, DEC-WELCOME-05, DEC-WELCOME-06, DEC-WELCOME-08, DEC-WELCOME-09, DEC-WELCOME-12, DEC-WELCOME-15, DEC-WELCOME-17. FR-017, FR-021, FR-022, FR-023, FR-024, FR-025, FR-027, FR-064, FR-065, NFR-008. [Dark](adr-013-welcome-screen/A04-dark.svg). | <img src="adr-013-welcome-screen/A05-light.svg" width="220" alt="A05, Checking, keyboard down, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: Checking… step 2 of 3. Button: Cancel check. Button: Check again. Heading: Checking https://multica.example.com. List item: Step 1 of 3, Reach the server, Done. List item: Step 2 of 3, Secure the connection, Checking… List item: Step 3 of 3, Confirm it&#x27;s Multica, Waiting. Button: Continue to sign-in, dimmed (unavailable)."><br>**A05** Checking, keyboard down. DEC-WELCOME-04, DEC-WELCOME-06, DEC-WELCOME-13, DEC-WELCOME-15, DEC-WELCOME-17. FR-023, FR-024, FR-043. [Dark](adr-013-welcome-screen/A05-dark.svg). |  |

### The address screen: passed

| | | |
|---|---|---|
| <img src="adr-013-welcome-screen/A06-light.svg" width="220" alt="A06, Check passed, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: Server reached. You can sign in. List item: Step 1 of 3, Reach the server, Done. List item: Step 2 of 3, Secure the connection, Done. List item: Step 3 of 3, Confirm it&#x27;s Multica, Done. Text: Checked https://multica.example.com. Text: Server version 0.2.1. Button: Continue to sign-in."><br>**A06** Check passed. DEC-WELCOME-01, DEC-WELCOME-04, DEC-WELCOME-05, DEC-WELCOME-08, DEC-WELCOME-09, DEC-WELCOME-13, DEC-WELCOME-17. FR-021, FR-061, FR-062, FR-039, FR-047, SC-002. [Dark](adr-013-welcome-screen/A06-dark.svg). | <img src="adr-013-welcome-screen/A07-light.svg" width="220" alt="A07, Check passed: plain HTTP on a tailnet address, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;http://myhost.example.ts.net:8080&quot;. Button: Clear address. Text: Not encrypted unless your phone reaches it through Tailscale. Status line: Server reached. You can sign in. List item: Step 1 of 3, Reach the server, Done. List item: Step 2 of 3, Secure the connection, Not encrypted. List item: Step 3 of 3, Confirm it&#x27;s Multica, Done. Button: Continue to sign-in."><br>**A07** Check passed: plain HTTP on a tailnet address. DEC-WELCOME-05, DEC-WELCOME-08, DEC-WELCOME-15, DEC-WELCOME-17. FR-018, FR-020, FR-049, FR-050, FR-058, FR-061. [Dark](adr-013-welcome-screen/A07-dark.svg). | <img src="adr-013-welcome-screen/A18-light.svg" width="220" alt="A18, Passed, with a path removed, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;https://multica.example.com/acme/issues&quot;. Button: Clear address. Status line: Server reached. You can sign in. List item: Step 1 of 3, Reach the server, Done. List item: Step 2 of 3, Secure the connection, Done. List item: Step 3 of 3, Confirm it&#x27;s Multica, Done. Text: Checked https://multica.example.com. Text: The path /acme/issues was removed. Button: Continue to sign-in."><br>**A18** Passed, with a path removed. DEC-WELCOME-05, DEC-WELCOME-07. FR-052, FR-021, SC-011. [Dark](adr-013-welcome-screen/A18-dark.svg). |

### The address screen: refused before anything is sent

| | | |
|---|---|---|
| <img src="adr-013-welcome-screen/A08-light.svg" width="220" alt="A08, An entry that can&#x27;t be an address, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica server&quot;, invalid entry. Button: Clear address. Status line: This can&#x27;t be an address: it has a space in it. Button: Continue to sign-in, dimmed (unavailable)."><br>**A08** An entry that can't be an address. DEC-WELCOME-05, DEC-WELCOME-06, DEC-WELCOME-08, DEC-WELCOME-15, DEC-WELCOME-17. FR-016, FR-051, FR-064, NFR-002, SC-004. [Dark](adr-013-welcome-screen/A08-dark.svg). | <img src="adr-013-welcome-screen/A21-light.svg" width="220" alt="A21, IPv6 address without brackets, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;fd00::1:8080&quot;, invalid entry. Button: Clear address. Status line: Write an IPv6 address in square brackets, like http://[fd00::1]:8080. Button: Continue to sign-in, dimmed (unavailable)."><br>**A21** IPv6 address without brackets. DEC-WELCOME-05, DEC-WELCOME-06, DEC-WELCOME-15, DEC-WELCOME-17. FR-053, FR-016, FR-064, NFR-002. [Dark](adr-013-welcome-screen/A21-dark.svg). | <img src="adr-013-welcome-screen/A09-light.svg" width="220" alt="A09, Plain HTTP to a public address refused, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;http://multica.example.com&quot;, invalid entry. Button: Clear address. Status line: Plain http:// is only allowed for private addresses, because the connection wouldn&#x27;t be secure. Button: Use https:// instead. Text: You can also enter the server&#x27;s IP address or its full .ts.net name. Button: Continue to sign-in, dimmed (unavailable)."><br>**A09** Plain HTTP to a public address refused. DEC-WELCOME-05, DEC-WELCOME-08. FR-019, FR-049, SC-004. [Dark](adr-013-welcome-screen/A09-dark.svg). |

### The address screen: failed checks

| | | |
|---|---|---|
| <img src="adr-013-welcome-screen/A10-light.svg" width="220" alt="A10, Failed: nothing answers, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: Couldn&#x27;t reach this address (step 1 of 3). Button: Check again. Text: The server can&#x27;t be reached. Heading: Likely causes. List item: 1. The address may be wrong. Check it above. List item: 2. The server may be off or asleep. Start or wake it. List item: 3. Your phone may not be on the server&#x27;s network. Connect to that network. List item: Step 1 of 3, Reach the server, Failed. List item: Step 2 of 3, Secure the connection, Not run. List item: Step 3 of 3, Confirm it&#x27;s Multica, Not run. Button: Continue to sign-in, dimmed (unavailable)."><br>**A10** Failed: nothing answers. DEC-WELCOME-05, DEC-WELCOME-07, DEC-WELCOME-08, DEC-WELCOME-10, DEC-WELCOME-15, DEC-WELCOME-17. FR-029, FR-030, FR-031, FR-059, FR-061, FR-064, prd-003 FR-009. [Dark](adr-013-welcome-screen/A10-dark.svg). | <img src="adr-013-welcome-screen/A11-light.svg" width="220" alt="A11, Failed: a tailnet address, Tailscale probably off, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;myhost.example.ts.net&quot;. Button: Clear address. Status line: Couldn&#x27;t reach this address (step 1 of 3). Button: Check again. Text: The server can&#x27;t be reached. Heading: Likely causes. List item: 1. If this is a Tailscale address, Tailscale may not be connected on this phone. Open Tailscale and connect it. Button: Open Tailscale. List item: 2. The address may be wrong. Check it above. List item: 3. The server may be off or asleep. Start or wake it. List item: Step 1 of 3, Reach the server, Failed. List item: Step 2 of 3, Secure the connection, Not run. List item: Step 3 of 3, Confirm it&#x27;s Multica, Not run. Button: Continue to sign-in, dimmed (unavailable)."><br>**A11** Failed: a tailnet address, Tailscale probably off. DEC-WELCOME-05, DEC-WELCOME-07, DEC-WELCOME-08, DEC-WELCOME-10, DEC-WELCOME-13, DEC-WELCOME-15. FR-032, FR-050, FR-044, SC-009. [Dark](adr-013-welcome-screen/A11-dark.svg). | <img src="adr-013-welcome-screen/A12-light.svg" width="220" alt="A12, Failed: certificate not trusted, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.corp.example&quot;. Button: Clear address. Status line: Couldn&#x27;t connect securely (step 2 of 3). Button: Check again. Text: The connection isn&#x27;t secure. Heading: Likely causes. List item: 1. The address may be wrong. Check it above. List item: 2. This phone doesn&#x27;t trust the server&#x27;s certificate. Ask whoever runs the server to use a trusted one, or add and trust its certificate authority in your phone&#x27;s settings. List item: Step 1 of 3, Reach the server, Done. List item: Step 2 of 3, Secure the connection, Failed. List item: Step 3 of 3, Confirm it&#x27;s Multica, Not run. Button: Continue to sign-in, dimmed (unavailable)."><br>**A12** Failed: certificate not trusted. DEC-WELCOME-07, DEC-WELCOME-10. FR-033, FR-034, FR-059. [Dark](adr-013-welcome-screen/A12-dark.svg). |
| <img src="adr-013-welcome-screen/A13-light.svg" width="220" alt="A13, Failed: private server speaks only plain HTTP, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;myhost.example.ts.net:8080&quot;. Button: Clear address. Status line: Couldn&#x27;t connect securely (step 2 of 3). Button: Check again. Text: The connection isn&#x27;t secure. Heading: Likely causes. List item: 1. The server may only speak plain HTTP. Try the address with http:// at the start. Button: Use http://myhost.example.ts.net:8080. List item: Step 1 of 3, Reach the server, Done. List item: Step 2 of 3, Secure the connection, Failed. List item: Step 3 of 3, Confirm it&#x27;s Multica, Not run. Button: Continue to sign-in, dimmed (unavailable)."><br>**A13** Failed: private server speaks only plain HTTP. DEC-WELCOME-05, DEC-WELCOME-07, DEC-WELCOME-08, DEC-WELCOME-15, DEC-WELCOME-17. FR-054, FR-017, FR-019, FR-020. [Dark](adr-013-welcome-screen/A13-dark.svg). | <img src="adr-013-welcome-screen/A14-light.svg" width="220" alt="A14, Failed: answered, but not a Multica server, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com:3000&quot;. Button: Clear address. Status line: This address answered, but it isn&#x27;t a Multica server (step 3 of 3). Button: Check again. Heading: Likely causes. List item: 1. If the web app and the API have separate addresses, this may be the web app&#x27;s. Enter the API&#x27;s. List item: 2. Something in front of the server, like a sign-in gateway or a proxy, answered instead. Ask whoever runs the server to pass requests through to it. List item: 3. The address may be for another service. Check it above. List item: Step 1 of 3, Reach the server, Done. List item: Step 2 of 3, Secure the connection, Done. List item: Step 3 of 3, Confirm it&#x27;s Multica, Failed. Button: Continue to sign-in, dimmed (unavailable)."><br>**A14** Failed: answered, but not a Multica server. DEC-WELCOME-05, DEC-WELCOME-07, DEC-WELCOME-12. FR-035, FR-036, FR-015. [Dark](adr-013-welcome-screen/A14-dark.svg). | <img src="adr-013-welcome-screen/A15-light.svg" width="220" alt="A15, Failed: a Multica server that is not ready, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: The server has a problem (step 3 of 3). Button: Check again. Text: The server had a problem. Heading: Likely causes. List item: 1. The server says it isn&#x27;t ready. Try again in a moment, or tell whoever runs it. List item: Step 1 of 3, Reach the server, Done. List item: Step 2 of 3, Secure the connection, Done. List item: Step 3 of 3, Confirm it&#x27;s Multica, Failed. Multica server, not ready. Button: Continue to sign-in, dimmed (unavailable)."><br>**A15** Failed: a Multica server that is not ready. DEC-WELCOME-07, DEC-WELCOME-14. FR-056, FR-037. [Dark](adr-013-welcome-screen/A15-dark.svg). |
| <img src="adr-013-welcome-screen/A16-light.svg" width="220" alt="A16, Failed: the server took too long, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: The server took too long (step 1 of 3). Button: Check again. Text: Checked for 10 seconds with no answer. Heading: Likely causes. List item: 1. The address may be wrong. Check it above. List item: 2. The server may be off or asleep. Start or wake it. List item: 3. Your phone may not be on the server&#x27;s network. Connect to that network. List item: Step 1 of 3, Reach the server, Failed. List item: Step 2 of 3, Secure the connection, Not run. List item: Step 3 of 3, Confirm it&#x27;s Multica, Not run. Button: Continue to sign-in, dimmed (unavailable)."><br>**A16** Failed: the server took too long. DEC-WELCOME-07, DEC-WELCOME-10, DEC-WELCOME-14. FR-028, FR-031, SC-005. [Dark](adr-013-welcome-screen/A16-dark.svg). | <img src="adr-013-welcome-screen/A17-light.svg" width="220" alt="A17, Failed: redirect from HTTPS to plain HTTP, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: Couldn&#x27;t connect securely (step 2 of 3). Button: Check again. Text: The connection isn&#x27;t secure. Heading: Likely causes. List item: 1. The server sends the app on to an address that isn&#x27;t secure. Ask whoever runs the server to fix the redirect. List item: Step 1 of 3, Reach the server, Done. List item: Step 2 of 3, Secure the connection, Failed. List item: Step 3 of 3, Confirm it&#x27;s Multica, Not run. Button: Continue to sign-in, dimmed (unavailable)."><br>**A17** Failed: redirect from HTTPS to plain HTTP. DEC-WELCOME-07, DEC-WELCOME-10. FR-055, FR-059. [Dark](adr-013-welcome-screen/A17-dark.svg). |  |

### The address screen: cancelled and restored

| | | |
|---|---|---|
| <img src="adr-013-welcome-screen/A19-light.svg" width="220" alt="A19, Check cancelled, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: Check cancelled. Continue is available once a check passes. Button: Check again. Button: Continue to sign-in, dimmed (unavailable)."><br>**A19** Check cancelled. DEC-WELCOME-05, DEC-WELCOME-08, DEC-WELCOME-11, DEC-WELCOME-13, DEC-WELCOME-15, DEC-WELCOME-17. FR-026, FR-041, FR-061, FR-064. [Dark](adr-013-welcome-screen/A19-dark.svg). | <img src="adr-013-welcome-screen/A20-light.svg" width="220" alt="A20, Reopened after the system ended the app, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: Not checked yet. Button: Check again. Button: Continue to sign-in, dimmed (unavailable)."><br>**A20** Reopened after the system ended the app. DEC-WELCOME-01, DEC-WELCOME-02, DEC-WELCOME-05, DEC-WELCOME-08, DEC-WELCOME-12, DEC-WELCOME-13, DEC-WELCOME-14. FR-045, FR-057, FR-060, FR-001. A passed result is never restored; empty or refused text shows its own state (decision 5). [Dark](adr-013-welcome-screen/A20-dark.svg). |  |

### Hand-over to sign-in

| | | |
|---|---|---|
| <img src="adr-013-welcome-screen/S01-light.svg" width="220" alt="S01, Sign-in opens (sign-in feature), light theme. Screen title: Sign in. Button: Back to server choices. Text: multica.example.com. Text: Sign-in screen, out of scope here. It keeps a way back that forgets this not-yet-signed-in server (FR-047) and a one-tap way to the connection (FR-067)."><br>**S01** Sign-in opens (sign-in feature). DEC-WELCOME-01, DEC-WELCOME-05, DEC-WELCOME-13. FR-002, FR-038, FR-047, FR-066, FR-067. [Dark](adr-013-welcome-screen/S01-dark.svg). |  |  |

### Rejected alternatives

| | | |
|---|---|---|
| <img src="adr-013-welcome-screen/W01-B-light.svg" width="220" alt="W01-B, Alternative B: two equal choice tiles, light theme. Image+text: Multica logo. Heading: Choose where your work lives. Text: Your Multica workspaces and agents, on your phone. First, pick the server they live on. Button: Multica Cloud. Hosted by Multica. Nothing to type. Button: Self-hosted server. Your team runs its own Multica. You enter its address. Text: Nothing is sent until you choose."><br>**W01-B** Alternative B: two equal choice tiles. DEC-WELCOME-01, DEC-WELCOME-02, DEC-WELCOME-03, DEC-WELCOME-11, DEC-WELCOME-17. FR-004, FR-005, FR-006. [Dark](adr-013-welcome-screen/W01-B-dark.svg). | <img src="adr-013-welcome-screen/A04-B-light.svg" width="220" alt="A04-B, Alternative B: Continue inline under the field, light theme. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: Checking… step 1 of 3. Button: Cancel check. Button: Check again. Button: Continue to sign-in, dimmed (unavailable)."><br>**A04-B** Alternative B: Continue inline under the field. DEC-WELCOME-09, DEC-WELCOME-12, DEC-WELCOME-17. NFR-008. [Dark](adr-013-welcome-screen/A04-B-dark.svg). |  |

### At 200% text

| | | |
|---|---|---|
| <img src="adr-013-welcome-screen/W01-light-text200.svg" width="220" alt="W01, First view, light theme at 200% text. Image+text: Multica logo. Heading: Choose where your work lives. Text: Your Multica workspaces and agents, on your phone. First, pick the server they live on. Button: Use Multica Cloud. Button: Use a self-hosted server. Text: Nothing is sent until you choose."><br>**W01** First view at 200% text. DEC-WELCOME-01, DEC-WELCOME-02, DEC-WELCOME-03, DEC-WELCOME-11, DEC-WELCOME-17. FR-001, FR-003, FR-004, FR-005, FR-006, NFR-004. The welcome screen has no field; drawn as accepted. [Dark](adr-013-welcome-screen/W01-dark-text200.svg). | <img src="adr-013-welcome-screen/W04-light-text200.svg" width="220" alt="W04, Multica Cloud failed: no connection, light theme at 200% text. Image+text: Multica logo. Heading: Choose where your work lives. Text: Your Multica workspaces and agents, on your phone. First, pick the server they live on. Heading: Couldn&#x27;t reach Multica Cloud. List item: Step 1 of 3, Reach the server, Failed. List item: Step 2 of 3, Secure the connection, Not run. List item: Step 3 of 3, Confirm it&#x27;s Multica, Not run. Text: The server can&#x27;t be reached. Button: Try Multica Cloud again. Heading: Likely causes. List item: 1. Your phone may be offline. Turn off airplane mode, or connect to Wi-Fi or mobile data. Button: Internet settings. List item: 2. A Wi-Fi network may want you to sign in. Sign in to it in your browser, then try again. List item: 3. Multica Cloud may be unavailable. Try again in a few minutes. Button: Use a self-hosted server."><br>**W04** Multica Cloud failed: no connection at 200% text. DEC-WELCOME-04, DEC-WELCOME-06, DEC-WELCOME-07, DEC-WELCOME-08, DEC-WELCOME-10, DEC-WELCOME-11, DEC-WELCOME-13, DEC-WELCOME-15, DEC-WELCOME-16, DEC-WELCOME-17. FR-029, FR-031, FR-046, FR-059, FR-041, NFR-003, prd-003 FR-012, prd-003 FR-056. The welcome screen has no field; drawn as accepted. [Dark](adr-013-welcome-screen/W04-dark-text200.svg). | <img src="adr-013-welcome-screen/A01-light-text200.svg" width="220" alt="A01, Address screen opened, keyboard up, light theme at 200% text. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, empty, hint &quot;multica.example.com&quot;. Status line: No address yet. Text: The address is checked when you stop typing. No password or sign-in is sent. Button: Continue to sign-in, dimmed (unavailable)."><br>**A01** Address screen opened, keyboard up at 200% text. DEC-WELCOME-01, DEC-WELCOME-05, DEC-WELCOME-08, DEC-WELCOME-09, DEC-WELCOME-12, DEC-WELCOME-13, DEC-WELCOME-14, DEC-WELCOME-15, DEC-WELCOME-17. FR-009, FR-048, FR-012, FR-013, FR-014, FR-015, FR-060, FR-064, NFR-008. Single-line field, as decision 12 gives here. [Dark](adr-013-welcome-screen/A01-dark-text200.svg). |
| <img src="adr-013-welcome-screen/A04-light-text200.svg" width="220" alt="A04, Checking, keyboard up, light theme at 200% text. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: Checking… step 1 of 3. Button: Cancel check. Button: Check again. Heading: Checking https://multica.example.com. List item: Step 1 of 3, Reach the server, Checking… List item: Step 2 of 3, Secure the connection, Waiting. List item: Step 3 of 3, Confirm it&#x27;s Multica, Waiting. Button: Continue to sign-in, dimmed (unavailable)."><br>**A04** Checking, keyboard up at 200% text. DEC-WELCOME-01, DEC-WELCOME-04, DEC-WELCOME-05, DEC-WELCOME-06, DEC-WELCOME-08, DEC-WELCOME-09, DEC-WELCOME-12, DEC-WELCOME-15, DEC-WELCOME-17. FR-017, FR-021, FR-022, FR-023, FR-024, FR-025, FR-027, FR-064, FR-065, NFR-008. Single-line field, as decision 12 gives here. [Dark](adr-013-welcome-screen/A04-dark-text200.svg). | <img src="adr-013-welcome-screen/A06-light-text200.svg" width="220" alt="A06, Check passed, light theme at 200% text. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: Server reached. You can sign in. List item: Step 1 of 3, Reach the server, Done. List item: Step 2 of 3, Secure the connection, Done. List item: Step 3 of 3, Confirm it&#x27;s Multica, Done. Text: Checked https://multica.example.com. Text: Server version 0.2.1. Button: Continue to sign-in."><br>**A06** Check passed at 200% text. DEC-WELCOME-01, DEC-WELCOME-04, DEC-WELCOME-05, DEC-WELCOME-08, DEC-WELCOME-09, DEC-WELCOME-13, DEC-WELCOME-17. FR-021, FR-061, FR-062, FR-039, FR-047, SC-002. Superseded on one point: decision 12 lets the field grow to three lines here; not drawn. [Dark](adr-013-welcome-screen/A06-dark-text200.svg). | <img src="adr-013-welcome-screen/A10-light-text200.svg" width="220" alt="A10, Failed: nothing answers, light theme at 200% text. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: Couldn&#x27;t reach this address (step 1 of 3). Button: Check again. Text: The server can&#x27;t be reached. Heading: Likely causes. List item: 1. The address may be wrong. Check it above. List item: 2. The server may be off or asleep. Start or wake it. List item: 3. Your phone may not be on the server&#x27;s network. Connect to that network. List item: Step 1 of 3, Reach the server, Failed. List item: Step 2 of 3, Secure the connection, Not run. List item: Step 3 of 3, Confirm it&#x27;s Multica, Not run. Button: Continue to sign-in, dimmed (unavailable)."><br>**A10** Failed: nothing answers at 200% text. DEC-WELCOME-05, DEC-WELCOME-07, DEC-WELCOME-08, DEC-WELCOME-10, DEC-WELCOME-15, DEC-WELCOME-17. FR-029, FR-030, FR-031, FR-059, FR-061, FR-064, prd-003 FR-009. Superseded on one point: decision 12 lets the field grow to three lines here; not drawn. [Dark](adr-013-welcome-screen/A10-dark-text200.svg). |
| <img src="adr-013-welcome-screen/A04-B-light-text200.svg" width="220" alt="A04-B, Alternative B: Continue inline under the field, light theme at 200% text. Screen title: Self-hosted server. Button: Back to server choices. Text: Enter your Multica server&#x27;s API address. If its web app has an address of its own, use the API&#x27;s instead. Edit field: Server address, edit box, &quot;multica.example.com&quot;. Button: Clear address. Status line: Checking… step 1 of 3. Button: Cancel check. Button: Check again. Button: Continue to sign-in, dimmed (unavailable)."><br>**A04-B** Alternative B: Continue inline under the field at 200% text. DEC-WELCOME-09, DEC-WELCOME-12, DEC-WELCOME-17. NFR-008. Single-line field, as decision 12 gives here. [Dark](adr-013-welcome-screen/A04-B-dark-text200.svg). |  |  |

## Storyboard and Interaction Sequence

The storyboard draws every path as a numbered row of frames: a solid arrow when the person acts, a dashed arrow when
the app acts by itself. The sequence draws the same paths between the person, the app, the phone's network and the
Tailscale app, and the server at the address. Both use the frame IDs above; the transitions below are their text
equivalent.

<img src="adr-013-welcome-screen/storyboard-light.svg" width="100%" alt="Welcome screen storyboard, light theme. Rows of phone frames joined by arrows, one row per path: S0 first launch, L01 to L02 to L03 to W01; S1 Multica Cloud works, W01 to W02 to W03 to S01; S2 Multica Cloud fails and the person recovers, W02 to W04, then Try Multica Cloud again to W02, W03 and S01; S3 other Cloud failures, W05 and W06; S4 a self-hosted address that works, W01 to A01, A03, A02, A04, A05, A06 and S01, and back to A06; S5 wrong address corrected, A04 to A14, an edit, A02, A04, A06; S6 tailnet address with Tailscale off, A04 to A11, return with nothing started, Check again, A04, A06; S7 private plain HTTP server, A04 to A13, Use http, A02, A04, A07; S8 other failures A10, A12, A15, A16, A17; S9 refused before sending, A08, A21 and A09, then A18 passed with a path removed; S10 cancel, leave and come back, A04 to A19 to A04 to A20 to A04; S11 W07, drawn as after a server is forgotten, which this record shows whenever the app has connected; and the rejected alternatives W01-B and A04-B. The transition table below gives each step as text.">

*The numbered storyboard, paths S0 to S11 and the rejected alternatives. Decisions 1 to 13. A
[dark version](adr-013-welcome-screen/storyboard-dark.svg) is kept beside it. Superseded on three points, which the
transitions govern: path S11 shows W07 only after a forget, where it shows whenever the app has connected (T02,
T11, T40); path S4's way back from sign-in leads to A06 only, where it leads to A06, A07 or A18, and to W07 for
Multica Cloud (T20); and path S2's no-connection failure stands for every Cloud failure to reach, where a time-out
is told as "The server took too long" (T42). See [The Design Record](#the-design-record), points (a), (c) and (d).*

<img src="adr-013-welcome-screen/sequence.svg" width="100%" alt="Welcome screen interaction sequence between four lanes: the person, the app, the phone with its network and the Tailscale app, and the server at the address. This text follows the decisions where the drawing is superseded. First launch: the app shows L01 and, with no server configured, moves through L02 and L03 to W01 while the app has never connected, or to W07 once it has, sending nothing. Multica Cloud: the person taps Use Multica Cloud; the app shows W02 and asks Multica Cloud&#x27;s API, with no credential, to connect securely, then for its health, configuration and readiness. If all pass, or only the readiness question is unanswered at 10 seconds, the app shows W03, remembers the server, waits 600 ms and opens sign-in. Otherwise: on no route it shows W04; on an intercepted connection W05; on a server that says it is not ready W06; if reaching, securing, health or configuration is still unanswered at 10 seconds, it tells The server took too long at the step that was running. It remembers nothing, and the person fixes the network and taps Try Multica Cloud again. Self-hosted: the person taps Use a self-hosted server; the app shows A01 with the field focused; the person pastes or types; the app refuses entries that cannot be sent, showing A08, A09 or A21, and otherwise starts the preview 700 ms after the last edit, showing A04 or A05, and asks the server the same questions, following redirects within 10 seconds. On a pass, including one where only readiness is unanswered at 10 seconds, it shows A06, A07 or A18 and opens nothing until the person taps Continue or presses Return, which opens sign-in without checking again. Back from sign-in returns to A06, A07 or A18, whichever the check passed with, or to W07 for Multica Cloud. On a failure it shows A10 to A17 with the address kept; a time-out before health and configuration have answered is A16. The person may open Tailscale outside the app and return, which starts nothing, then edits or taps Check again. During a check, Cancel check gives A19, an edit gives A02, and Check again starts a new check; a late reply to a dropped check is ignored. If the system ends the app during a check, reopening shows A20 with the text restored and no check.">

*The interaction sequence, drawn from its editable source
[sequence.mmd](adr-013-welcome-screen/sequence.mmd). Decisions 1, 4, 5, 8 and 14. Superseded on four points, which
the transitions govern: the Cloud "timeout 10 s" branch is "The server took too long" at the running step (T42);
"timeout" in either fail branch does not fail a check whose only unanswered question is readiness (T50); W07 shows
whenever the app has connected, not only after a forget (T02, T11, T40); and back from sign-in leads to A06, A07 or
A18, or to W07 for Multica Cloud (T20). See [The Design Record](#the-design-record), points (a) to (d).*

### Transitions

Each row is one transition: the frame it leaves, what starts it, what the app does, what it asks the server, the
frame it reaches, and whether the person or the app starts it. **Person** marks a step the person takes, a retry
included; **Automatic** marks a step the app takes by itself. The only automatic check is the preview after an
edit (decision 8); every retry is the person's.

| ID | From | Trigger | The app | The server is asked | To | Started by | Requirements |
|---|---|---|---|---|---|---|---|
| T01 | App start | No server configured | Shows the splash; sends nothing | Nothing | L01 | Automatic | FR-001, FR-003 |
| T02 | L01 | The app is ready | Moves the logo into the app bar and fades the choices in, about 400 ms; cuts straight to W01 with animations removed | Nothing | W01 while the app has never connected; W07 once it has | Automatic | FR-001, FR-005, FR-042 |
| T03 | W01, W07 | Tap **Use Multica Cloud** | Turns the button into the check panel with the three steps | Multica Cloud's API, with no credential: connect securely, then health, configuration and readiness | W02 | Person | FR-007, FR-008, FR-022 to FR-025 |
| T04 | W02 | Every step passes | Remembers the server, counts the first connection, shows every step done | Nothing more | W03 | Automatic | FR-038, FR-040, FR-066 |
| T05 | W03 | 600 ms pass | Opens sign-in | Nothing | S01 | Automatic | FR-039, FR-040 |
| T06 | W02 | "Reach the server" fails | Shows the failed step, the kind and the causes; remembers nothing | Nothing more | W04 | Automatic | FR-029, FR-031, FR-041, FR-046 |
| T07 | W02 | "Secure the connection" fails, as behind a Wi-Fi sign-in page | As T06, the network cause first | Nothing more | W05 | Automatic | FR-033, FR-046 |
| T08 | W02 | The server says it is not ready | As T06, under "Confirm it's Multica" | Nothing more | W06 | Automatic | FR-037, FR-046, FR-056 |
| T09 | W04, W05, W06 | The person fixes the network outside the app and returns | Starts nothing | Nothing | The same frame | Person | FR-044 |
| T10 | W04, W05, W06 | Tap **Try Multica Cloud again** | Starts a new check | As T03 | W02 | Person | FR-046, NFR-003 |
| T11 | W02 | Tap **Cancel check** | Ends the check; no result of it appears later; remembers nothing | The running check is dropped | W01, or W07 once the app has connected | Person | FR-025, FR-026, FR-041 |
| T12 | W02 | Tap **Check again** | Ends the running check, disregards its replies, starts a new one | As T03 | W02 | Person | FR-027 |
| T13 | W02 | Tap **Use a self-hosted server** | Cancels the Cloud check as T11 does, then opens the address screen | The running check is dropped | A01 | Person | FR-026, FR-041 |
| T14 | W01, W07 | Tap **Use a self-hosted server** | Opens the address screen with the field focused and the keyboard for web addresses up; judges any kept text as decision 5 does | Nothing | A01 with no kept text; A20 with kept text; A08, A09 or A21 for kept text that would be refused | Person | FR-009, FR-012, FR-048 |
| T15 | A01 | Paste or type | Clears any outcome; Continue unavailable; "Not checked yet." | Nothing | A03, then A02 | Person | FR-010, FR-011, FR-051, FR-062, FR-063 |
| T16 | A02 | 700 ms with no edit, on an entry not refused | Starts the preview; "Checking… step *n* of 3" | Connect, securely unless plain HTTP to a private address, then health, configuration and readiness, following redirects within 10 s | A04 with the keyboard up, A05 with it down | Automatic | FR-022 to FR-024, FR-055, FR-060, FR-017, FR-018 |
| T17 | A02 | 700 ms with no edit, on an entry refused | Says what is wrong; keeps the entry | Nothing | A08, A09 or A21 | Automatic | FR-016, FR-019, FR-053, FR-064 |
| T18 | A04, A05 | Every step passes | "Server reached. You can sign in."; Continue available; opens nothing | Nothing more | A06; A07 for plain HTTP to a private address; A18 with a path removed | Automatic | FR-020, FR-039, FR-052, FR-061, FR-021 |
| T19 | A06, A07, A18 | Tap Continue, Return, or a screen reader action | Remembers the server, counts the first connection, opens sign-in | Nothing: no check again | S01 | Person | FR-038, FR-062, FR-065, FR-066 |
| T20 | S01 | Back, before signing in | Forgets the server; keeps the address, the passed outcome and Continue | Nothing | A06, A07 or A18, whichever the check passed with; or W07 for Multica Cloud | Person | FR-047, FR-066, FR-068 |
| T21 | A01 to A05, A08 to A17, A19 to A21 | Return, Continue or a screen reader action while Continue is unavailable | Does nothing; repeats the status line, politely | Nothing new | The same frame | Person | FR-065 |
| T22 | A04, A05 | "Reach the server" fails | Failed step, kind, causes; address kept | Nothing more | A10 | Automatic | FR-030, FR-031 |
| T23 | A04, A05 | "Reach the server" fails for a tailnet address | As T22, the Tailscale cause first, with **Open Tailscale** where the phone can open it | Nothing more | A11 | Automatic | FR-032, FR-050 |
| T24 | A04, A05 | The certificate is not trusted | As T22, at "Secure the connection"; no way past it | Nothing more | A12 | Automatic | FR-033, FR-034 |
| T25 | A04, A05 | A private address with no scheme does not speak HTTPS | As T22, at "Secure the connection", with **Use http://** and the full address | Nothing more | A13 | Automatic | FR-054 |
| T26 | A04, A05 | The address answers, but not as a Multica server | As T22, at "Confirm it's Multica"; none of the answer shown | Nothing more | A14 | Automatic | FR-035, FR-036 |
| T27 | A04, A05 | The server says it is not ready | As T22, at "Confirm it's Multica", as "The server had a problem" | Nothing more | A15 | Automatic | FR-037, FR-056 |
| T28 | A04, A05 | 10 s pass before reaching, securing, health and configuration have all answered | As T22, as "The server took too long", at the step that was running | Nothing more | A16 | Automatic | FR-028, FR-056 |
| T29 | A04, A05 | A redirect from HTTPS to plain HTTP | As T22, at "Secure the connection" | Nothing to the plain HTTP address | A17 | Automatic | FR-055 |
| T30 | A11 | The person opens Tailscale, connects, and returns | Starts nothing; the outcome stays | Nothing | A11 | Person | FR-044 |
| T31 | A10 to A17, A19, A20 | Tap **Check again** | Starts a check of the address in the field | As T16 | A04 | Person | FR-030, FR-061 |
| T32 | A06 to A21 | An edit that leaves text in the field | Clears the outcome; Continue unavailable at once | Nothing | A02, then T16 or T17 | Person | FR-030, FR-062, FR-063 |
| T33 | A13 | Tap **Use http://** with the full address | Rewrites the field, an edit | Nothing | A02, then T16 and T18 to A07 | Person | FR-020, FR-054 |
| T34 | A09 | Tap **Use https:// instead** | Rewrites the scheme, an edit | Nothing | A02, then T16 | Person | FR-019 |
| T35 | A04, A05 | Tap **Cancel check** | Ends the check; keeps the address; no result of it later | The running check is dropped | A19 | Person | FR-026, FR-041 |
| T36 | A04, A05 | Edit during a check | Ends the check; disregards any late reply | The running check is dropped | A02 | Person | FR-063 |
| T37 | A04, A05 | Tap **Check again** during a check | Ends the running check; starts a new one | As T16 | A04 | Person | FR-027 |
| T38 | A04 | The person leaves and returns before the check ends | Shows the same check's progress; starts no second check | The same check continues | A05 | Person | FR-043 |
| T39 | A01 to A21 | The system ends the app in the background; the person reopens it | Restores the typed text over the welcome screen; no check runs | Nothing | A20; A01 for an empty field; A08, A09 or A21 for text that would be refused | The system, then the person | FR-045, FR-057, FR-061 |
| T40 | A01 to A21 | Back to the choices | Keeps the text for the next time; starts no preview then | Nothing | W01, or W07 once the app has connected | Person | FR-048 |
| T41 | Any screen after the first connection | The person forgets the server, in a later feature | Clears the server; goes straight to W07, with no landing; App settings and the connection manager stay reachable | Nothing | W07 | Person | FR-042, FR-068 |
| T42 | W02 | 10 s pass before reaching, securing, health and configuration have all answered | Tells "The server took too long" at the step that was running, with FR-046's causes for that step, in W04's layout, or W05's when the step is not the first; remembers nothing | Nothing more | W04 or W05 layout, not drawn | Automatic | FR-028, FR-041, FR-046 |
| T43 | W02 | "Confirm it's Multica" fails, and the server did not say it is not ready, as when a Wi-Fi sign-in page answers | As W05, at "Confirm it's Multica": the network cause first, then Multica Cloud being unavailable | Nothing more | W05 layout, not drawn | Automatic | FR-035, FR-046 |
| T44 | W02 | Another failure prd-003 FR-012 names, such as too many requests | Fails at the step whose question got that reply, usually "Confirm it's Multica", with that kind and its next step. Its causes follow FR-046 for that step: for "Secure the connection", or for "Confirm it's Multica" without a not-ready reply, the intercepting network first, then Multica Cloud being unavailable | Nothing more | W05 layout, not drawn | Automatic | FR-029, FR-037, FR-046 |
| T45 | A04, A05 | Another failure prd-003 FR-012 names, such as too many requests | Fails at the step whose question got that reply, as A15, with that kind and its next step, such as waiting, then checking again | Nothing more | A15 layout, not drawn | Automatic | FR-029, FR-037 |
| T46 | A04, A05 | A path was removed, and "Confirm it's Multica" then fails | As A14, adding that a server installed under a sub-path is not supported | Nothing more | A14 layout, not drawn | Automatic | FR-035, FR-052 |
| T47 | A04, A05 | A redirect leads to another path | As A14, as FR-055 requires; how the redirect is followed is the decision on checking a server's (open question 5) | As FR-055 | A14 | Automatic | FR-035, FR-055 |
| T48 | A04, A05 | An expired certificate, or a certificate for another name | As A12, with the next step for its cause: have it renewed; enter the name it is for, or have it fixed | Nothing more | A12 layout, not drawn | Automatic | FR-054, FR-059 |
| T49 | A04, A05 | A public address whose server does not speak HTTPS | As A12, with the next step to have the person who hosts the server turn HTTPS on | Nothing more | A12 layout, not drawn | Automatic | FR-054, FR-059 |
| T50 | W02, A04, A05 | 10 s pass with only the readiness question unanswered | Passes the check and says nothing about readiness. On W02 it then remembers the server and counts the first connection, as T04 does | The readiness question is dropped | W03, then T05; or A06, A07 or A18 | Automatic | FR-038, FR-056, FR-066 |
| T51 | W02 | The person leaves and returns before the check ends | Shows the same check's progress; starts no second check | The same check continues | W02 | Person | FR-008, FR-043 |
| T52 | W02 | The check ends while the person is away; the person returns | Shows where it stands; starts nothing | Nothing | S01 if it passed; W04, W05 or W06 if it failed | Person | FR-008, FR-044 |
| T53 | A04, A05 | The check ends while the person is away; the person returns | Shows its outcome; starts nothing; opens nothing | Nothing | A06, A07 or A18 with Continue available; or A10 to A17 | Person | FR-044, FR-065 |
| T54 | W02 | The system ends the app in the background; the person reopens it | Starts as any start with no server configured; no check runs; nothing remembered | Nothing | L01, then W01 or W07 | The system, then the person | FR-008, FR-041, FR-045 |
| T55 | App closed, never connected | A link opens the app | Lands in setup and does nothing else | Nothing | L01, then W01; or A20 where decision 5 restores it | Person | FR-066 |
| T56 | Any screen of setup before the server is remembered: W01 to W02, W04 to W07, A01 to A21 | The person closes the app fully, then opens it | Starts clean: nothing remembered, no text kept | Nothing | L01, then W01 or W07 | Person | FR-041 |
| T57 | A02 to A21 | Clear address, or deleting the last character | Empties the field; drops any check and outcome; starts no preview | Any running check is dropped | A01's state, Empty | Person | FR-014, FR-063, FR-064 |
| T58 | W01, W02, W04 to W06, A01 to A21, while the app has never connected | A link arrives while the app is open | Stays on the current screen; a running check goes on; nothing changes | Nothing new | The same frame | Person | FR-066 |
| T59 | W03 | The person closes the app fully during the pause, then opens it | Keeps the server T04 remembered | Nothing | S01, with no landing and no welcome screen | Person | FR-002, FR-038 |

The paths are where the flow branches, waits, retries and ends:

- **Branches:** W01 or W07 into the Cloud path (T03) or the address screen (T14); every check into a pass (T04,
  T18, T50) or one failure (T06 to T08, T22 to T29, T42 to T49); an entry into a check (T16) or a refusal (T17);
  kept or restored text into its state (T39).
- **Waits:** the landing (T02), the pause after an edit (T16, T17), the check itself up to 10 s (T28, T42, T50), and
  the pause on W03 (T05).
- **Retries:** T10, T12, T31 and T37, each the person's, and an edit followed by the pause (T32 to T34). Returning
  from another app retries nothing (T09, T30, T51 to T53).
- **Ends:** sign-in opens (T05, T19). A person who leaves sign-in before signing in comes back by T20. A full close
  by the person ends setup with nothing kept (T56), except after a Cloud pass, which keeps the server (T59).

## Requirement Coverage

Every requirement of prd-005, the decisions that answer it, and the frames that show it.

| Requirement | Decisions | Frames |
|---|---|---|
| FR-001 | DEC-WELCOME-01, DEC-WELCOME-02 | L01, L02, L03, W01, A20 |
| FR-002 | DEC-WELCOME-01, DEC-WELCOME-13 | S01 |
| FR-003 | DEC-WELCOME-02 | L01, W01 |
| FR-004 | DEC-WELCOME-03 | W01, W01-B |
| FR-005 | DEC-WELCOME-02, DEC-WELCOME-03, DEC-WELCOME-17 | L03, W01, W01-B, W07 |
| FR-006 | DEC-WELCOME-01, DEC-WELCOME-03, DEC-WELCOME-11 | W01, W01-B |
| FR-007 | DEC-WELCOME-01, DEC-WELCOME-03, DEC-WELCOME-04 | W02 |
| FR-008 | DEC-WELCOME-01, DEC-WELCOME-04, DEC-WELCOME-13 | W02 |
| FR-009 | DEC-WELCOME-01, DEC-WELCOME-05 | A01 |
| FR-010 | DEC-WELCOME-05 | A02 |
| FR-011 | DEC-WELCOME-05, DEC-WELCOME-12 | A03 |
| FR-012 | DEC-WELCOME-05, DEC-WELCOME-12 | A01 |
| FR-013 | DEC-WELCOME-05, DEC-WELCOME-12 | A01 |
| FR-014 | DEC-WELCOME-05, DEC-WELCOME-12, DEC-WELCOME-15 | A01 |
| FR-015 | DEC-WELCOME-05, DEC-WELCOME-12 | A01, A14 |
| FR-016 | DEC-WELCOME-05 | A08, A21 |
| FR-017 | DEC-WELCOME-05 | A04, A13 |
| FR-018 | DEC-WELCOME-05 | A07 |
| FR-019 | DEC-WELCOME-05, DEC-WELCOME-08 | A09, A13 |
| FR-020 | DEC-WELCOME-05, DEC-WELCOME-15, DEC-WELCOME-17 | A07, A13 |
| FR-021 | DEC-WELCOME-05 | A04, A06, A18 |
| FR-022 | DEC-WELCOME-01 | W02, A04 |
| FR-023 | DEC-WELCOME-06 | W02, A04, A05 |
| FR-024 | DEC-WELCOME-04, DEC-WELCOME-06, DEC-WELCOME-15, DEC-WELCOME-17 | W02, A04, A05 |
| FR-025 | DEC-WELCOME-06 | W02, A04 |
| FR-026 | DEC-WELCOME-08, DEC-WELCOME-11 | A19 |
| FR-027 | DEC-WELCOME-06, DEC-WELCOME-08 | W02, A04 |
| FR-028 | DEC-WELCOME-14 | A16 |
| FR-029 | DEC-WELCOME-07, DEC-WELCOME-15 | W04, A10 |
| FR-030 | DEC-WELCOME-07, DEC-WELCOME-08 | A10 |
| FR-031 | DEC-WELCOME-07, DEC-WELCOME-10 | W04, A10, A16 |
| FR-032 | DEC-WELCOME-07, DEC-WELCOME-10, DEC-WELCOME-15 | A11 |
| FR-033 | DEC-WELCOME-07 | W05, A12 |
| FR-034 | DEC-WELCOME-07 | W05, A12 |
| FR-035 | DEC-WELCOME-07 | A14 |
| FR-036 | DEC-WELCOME-07 | A14 |
| FR-037 | DEC-WELCOME-07 | W06, A15 |
| FR-038 | DEC-WELCOME-01, DEC-WELCOME-13 | W03, S01 |
| FR-039 | DEC-WELCOME-01, DEC-WELCOME-04 | W03, A06 |
| FR-040 | DEC-WELCOME-04, DEC-WELCOME-14 | W03 |
| FR-041 | DEC-WELCOME-11, DEC-WELCOME-13 | W04, A19 |
| FR-042 | DEC-WELCOME-13 | W07 |
| FR-043 | DEC-WELCOME-13 | A05 |
| FR-044 | DEC-WELCOME-08, DEC-WELCOME-13 | A11 |
| FR-045 | DEC-WELCOME-02, DEC-WELCOME-12, DEC-WELCOME-13 | A20 |
| FR-046 | DEC-WELCOME-04, DEC-WELCOME-07, DEC-WELCOME-10, DEC-WELCOME-11 | W04, W05, W06 |
| FR-047 | DEC-WELCOME-01, DEC-WELCOME-05, DEC-WELCOME-13 | A06, S01 |
| FR-048 | DEC-WELCOME-05, DEC-WELCOME-13 | A01 |
| FR-049 | DEC-WELCOME-05 | A07, A09 |
| FR-050 | DEC-WELCOME-05, DEC-WELCOME-15 | A07, A11 |
| FR-051 | DEC-WELCOME-05 | A03, A08 |
| FR-052 | DEC-WELCOME-05, DEC-WELCOME-07 | A18 |
| FR-053 | DEC-WELCOME-05, DEC-WELCOME-15 | A21 |
| FR-054 | DEC-WELCOME-07, DEC-WELCOME-08 | A13 |
| FR-055 | DEC-WELCOME-07 | A17 |
| FR-056 | DEC-WELCOME-07, DEC-WELCOME-14 | W06, A15 |
| FR-057 | DEC-WELCOME-02, DEC-WELCOME-05, DEC-WELCOME-12, DEC-WELCOME-13 | A20 |
| FR-058 | DEC-WELCOME-05 | A07 |
| FR-059 | DEC-WELCOME-07, DEC-WELCOME-10 | W04, W05, A10, A12, A17 |
| FR-060 | DEC-WELCOME-05, DEC-WELCOME-08, DEC-WELCOME-14 | A01, A02, A20 |
| FR-061 | DEC-WELCOME-05, DEC-WELCOME-08, DEC-WELCOME-17 | A06, A07, A10, A19 |
| FR-062 | DEC-WELCOME-01, DEC-WELCOME-05, DEC-WELCOME-09 | A02, A06 |
| FR-063 | DEC-WELCOME-05, DEC-WELCOME-08 | A02 |
| FR-064 | DEC-WELCOME-05, DEC-WELCOME-15 | A01, A02, A04, A08, A21, A10, A19 |
| FR-065 | DEC-WELCOME-05, DEC-WELCOME-09, DEC-WELCOME-12 | A04 |
| FR-066 | DEC-WELCOME-01, DEC-WELCOME-13 | W03, S01 |
| FR-067 | DEC-WELCOME-13 | S01 |
| FR-068 | DEC-WELCOME-01, DEC-WELCOME-13 | W07 |
| NFR-001 | DEC-WELCOME-17 | None: the reading order of decision 17 |
| NFR-002 | DEC-WELCOME-06, DEC-WELCOME-17 | W02, A08, A21 |
| NFR-003 | DEC-WELCOME-06, DEC-WELCOME-16, DEC-WELCOME-17 | W04 |
| NFR-004 | DEC-WELCOME-03, DEC-WELCOME-17 | W01 |
| NFR-005 | DEC-WELCOME-12, DEC-WELCOME-17 | None: the 200% frames, and decision 12 on wrapping |
| NFR-006 | DEC-WELCOME-02, DEC-WELCOME-16, DEC-WELCOME-17 | L01 |
| NFR-007 | DEC-WELCOME-17 | L01 |
| NFR-008 | DEC-WELCOME-09, DEC-WELCOME-12, DEC-WELCOME-17 | A01, A04, A04-B |
| NFR-009 | DEC-WELCOME-13 | None: decision 13; nothing to draw |

## Consequences

- **The build cites a frame and a decision.** Each screen state the build shows has a frame ID, and each behaviour a
  transition. A change to the flow, the states, the fixed wording or the timings revises this record and its frames
  together.
- **The phone's own launch screen has to match L01.** The launch screen takes L01's page colour in each theme and
  the logo at L01's size, or the hand-over shows a jump. The app's configuration still carries the framework's
  default launch colour, so the build changes it.
- **Two buttons depend on the platform.** "Open Tailscale" needs the app to be allowed to see whether the Tailscale
  app is installed, and "Internet settings" needs Android 10 or later. On iOS both are text, so the two platforms
  differ on two screens.
- **The address screen needs a layout that follows the keyboard.** The Continue bar sits on the keyboard, the app
  bar scrolls away at large text, and the field grows only into the room the keyboard leaves. A layout that ignores
  the keyboard breaks NFR-008.
- **The screen reader has one voice.** The app announces step changes, failures and passes itself, and the status
  line and the step list are not live regions, so a build that marks them live repeats every announcement.
- **Two frames are not the whole state.** W02 to W06 gain a Settings button once the app has connected, and several
  outcomes take a drawn frame's layout (T42 to T50). A review of the build checks these against the decisions, not
  against the drawings alone.
- **A late reply never counts.** A result counts only for the check that is current for the text in the field.
  That is what keeps an edit, Check again or Cancel check from being overtaken by an older reply (FR-063).
- **The landing adds about 400 ms on a start with no server configured,** and none on any other start.
- **The red main button has the least contrast on the screen,** at 4.84:1 against the 4.5:1 required. A lighter red
  would fail it.
- **What stays true:** nothing is sent before a choice; no credential is sent before a check passes; sign-in from
  the address screen opens only when the person continues; and every failure names its step, its causes and a next
  step.
- **Downstream to revalidate:**
  - The sign-in feature: the way back of T20, and the one-tap way to the connection (FR-067), which S01 only marks.
  - The later feature for connecting after the first run: the Settings button on W07, W02 to W06, and what it
    leads to.
  - The decision on checking a server: the readiness rule and the interim absence of repeats inside the 10 s
    (open question 4).
  - [adr-004](adr-004-multica-client.md): the check before sign-in departs from its repeats (PAR-002, PAR-003)
    and its wait limit (PAR-001), as decision 14 states. A revision of adr-004's limits does not change the check
    unless this record is revised with it.
  - The decision records on the server address, on checking a server, on transport security and on tailnet
    addresses, once written: each may change a frame here, and this record is then revised.
- **Checked on the drawings, not on a phone:**
  - Every frame in light and dark.
  - W01, W04, A01, A04, A04-B, A06 and A10 at 200% text, approximating Android's non-linear text scaling.
  - Contrast, measured from the colour values.
- **Not checked yet:**
  - Anything on a real phone.
  - TalkBack and VoiceOver: the reading orders and announcements are specified, not tested.
  - iOS, including its largest accessibility text sizes, which go beyond 200%.
  - The frames not drawn at 200% text.
  - Phones 320 dp wide, gesture navigation, and the motion and timings in the hand.
  - The hand-over from Android's launch screen.

## Open Questions

1. **The logo and the title "Multica" in the app.** The adopted frames show the Multica logo and the title
   "Multica" on the landing and in every app bar, as the owner asked. [adr-006](adr-006-clean-room-compatibility.md)
   decision 5 uses no upstream logo or other asset, decision 7 limits the use of the Multica name to describing
   where selectrica comes from, and the owner exception to both keeps the title and the logo in the README only.
   Until the owner extends that exception to the app, or the record is amended to allow it, decision 2, the logo
   bullet of decision 16 and the app bar of every frame are open, and the build uses neither the logo nor that
   title. **Fallback** while it is open: no landing, so W01 follows the phone's own launch screen (the alternative
   decision 2 rejects), and the app bar shows the text "Selectrica", the name the app is configured with, with no
   logo. The owner's decision on item 1 replaces both.
2. **The colours and the typeface.** Decision 16 takes its colours and the Noto Sans typeface of the drawings from
   the design, and two documents that would govern them are not yet accepted: the requirements for the shared
   design system and the accessibility that every first-release screen shares, and a proposed amendment to
   adr-006 that would let selectrica's colours, typeface and icons follow Multica's public site. Decision 16 stands
   as this screen's look until they are accepted; if either sets other values, decision 16 and the frames are
   revised.
3. **The accessibility shared by first-release screens.** Decision 17 meets prd-005's NFR-001 to NFR-009 and
   prd-003's NFR-003 to NFR-005. The shared requirements in item 2 are not yet accepted, and no decision here relies
   on them; if they set a stricter target, decision 17 is revised.
4. **The time limit of the check.** The 10 s of decision 14 is the design's, and nothing measured it. How the
   check spends it across its questions and redirects belongs to the decision on checking a server, not yet
   written, which may change it. Two interactions stay open with it:
   - **Readiness.** Decision 14 lets the check pass when only the readiness question is unanswered at 10 s, as
     FR-056 requires. Whether readiness is asked after health and configuration or beside them, and so how much of
     the 10 s it can have, is that decision's.
   - **Repeats.** [adr-004](adr-004-multica-client.md) gives each attempt of a repeat-safe request up to 9 s
     (PAR-002) and up to two repeats (PAR-003). Three questions asked one after another cannot each have that
     within 10 s. Decision 14 decides that the check repeats nothing; the decision on checking a server may
     revise that, and how the attempts share the 10 s, and this record follows it.
5. **The order of the other decision records.** The records on the server address, checking a server, transport
   security and tailnet addresses are not written. The frames show prd-005's outcomes for each, such as the
   one-tap fix of A13 and the tailnet cause of A11, and are revised if one of them changes what the screen shows.
   How redirects are followed, beyond what FR-055 requires (T47, T29), is the decision on checking a server's.
6. **The advice on which address to enter, with the keyboard up.** Decision 12 focuses the field on open, and the
   advice of FR-015 then scrolls partly out of view on the small phone. Whether that still counts as "beside the
   field" is for review on a phone. If it does not, decision 12's fallback applies: no focus on open.
7. **Showing the whole address while typing at large text.** Decision 12 lets the field grow only as far as the
   keyboard leaves room, so on the small phone at 200% text with the keyboard up a long address scrolls inside a
   one-line field. That meets NFR-008; NFR-005's whole text holds once the keyboard closes, when the field grows
   with no limit. While the person types at that size, part of a long address is out of view. The growing field was not
   drawn; whether that trade holds is for review on a phone.

The requirements for the agents screen, offline and on failure, are not yet accepted either. No decision here
depends on them: the welcome screen ends where sign-in opens.

## References

- [prd-005](prd-005-welcome-screen.md) - Source: The requirements every decision answers, by ID
- [prd-003](prd-003-server-connection.md) - Source: The failure kinds (FR-012), their next steps (FR-056), what a
  failure never shows (FR-013), and the accessibility qualities (NFR-003 to NFR-005) this screen reuses
- [adr-004](adr-004-multica-client.md) - Related: The wait limit, attempt limit and repeats for a request once
  signed in (PAR-001 to PAR-003), compared with the check's time limit in decision 14 and open question 4
- [adr-006](adr-006-clean-room-compatibility.md) - Constraint: Selectrica's design is its own (decision 5), the use
  of the Multica name (decision 7), and the owner exception for the README's title and logo (open question 1)
- [AGENTS.md](../../AGENTS.md#the-goal-the-experience-on-a-phone) - Source: The goal for the experience on a
  phone, against which each choice is argued
- [The adopted frames, storyboard and sequence](adr-013-welcome-screen/) - Source: The design this record decides
  on, as editable SVG
- Apple Human Interface Guidelines, accessed 2026-12-20 - Source: platform guidance on
  [launching](https://developer.apple.com/design/human-interface-guidelines/launching) (decision 2),
  [onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding) (decision 3),
  [virtual keyboards](https://developer.apple.com/design/human-interface-guidelines/virtual-keyboards) (decisions 9
  and 12) and [accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)
  (decision 17)
- Android developer documentation, accessed 2026-12-20 - Source: the
  [splash screen](https://developer.android.com/develop/ui/views/launch/splash-screen) (decision 2), the
  [internet connectivity settings panel](https://developer.android.com/reference/android/provider/Settings.Panel)
  (decision 10), [package visibility](https://developer.android.com/training/package-visibility) (decision 10) and
  [accessible touch targets](https://developer.android.com/guide/topics/ui/accessibility/apps) (decisions 3 and 17)
- The decision records on the server address, on checking a server, on transport security and on tailnet
  addresses, not yet written - Leads to: The rules behind the outcomes these screens show
