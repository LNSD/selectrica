---
name: "prd-011-automated-releases"
description: "Automated releases of selectrica: the maintainer tags a revision on the main branch and one checked, recoverable process publishes its release page, its update over the air and, where needed, its store build to internal testing, without publishing anything twice or losing the state on a phone that upgrades."
type: "prd"
status: "draft"
---

# Automated Releases

## Problem

selectrica ships one stable version per project, and its maintainer, the project owner, works alone. Today a
release would have to be put together by hand: choose the version, check that the revision is sound, write the
notes, create the tag and the release page, publish the update over the air and, when the phone needs a new
install, build it and upload it to the store. Any of those steps can be forgotten, done twice or done against
the wrong revision, and none of them has been done yet. The first release cannot be proven on a phone until they
have been.

The first release document fixes what the first release contains. It hands two things to this document: the
release process, and how an upgrade keeps the state on the phone. This document states what that process must
do, from the maintainer's intent to release a selected revision to a delivery the maintainer can verify. It
separates a release an installed app can take over the air from one that needs a new install, keeps local
builds possible, and makes sure that pull requests and ordinary merges publish nothing.

## Goals

- The maintainer releases a revision of the main branch by tagging it. After the one-time setup, nothing else
  is done by hand, except editing the notes if the maintainer chooses to.
- A release that fails a check, carries a conflicting version or stops part way publishes nothing wrong. It says
  what failed, and can be run again without publishing anything twice.
- The maintainer can rehearse a release and see what it would publish, with nothing published.
- A release that needs a new install puts its build on the store's internal testing track with no manual upload.
- After a release, the maintainer can read what was published and match it against what a phone runs.
- An upgrade, over the air or by a new build from the same delivery path, leaves the person signed in, on the
  same server and workspace, with the text they had typed.

## Non-Goals

- **Promotion beyond the store's internal testing track.** Wider distribution is the maintainer's decision. It
  is taken by hand outside the automated release, as the first release document also states.
- **When and how the installed app checks for, applies and announces an update.** That belongs to the app updates
  document, including where the upgrade notice leads. This document only makes sure that a release's new build is on
  the internal testing track, its store change committed, before the notice can appear (FR-032, FR-034). It does not
  make sure that testers can install the build by then. The store promises no time between committing a change and
  testers being able to install its build, so the notice can appear first. That is a known limit, and FR-032 asks
  the owner whether to accept it.
- **A release schedule.** Releases follow the owner's schedule. This document starts when a release starts, and
  decides nothing about when that is.
- **Releases from any branch other than main, and pre-releases.** The owner decided that a pre-release tag
  publishes no update. A test channel would be a feature of its own.
- **Changing the requirements of other documents.** This document restates the first release document's release
  and upgrade requirements under its own IDs and changes none of them.

## User Stories

### US-1: Release a revision by tagging it (P1)

As the maintainer, I want tagging a revision of the main branch with its version to be the whole release
action, so that shipping takes one deliberate step and cannot happen by accident.

**Independent test:** Put the next release's tag on a revision of the main branch whose app version matches it.
Separately, merge a change and push a pre-release tag.

```gherkin
Scenario: A compatible release is tagged
  Given a revision of the main branch whose app version is 0.0.2
  And installed builds that can run it
  When the maintainer puts the tag for 0.0.2 on that revision
  Then a release page for 0.0.2 exists with its notes
  And an update for 0.0.2 is published for the builds that can run it
  And the maintainer did nothing else by hand
```

```gherkin
Scenario: An ordinary merge
  Given an open pull request
  When it is merged to the main branch
  Then no tag, release page, update or store build is created
```

```gherkin
Scenario: A pre-release tag
  Given a revision of the main branch
  When a tag with a pre-release suffix is put on it
  Then no release page, update or store build is created
```

### US-2: Rehearse a release (P1)

As the maintainer, I want to rehearse the release of a selected revision, so that I see what would be
published, and what would stop it, before anything becomes public.

**Independent test:** Count the tags, release pages, updates and store releases, rehearse the release of a
selected revision, and count them again.

```gherkin
Scenario: A rehearsal that would succeed
  Given a selected revision of the main branch that passes every check
  When the maintainer rehearses its release
  Then the maintainer sees the version, the revision, the draft notes, whether installed builds can run it, and whether a store build would be uploaded
  And no tag, release page, update or store upload exists that did not exist before
```

```gherkin
Scenario: A rehearsal that would fail
  Given a selected revision whose app version is lower than the last released version
  When the maintainer rehearses its release
  Then the rehearsal names the version check as failed and says what to do next
  And nothing is published
```

### US-3: Be stopped by a failed check or a conflicting version (P1)

As the maintainer, I want a release that cannot be trusted to stop before it publishes anything that depends on
the failure, and to tell me why, so that a phone never receives a broken or mislabelled release.

**Independent test:** Tag each of these in turn: a revision whose required checks fail, a revision whose app
version differs from the tag, a version lower than the last released version, and a version already released
from another revision.

```gherkin
Scenario: A required check fails
  Given a tagged revision whose required checks fail
  When the release runs
  Then no release page, update or store build is published for it
  And the maintainer is told which check failed and what to do next
```

```gherkin
Scenario: The tag and the app version disagree
  Given a revision whose app version is 0.0.3
  When the maintainer tags it 0.0.4
  Then nothing is published for 0.0.4
  And the maintainer is told that the tag and the app version differ
```

```gherkin
Scenario: A version that is not new
  Given a last released version of 0.0.4
  When the maintainer tags a revision 0.0.3
  Then nothing is published for 0.0.3
  And the maintainer is told the version is not higher than the last released version
```

```gherkin
Scenario: A version already released from another revision
  Given 0.0.4 released from revision A
  And the tag for 0.0.4 since deleted
  When the maintainer tags revision B as 0.0.4
  Then nothing new is published for 0.0.4
  And the maintainer is told that 0.0.4 was released from revision A
```

### US-4: Deliver a new build to the store (P1)

As the maintainer, I want a release that needs a new install to put its build on the store's internal testing
track by itself, so that testers can install it without me uploading anything.

**Independent test:** Tag the first release and install it from the internal testing track on a phone with no
earlier build. Then tag a release that needs a new install, then one that does not, and make a store upload
fail.

```gherkin
Scenario: The first release
  Given the one-time setup is done and no release has been made
  When the maintainer tags the first release
  Then its build is on the internal testing track with no manual upload
  And installing it there on a phone with no earlier build gives the tagged release
```

```gherkin
Scenario: A release that needs a new install
  Given installed builds that cannot run the next release
  When the maintainer tags that release
  Then its build is on the internal testing track before its release page and its update are published
  And it is promoted no further than that track
```

```gherkin
Scenario: A release that needs no new build
  Given a release that installed builds can run and that uploads no store build
  When the release completes
  Then its update is published
  And its summary says no store build was needed, and why
```

```gherkin
Scenario: The store rejects the upload of a release that needs a new install
  Given a release that needs a new install
  When the store refuses its build
  Then no release page and no update are published for it
  And the maintainer is told the store upload failed, with the store's reason, and what to do next
```

### US-5: Finish a release that stopped part way (P1)

As the maintainer, I want to run a stopped release again and have it complete only what is missing, so that a
network failure or a cancelled run never leaves a release half published or published twice.

**Independent test:** Interrupt a release after each of its publication steps in turn, run it again each time,
and count what exists for that version.

```gherkin
Scenario: Interrupted after the release page
  Given a release that stopped after its release page was created and before its update was published
  When the maintainer runs it again on the same commit
  Then the update is published
  And there is one tag, one release page and one update for that version
```

```gherkin
Scenario: The store build is already there
  Given a release that stopped after its build reached the internal testing track
  When the maintainer runs it again on the same commit
  Then the store step reports the build as already delivered, not as a failure
  And there is at most one store release for that version
```

```gherkin
Scenario: Interrupted during the store upload
  Given a release whose store upload was cut off before it finished
  When the maintainer looks at the internal testing track
  Then no build of that version is on it
```

```gherkin
Scenario: Running again after a store upload was cut off
  Given a release whose store upload was cut off before it finished
  And the store still accepts the build number of that release
  When the maintainer runs it again on the same commit
  Then the build of that version is delivered once
```

### US-6: Verify a release on a phone (P2)

As the maintainer, I want to read what a release published and compare it with what a phone runs, so that I
know the right thing reached the testers.

**Independent test:** After a release, read its summary, then open the about screen on a phone that has taken
the release.

```gherkin
Scenario: Reading a completed release
  Given a completed release
  When the maintainer reads its summary
  Then it shows the revision, the tag, the compatibility identifier, the update identifier and the outcome of each delivery
  And it says whether a new install was needed
```

```gherkin
Scenario: Matching the phone
  Given an installed build that has taken the release over the air
  When the maintainer opens the about screen
  Then the release version and update identifier shown match the release summary
```

### US-7: Keep my place when the app is upgraded (P1)

As a member, I want an upgrade to leave me where I was, so that an update never costs me a sign-in or what I
typed.

**Independent test:** On a signed-in installed build with a workspace chosen, upgrade over the air, then install
the next build over it from the same delivery path, checking the state after each; repeat on a build that is not
yet signed in, with text typed on the first screen and on the sign-in screen.

```gherkin
Scenario: An update over the air
  Given a member signed in to a server, with a workspace chosen
  When an update over the air is applied to the installed app
  Then the member is still signed in
  And the app is on the same server and the same workspace
```

```gherkin
Scenario: A new build installed over the old one
  Given a member signed in to a server, with a workspace chosen
  When the next build from the same delivery path is installed over the installed app
  Then the member is still signed in
  And the app is on the same server and the same workspace
```

```gherkin
Scenario: An address typed on the first screen
  Given a person on the first screen who has typed a server address and not submitted it
  When the app is upgraded by either path, ended by the phone or swiped away, and opened again
  Then the first screen shows the address they typed
```

```gherkin
Scenario: An email typed on the sign-in screen
  Given a person on the sign-in screen who has typed an email, whether or not they asked for a code
  When the app is upgraded by either path, ended by the phone or swiped away, and opened again
  Then the sign-in screen shows the email they typed
```

### US-8: Build and install locally (P3)

As the maintainer, I want to build the app and install it on my own phone without the store or a release, so
that I can try a change before releasing it.

**Independent test:** Build and install locally, then count the tags, release pages, updates and store releases.

```gherkin
Scenario: A local build
  Given a revision on the maintainer's machine
  When the maintainer builds it and installs it on a phone
  Then the app runs that revision
  And no tag, release page, update or store build was created
```

## Requirements

Each requirement ends with its basis:

- An **owner decision** was settled by the product owner in their own words.
- A **product request** was asked for by the product owner and is not yet accepted.
- A **fact** is a published rule of the store or of the phone platform.
- A **proposal** is added by this document and awaits the owner.

Nothing here is accepted until the owner approves this document. FR-054 was withdrawn while drafting, and its
number is not reused.

**Restated from the first release document.** [prd-007](prd-007-first-release-agents.md) assigns its FR-050 to
FR-053 and FR-070 to FR-075 to this document. They are restated here word for word under the same numbers, with
the basis prd-007 gives, so that each number means the same requirement in both documents. Where this document
adds detail, the addition is a separate requirement with its own basis. Every other number in this document
belongs to it alone and has no counterpart in prd-007.

**The system** here is the release process that publishes selectrica and, for FR-050 to FR-053, the app on the
phone.

**Starting a release**

- **FR-001:** THE SYSTEM SHALL publish a release only for a version tag on a commit of the main branch, and
  SHALL publish nothing for a pull request, a merge or a pre-release tag [NEEDS CLARIFICATION: for the owner:
  does the tag rule also govern the release page and the store build? Proposed: yes.]. *(Basis: owner decision
  that a merge publishes nothing, and that only a semantic-version tag on the main branch without a pre-release
  suffix publishes an update over the air; the owner's decision covered the update over the air only, so
  applying the same rule to the release page and the store build is a proposal; product request for pull
  requests.)*
- **FR-002:** WHEN the maintainer puts a version tag on a commit of the main branch, THE SYSTEM SHALL start the
  release of that commit, and create its release page itself [NEEDS CLARIFICATION: trigger. Who creates the tag
  and the release page, and which event starts the release? Proposed: the maintainer creates the tag, the tag
  starts the release, and the process creates everything else. The alternative: the maintainer picks a revision
  and the process creates the tag.]. *(Basis: proposal.)*
- **FR-003:** THE SYSTEM SHALL ask for no approval once the tag is on the main branch, before any of its
  deliveries [NEEDS CLARIFICATION: approval gate, for the owner. Proposed: none. The tag is the approval, the
  rehearsal is a separate run chosen before tagging, and the internal testing track reaches only chosen testers.
  The alternative is one gate before the store upload.]. *(Basis: proposal.)*
- **FR-004:** IF any item of the one-time setup is missing when a release starts, THEN THE SYSTEM SHALL stop
  before publishing anything, and name the missing item. *(Basis: proposal.)*
- **FR-005:** Other than a well-formed pre-release tag, WHEN a version-like tag (see Key Entities) that is not a
  valid version tag is put on a commit of the main branch, such as a version with the wrong prefix, a missing
  part or an extra part, THE SYSTEM SHALL publish nothing for it, and tell the maintainer which check it failed
  and what to do next. A well-formed pre-release tag is a recognised non-release: it produces nothing, including
  no report [NEEDS CLARIFICATION: does a pre-release tag with the prefix form that FR-010's prefix question
  rejects, such as `v0.0.5-rc.1` or `0.0.5-rc.1`, count as well-formed, and so stay silent, or get a report?
  Pending that question.]. Any tag that is not version-like, such as a plain word, is ignored, with no report.
  *(Basis: proposal: the owner decided only that a pre-release tag publishes no update over the air, and not
  whether anyone is told; reporting version-like tags catches the mistakes a maintainer is likely to make, and
  keeping other tags quiet stops tags used for other purposes from looking like failed releases.)*

**Checks before publishing**

- **FR-010:** IF the tag is not a plain semantic version without a pre-release suffix, THEN THE SYSTEM SHALL publish
  nothing for it [NEEDS CLARIFICATION: tag format. Does the tag carry a leading `v`?] [NEEDS CLARIFICATION: for the
  owner, as under FR-001: does the rule also govern the release page and the store build?]. *(Basis: owner decision
  for semantic versions with no pre-release, for the update over the air; the owner's decision covered the update
  over the air only, so applying it to the release page and the store build is a proposal; open for the prefix.)*
- **FR-011:** IF the version of the tag differs from the app version recorded at the tagged commit, THEN THE
  SYSTEM SHALL publish nothing and say that the two differ. *(Basis: proposal.)*
- **FR-012:** IF the version of the tag is not higher than the last released version, THEN THE SYSTEM SHALL
  publish nothing and say so. This does not apply when the release is run again for the last released version on
  the commit it was released from, which FR-072 and FR-078 govern. *(Basis: proposal.)*
- **FR-013:** IF the release history shows that the version of the tag was already released from a different
  commit, THEN THE SYSTEM SHALL publish nothing new for that version and say which commit it was released from.
  *(Basis: proposal.)*
- **FR-014:** THE SYSTEM SHALL publish a release only after the required checks have passed on the tagged commit
  [NEEDS CLARIFICATION: required checks. Which of the project's existing checks are required: the test checks
  alone, or also the format, type, lint, dependency, commit-message and generated-code checks?]. *(Basis:
  proposal that a release waits for the test checks; open for the list.)*
- **FR-015:** THE SYSTEM SHALL give each release's store build a number that no one sets by hand and that a run
  of the same release again reuses [NEEDS CLARIFICATION: does the store accept a build number that skips numbers
  no build used? The proposal relies on it, because releases that upload nothing leave gaps.]. *(Basis:
  proposal; fact: the store refuses a build number it has already received, and each upload uses a store build
  number higher than any used before; the store accepts none above 2,100,000,000. That skipped values are accepted
  is only an inference from the store's wording, not a stated rule.)*
- **FR-016:** IF the required checks of FR-014 have no result on the tagged commit when the release starts, THEN
  THE SYSTEM SHALL publish nothing until they have one [NEEDS CLARIFICATION: wait for them, run them, or fail and
  say so?]. *(Basis: proposal.)*

**Release notes and the release page**

- **FR-020:** THE SYSTEM SHALL give every release one public release page that states its version, the commit it
  was made from, its notes, and, when it needs a new install, how to get the new build. *(Basis: proposal.)*
- **FR-021:** THE SYSTEM SHALL draft a release's notes from the subjects of the changes merged since the previous
  release. *(Basis: proposal.)*
- **FR-022:** THE SYSTEM SHALL let the maintainer edit a release's notes on its release page after publication,
  without publishing anything again. *(Basis: proposal.)*
- **FR-023:** THE SYSTEM SHALL label each update it publishes with the release's tag, the subject of the tagged
  change and its short revision identifier. *(Basis: product request.)*
- **FR-024:** WHEN a release uploads a store build, THE SYSTEM SHALL give it store release notes that state the
  version and where its release page is. *(Basis: proposal.)*

**Compatible releases, new installs and the order of deliveries**

- **FR-030:** THE SYSTEM SHALL determine for each release whether installed builds can run it over the air or it
  needs a new install, and report which [NEEDS CLARIFICATION: trial: does changing only the app version make a
  release need a new install? If it does, every release needs a new store build, which bears on FR-075.].
  *(Basis: product request.)*
- **FR-031:** WHEN a release needs a new install, THE SYSTEM SHALL produce its store build from the tagged
  revision and deliver it, with no step by the maintainer after the release starts [NEEDS CLARIFICATION: where
  the store build is made, for the owner. The earlier decision that builds are made locally was taken before the
  store was in scope. Proposed for the decision record: the release makes the build itself, in the same
  reproducible environment, so that no native release needs a maintainer step and every uploaded build can be
  traced to its tag.]. *(Basis: owner decision that the store upload is automated; open for where the build is
  made.)*
- **FR-032:** WHEN a release needs a new install, THE SYSTEM SHALL have its build on the internal testing track
  before it publishes the update that leads installed builds to the upgrade notice. Known limit: a build on the
  track may take from seconds to hours before testers can install it, so the notice can appear before the build
  installs [NEEDS CLARIFICATION: for the owner: accept that gap, or hold the update until the build has been seen
  installable, or until a fixed delay has passed? Accepting it publishes sooner and risks a notice that leads to
  no update yet. Holding it until the build is seen installable needs a way to observe that. A fixed delay is
  simple, but no delay the store documents is safe. No recommendation.]. *(Basis: proposal: the notice
  should not point to a build that is not yet on the track.)*
- **FR-033:** WHEN a release completes without uploading a store build, THE SYSTEM SHALL say in its summary that
  no store build was needed, and why. *(Basis: proposal.)*
- **FR-034:** WHEN a release needs a new install, THE SYSTEM SHALL deliver in this order: the store build on the
  internal testing track, then the release page, then the update. The release page and the update depend on the
  store build. *(Basis: proposal.)*
- **FR-035:** WHEN a release that installed builds can run also uploads a store build, THE SYSTEM SHALL deliver
  the release page, then the update, then the store build. The release page and the update do not depend on the
  store build, and a failed store upload is reported for a rerun to complete. *(Basis: proposal; applies only if
  FR-075 is answered so that such releases upload.)*
- **FR-036:** IF the store refuses a release's build number because an earlier upload that never reached the track
  used it, THEN THE SYSTEM SHALL stop the store step, say so, and say what to do next [NEEDS CLARIFICATION: can this
  happen at all, and what does the maintainer do then? Depends on the trials under FR-079.]. *(Basis: proposal.)*
- **FR-037:** WHEN a release puts a store build on the internal testing track, THE SYSTEM SHALL record in its
  summary the time the store confirmed the committed change, and the times the release page and the update were
  published. *(Basis: proposal.)*

**Local builds**

- **FR-040:** THE SYSTEM SHALL let the maintainer build the app and install it on a phone locally, with no store
  and no release. *(Basis: product request.)*
- **FR-041:** WHEN the maintainer builds the app locally, THE SYSTEM SHALL create no tag, release page, update or
  store upload. *(Basis: proposal.)*

**Upgrades keep the state on the phone**

- **FR-050:** WHEN an update over the air is applied to an installed app with a person signed in, THE SYSTEM SHALL
  keep the person signed in, on the same server and the same workspace. Restates prd-007 FR-050. *(Basis: owner
  decision.)*
- **FR-051:** WHEN a new build is installed over an installed app from the same delivery path, with a person
  signed in, THE SYSTEM SHALL keep the person signed in, on the same server and the same workspace. Restates
  prd-007 FR-051. *(Basis: owner decision; proposal for limiting it to the same delivery path, since the phone
  installs one build over another only when their signing matches.)*
- **FR-052:** WHEN the app is upgraded by either path of FR-050 and FR-051, THE SYSTEM SHALL keep a server address
  typed on the first screen and not submitted, and an email typed on the sign-in screen, whether or not a code
  was asked for it, and show each on its screen again. A sign-in code need not be kept; whether the sign-in screen
  offers to enter the code already sent is the sign-in document's. Restates prd-007 FR-052. *(Basis: owner
  decision that unsent text is kept; proposal for the screens and fields it covers.)*
- **FR-053:** WHEN the phone ends the app, or the person closes it by swiping it away, THE SYSTEM SHALL keep the
  text FR-052 names, and show it on its screen again when the app is opened. Restates prd-007 FR-053. *(Basis:
  proposal: installing a new build ends the running app, so FR-052 already needs the text kept across an end.)*

**Releasing**

- **FR-070:** THE SYSTEM SHALL let the maintainer rehearse the release of a selected revision, showing what it
  would publish, without creating a tag, a release, an update or a store upload. Restates prd-007 FR-070.
  *(Basis: product request.)*
- **FR-071:** WHEN a release completes, THE SYSTEM SHALL let the maintainer read its revision, its tag, and the
  outcome of each delivery: the update over the air and, where one was made, the store upload. Restates prd-007
  FR-071. *(Basis: product request.)*
- **FR-072:** IF a release stops after part of its publication, THEN THE SYSTEM SHALL let the maintainer run it
  again so that it completes the rest, leaving one tag, one release and one update for that release, and at most
  one store release. Restates prd-007 FR-072. *(Basis: product request.)*
- **FR-073:** THE SYSTEM SHALL deliver every build it uploads to the store to the store's internal testing track
  without a manual upload, and SHALL promote none beyond that track. Restates prd-007 FR-073. *(Basis: owner
  decision.)*
- **FR-074:** IF a release check, a version check or a store upload fails, THEN THE SYSTEM SHALL stop before
  publishing anything that depends on it, and tell the maintainer which step failed and what to do next.
  Restates prd-007 FR-074. *(Basis: product request.)*
- **FR-075:** THE SYSTEM SHALL upload a build to the store for the first release, which no phone has installed
  yet, and for a later release
  [NEEDS CLARIFICATION: G09, left to the release decision record: does every later release upload a build, or
  only one that needs a new install? No recommendation: uploading every release keeps the store build current at
  the cost of a store release each time; uploading only on a new install leaves the store build behind the updates
  over the air.].
  Restates prd-007 FR-075. *(Basis: owner decision that the automated release publishes to the store; proposal
  that the first release uploads, since there is no installed build to update.)*
- **FR-076:** WHEN the maintainer rehearses a release, THE SYSTEM SHALL run the checks a release runs, except any
  that needs an upload to the store, and show the version, the revision, the draft notes, whether installed
  builds can run it, whether a store build would be uploaded, and any check that would fail. *(Basis: proposal.)*
- **FR-077:** WHEN a release completes or stops, THE SYSTEM SHALL show in its summary the tag, the compatibility
  identifier, the update identifier where one was published, and whether a new install is needed. *(Basis:
  product request.)*
- **FR-078:** WHEN a release is run again for a version on the commit it was released from, THE SYSTEM SHALL find
  the tag, release page, update and store build that already exist for that version, report each as already
  delivered, and publish only what is missing. *(Basis: proposal.)*
- **FR-079:** IF a store upload is cut off before it completes, or completes but its store change is never
  committed, THEN THE SYSTEM SHALL leave no build of that version on the internal testing track [NEEDS
  CLARIFICATION: trials against a test app. Does a build that was uploaded but whose change was never committed use
  up its store build number? The answer may differ by the kind of build package uploaded. Does an uploaded build
  stay stored after its change is abandoned? How long does an uncommitted change last before it expires? The store's
  documentation gives no figure.]. *(Basis: proposal; fact: nothing uploaded changes the app in the store until its
  change is committed, an abandoned change leaves the app as it was, and an expired change can no longer be used.
  That an expired change also leaves the app as it was follows from the first and the last of these.)*

**Qualities**

- **NFR-001:** THE SYSTEM SHALL show no secret it uses, such as a store credential, a signing key or an access
  token, in a rehearsal, a release summary, release notes or any output a person other than the maintainer can
  read. *(Basis: proposal.)*

## Edge Cases

- **The tag is moved or deleted after a release.** The release page, update and store build already published
  stay as they were, and so does the release history. Tagging the same version again on the same commit is a run
  of that release again (FR-078). Tagging it on another commit meets FR-013.
- **A lower version tagged after a higher one.** A version counts as released as soon as any of its deliveries
  is published, even if its release stopped part way (see Key Entities). A lower version tagged afterwards
  publishes nothing under FR-012, and the higher one is finished by running it again.
- **A release that needs a new install, with the store upload failing.** By FR-034 and FR-074, neither the
  release page nor the update is published. No installed build is shown a notice that leads nowhere, and no page
  points to a build that does not exist.
- **A compatible release whose store upload fails.** By FR-035, the release page and the update are already
  published, and the release is finished by running it again.
- **A build on the track but not yet installable.** After the store commits the change, it may take from seconds
  to hours before testers can install the build. Under FR-032 and FR-034 the update can therefore be published,
  and the notice shown, before the build can be installed. This is the known limit of FR-032. Whether to accept
  it is the owner's question, and how long the gap lasts is a trial.
- **An upload that succeeded, with the commit cut off.** The build is not on the track, so by FR-034 neither the
  release page nor the update is published. A rerun completes the store step, by committing the stored build or by
  uploading it again, subject to the trials under FR-079 and to FR-036.
- **A store build already on the track from an earlier run.** The store refuses the same build number a second
  time, so by FR-078 a rerun reports it as delivered rather than failing.
- **Uninstalling and installing again.** The phone does not keep the stored credential across an uninstall, so
  this is a first install, not an upgrade.
- **A move between a local build and the store build.** The phone installs one build over another only if their
  signing certificates match. If the store holds the key every store build is signed with, a local build cannot
  carry it, so the move is a first install and FR-051 does not apply. Supplying that key to the store instead
  would let local builds match, but it puts the key every phone trusts on the maintainer's machine
  [NEEDS CLARIFICATION: signing, for the decision record. Until it is settled, such a move counts as a first
  install.].
- **More than the store's internal tester limit.** The internal testing track admits up to 100 chosen testers.
  Reaching more means promotion, which is outside the automated release.

## Key Entities

- **Release:** one version of selectrica, made from one tagged commit of the main branch: its release page, its
  update over the air and, where one is uploaded, its store build.
- **Version tag:** a plain semantic version, without a pre-release suffix, on a commit of the main branch. It
  names the release.
- **Version-like tag:** a whole tag that consists of an optional leading `v`, then two or more numbers separated
  by dots, then optionally a pre-release suffix, and nothing else. A pre-release suffix is a hyphen followed by
  its label, such as `-rc.1`. Text before the version other than that `v`, or anything after the numbers other
  than a pre-release suffix, makes the tag not version-like. *(Proposal.)* Build metadata after a `+`, as in
  `0.0.5+build`, is such trailing text, so the tag is not version-like and is ignored like a plain word, with no
  report. *(Proposal.)* A single number, such as `2026`, has no dot, so it is not version-like and is ignored,
  with no report. *(Proposal.)* So `0.0.5`, `v0.0.5`, `0.0`, `0.0.5.1` and `0.0.5-rc.1` are version-like, and
  `0.0.5.1`, with an extra part, gets a report under FR-005. `release-0.0.5`, `0.0.x`, `0.0.5+build` and `2026`
  are not version-like and are ignored like a plain word. Used only by FR-005 to decide which tags get a report.
- **App version:** the version recorded in the app at a commit; it must equal the tag's (FR-011).
- **Release history:** what records past releases: the release pages published, each stating its version and its
  commit (FR-020), and the updates published, each labelled with its tag and revision (FR-023). It stays when a
  tag is moved or deleted.
- **Last released version:** the highest version in the release history with at least one delivery published,
  whether or not its release completed.
- **Store build number:** the number the store uses to order builds (the store's own name for it is "version code")
  (FR-015). Each upload uses one higher than any used before, and the store accepts none above 2,100,000,000; an app
  that reaches that limit can upload no more builds.
- **Store change:** a set of changes to the app in the store, such as an uploaded build and its place on a
  track. Nothing in it changes the app in the store until the change is committed. An abandoned change leaves the
  app as it was. An expired change can no longer be used, so, since it was never committed, it leaves the app as
  it was too.
- **On the internal testing track:** the store has confirmed that it committed the change that places the build
  on the internal testing track. A build that was uploaded, or placed on the track in a change not yet
  committed, is not on the track. A committed change can still take hours to take effect, and the store promises
  no time at which testers can install the build. When they can is a trial.
- **Compatibility identifier:** the value that says which installed builds can run an update over the air. It is
  computed from the build, not chosen, and need not equal the version.
- **Release page:** the public page of one release, with its version, commit, notes and how to get a new build.
- **Rehearsal:** a run of the release that shows what it would publish and publishes nothing.
- **Release summary:** what the maintainer reads after a release completes or stops (FR-071, FR-077).
- **Delivery path:** where an installed build comes from, defined by its signing identity. A store build over a
  store build is one path. A local build over a local build signed with the same key is another.
- **Identity of a delivery on a rerun:** the tag and release page are found by the tag name and the commit the
  release history records. The update is found by the tag and short revision identifier it is labelled with
  (FR-023), for its compatibility identifier. The store build is found by its store build number.
- **One-time setup:** what the maintainer does by hand once, before the first release:
  - create the store developer account and pay its one-time fee
    [NEEDS CLARIFICATION: developer account type, personal or organisation];
  - choose the app's permanent package name and create the app in the store
    [NEEDS CLARIFICATION: permanent package name];
  - enrol the app in the store's app signing, and create the upload key;
  - give the release a store credential that can upload to the app, and keep it where the release can read it.
    The store recommends a service account, invited to the store developer account with the rights the release
    needs; it also allows a client authorised by a person who uses the store's console
    [NEEDS CLARIFICATION: which of the two the release uses, and in what form its key is kept; the store does not
    state the form of the key.];
  - create the project for updates over the air and keep its access token the same way;
  - create the internal tester list;
  - upload one setup build by hand, if the store needs one before automated uploads work
    [NEEDS CLARIFICATION: trial: the store's API documentation says one build must go up through the store's
    console before the API works; a third-party guide to first submissions says the first automated submission
    works without one].
    A setup build is not a release, and no release's build is uploaded by hand.

## Success Criteria

- **SC-001:** Tagging a compatible release on the main branch produces one release page and one update for that
  version, with no other maintainer action.
- **SC-002:** A merge to the main branch, a pull request and a pre-release tag each produce no tag, release page,
  update or store build (extends prd-007 SC-008).
- **SC-003:** After a rehearsal, the number of tags, release pages, updates and store releases is the same as
  before it. The rehearsal showed the version, the revision, the draft notes, whether a new install is needed
  and whether a store build would be uploaded (extends prd-007 SC-005).
- **SC-004:** Each of these releases publishes nothing that depends on the failure, names the failed check, and
  says what to do next (extends prd-007 SC-022):
  - one tagged with a failing required check;
  - one whose tag differs from the app version;
  - one whose tag is a version with a missing part, such as `0.0`, which is malformed however the prefix
    question of FR-010 is answered;
  - one whose tag has the prefix form that FR-010's prefix question rejects, `v0.0.5` or `0.0.5` (pending that
    question);
  - one with a version not higher than the last released version;
  - one with a version already released from another commit, after its tag was deleted.
- **SC-005:** A release is interrupted after each of its publication steps in turn and then run again on the same
  commit. It ends with exactly one tag, one release page and one update for that version, and at most one store
  release (extends prd-007 SC-006).
- **SC-006:** After the first release, its build is on the store's internal testing track with no manual upload,
  and installing it there on a phone with no earlier build gives the release that was tagged (extends prd-007
  SC-024).
- **SC-007:** For a release that needs a new install, the times recorded in its summary (FR-037) show that the store
  confirmed the committed change placing the build on the internal testing track before the release page and the
  update were published. How long the build then takes to become installable by a tester is a trial, not part of
  this criterion.
- **SC-008:** For a release that needs a new install, a store upload made to fail publishes no release page and
  no update. The summary names the store step, gives the store's reason and says what to do next.
- **SC-009:** A rerun of a release whose build is already on the internal testing track reports the store step as
  already delivered, and the track holds one build of that version.
- **SC-010:** After a release, the revision, tag, compatibility identifier, update identifier and delivery
  outcomes the maintainer reads match the tag on the main branch and the published update. Where a build was
  uploaded, they also match the build on the internal testing track, which is promoted no further (extends
  prd-007 SC-017).
- **SC-011:** On a phone that has taken a compatible release over the air, the release version and update
  identifier on the about screen match the release summary.
- **SC-012:** In each of two upgrade checks, one over the air and one by a new build from the same delivery path,
  a signed-in tester with a workspace chosen finds the same session, server and workspace after the upgrade (as
  prd-007 SC-004).
- **SC-013:** In each of the two upgrade paths, a server address typed on the first screen and not submitted, and
  an email typed on the sign-in screen, with or without a code asked, are shown on their screens again after the
  upgrade (as prd-007 SC-013).
- **SC-014:** A build installed locally runs on a phone, and building it leaves the number of tags, release pages,
  updates and store releases unchanged.
- **SC-015:** The output of three runs is searched for each store credential, signing key and access token the
  release uses: a rehearsal, a completed release and a release made to fail at the store upload. None is found
  in any rehearsal output, release summary or release note.
- **SC-016:** After the phone ends the app, and after the tester swipes it away, the text of SC-013 is shown on
  its screen again when the app is opened (as prd-007 SC-014).
- **SC-017:** The new-build check of SC-012 passes for a store build installed over a store build, and for a local
  build installed over a local build signed with the same key.
- **SC-018:** A release started with one item of the one-time setup removed publishes nothing and names that item.
- **SC-019:** The release page of a release that needs a new install states its version, its commit, its notes
  and how to get the new build. The release page of a compatible release states its version, its commit and its
  notes.
- **SC-020:** The draft notes of a release list the subject of every change merged since the previous release,
  and of no other change.
- **SC-021:** After the maintainer edits a published release's notes, the release page shows the edit, and the
  number of tags, updates and store releases is unchanged.
- **SC-022:** Every store build a release uploads has store release notes that state its version and where its
  release page is.
- **SC-023:** The summary of a release that uploaded no store build says that none was needed, and why.
- **SC-024:** After a store upload is cut off, or the upload succeeds and its change is never committed, the
  internal testing track holds no build of that version.
- **SC-025:** A release started before its required checks have a result on the tagged commit publishes nothing
  until they have one. Whether it waits, runs them or fails is the open question of FR-016, and this criterion
  holds for each answer.
- **SC-026:** Every update a release publishes carries a label the maintainer can read, with the release's tag, the
  subject of the tagged change and its short revision identifier, and each matches the tagged commit.
- **SC-027:** A well-formed pre-release tag and a tag that is a plain word, each put on a commit of the main
  branch, produce no tag, release page, update or store build, and no report to the maintainer.

## Assumptions

- The maintainer is the only person who releases. Every need in the maintainer's journey here is a request. No
  release has been run yet, so none of them is an observed outcome.
- The one-time setup listed under Key Entities is done before the first release. The package name becomes
  permanent at the first build uploaded, the setup build included, so it is decided before setup, not before the
  first release.
- The app updates requirements will no longer exclude delivery through the store, since the owner decided on
  2026-12-19 that the automated release includes it.
- The testers on the internal testing track can install a later store build over one they installed from that
  track. This follows from the store's signing rules, but no one has tried it on a phone.

## Open Questions

- **FR-001, FR-010, for the owner:** The owner's rule (a semantic-version tag on the main branch, no
  pre-release) was decided for the update over the air only. Does it also govern the release page and the store
  build? Proposed: yes, so that one tag rule covers every delivery of a release.
- **FR-002:** Trigger. Who creates the tag and the release page, and which event starts the release? Proposed:
  the maintainer creates the tag, and the tag starts the release.
- **FR-003:** Approval gate, for the owner. Is any approval needed after the tag, for example before the store
  upload? Proposed: none.
- **FR-031:** Where the store build is made, for the owner. Proposed: the release makes it itself, in the same
  reproducible environment the maintainer uses locally.
- **Upgrade notice target, for the owner, decided in the app updates document:** what the upgrade notice opens on
  a store install. Proposed there: the app's store page, where the person taps to update, rather than the
  internal-test opt-in link. This document requires only that the release page and the store build exist first
  (FR-020, FR-032, FR-034). Whether that target works before the app shows as Published is the open question that
  follows. Nothing here claims it does.
- **Store page before publication, linked to the upgrade notice target:** Can an internal tester open the app's
  store page or the internal-test opt-in link while the app has only an internal testing release and does not yet
  show as Published? The store's documentation does not say. A trial against a test app will tell.
- **Status of prd-007, for the owner:** prd-007 is merged and its status is still draft. Did the merge accept its
  product requests and proposals, including those restated here as FR-050 to FR-053 and FR-070 to FR-075?
  Proposed: no. Its owner decisions stand, and approving this document accepts the restated items, with no
  separate round.
- **FR-010:** Does the version tag carry a leading `v`?
- **FR-005, pending FR-010:** Does a pre-release tag with the prefix form the prefix question rejects count as
  well-formed, and so stay silent, or does it get a report?
- **FR-014:** Which of the project's existing checks must pass before a release publishes?
- **FR-015:** Does the store accept a build number that skips numbers no build used?
- **FR-016:** If the required checks have no result on the tagged commit, does the release wait for them, run
  them, or fail?
- **Trial, FR-036 and FR-079:** Does a build use up its store build number when it never reaches the track?
  This covers two cases: an upload cut off before it completes, and an upload that completes but whose store
  change is never committed, because it was abandoned or expired. The answer may differ by the kind of build
  package uploaded. If the number is used up, what does the maintainer do?
- **Trial, FR-079:** How long does an uncommitted store change last before it expires? The store's
  documentation gives no figure.
- **Trial, FR-079:** Does an uploaded build stay stored after its change is abandoned?
- **FR-075:** G09. Does every later release upload a store build, or only one that needs a new install?
- **Trial, FR-030 and FR-075:** Does changing only the app version make a release need a new install? If it does,
  every release needs a new store build.
- **Trial, one-time setup:** Must the first build be uploaded through the store's console by hand before
  automated uploads work? The store's API documentation says yes; a third-party guide to first submissions says
  the first automated submission works without one.
- **One-time setup:** Which store credential does the release use: a service account invited to the store
  developer account, which the store recommends, or a client authorised by a person who uses the store's
  console, which it also allows? In what form is its key kept? The store does not say.
- **One-time setup:** Is the store developer account personal or an organisation's?
- **One-time setup:** What is the app's permanent package name?
- **FR-032, for the owner:** Accept the gap between a build being on the track and testers being able to
  install it, or hold the update until the build has been seen installable or a fixed delay has passed? No
  recommendation.
- **Trial, SC-007:** Does the store's console or its documented interface show when a committed change was
  made, so that the time recorded under FR-037 can be checked against the store? Until this is known, SC-007
  relies on the release's own recorded times.
- **Trial, install timing (FR-032, FR-034, SC-006, SC-007):** How long after the store commits the change that
  places a build on the internal testing track can a tester install it? The store's documentation gives figures
  from seconds to several hours and promises none.
- **Edge Cases, signing:** Is the app signing key the store's own, so that a move between a local build and a
  store build is always a first install? For the decision record.

## References

- [prd-007](prd-007-first-release-agents.md) - Source: The first release, whose release and upgrade
  requirements FR-050 to FR-053 and FR-070 to FR-075 this document restates and details
- The requirements for app updates - Related: When the installed app checks for, applies and announces an update,
  and where the upgrade notice leads
