---
name: "adr-015-design-system"
description: "The proposed shared design system every first-release screen is built from: colour values for each theme-role member in light, dark and higher contrast with their sources and derivations, Inter's text styles, a 4-point spacing scale and 48-point targets, the Lucide icon set, focus, motion and the states of every control and display element, drawn as component examples and storyboards of success, interruption and recovery."
type: "adr"
status: "proposed"
---

# The Shared Design System

## Context

prd-010 sets the rules that every first-release screen is built from: theme roles, contrast, touch targets, spacing, text scaling, focus, motion, and the control kinds with their states. It leaves five things to the design:

- which colour value fills each theme-role member, with a recorded source and derivation (FR-002, FR-052);
- the sizes and weights of the text styles (FR-009);
- the spacing base unit and its steps (FR-007);
- the open-licence icon set and its licence (FR-038);
- a catalogue in which every control, display element and state can be checked (Assumptions).

This record proposes all five. It draws them as component examples and as storyboards of success, interruption and recovery, with large text and assistive technology.

Forces:

- **The experience on a phone** (AGENTS.md). The person has one hand, a few seconds and an unreliable connection. A tap answers at once. Content already loaded stays readable. Every failure says what to do next.
- **The owner's decisions of 2026-12-20**, recorded in prd-010:
  - colours mostly aligned with Multica's public website, taken from the palette under Key Entities;
  - Inter as the typeface;
  - icons that match Multica's only if they are open-licence, so an open-licence set is used;
  - the selectrica red `#f43c29`, from the project's logo, as the accent.
- **The welcome-screen design record (adr-013, `proposed`).** The owner accepted its drawings on 2026-12-20. They show a white page in light, one red main action, and a neutral focus outline, so that focus never reads as an error. Errors always carry an icon and words. Its decision 16 set colours and a typeface before prd-010 existed. Its open question 2 provides for revising decision 16 when prd-010 sets other values.
- **Measured failures in the palette, in light:** warning on surface 2.25:1, ring on surface 2.62:1, and the input outline 1.27:1. The red measures 3.80:1 on white, and 1.28:1 against the website's destructive red.

**Source boundary.** Colours come from three places:

- the palette in prd-010 Key Entities, read on 2026-12-20 from the two stylesheets `https://multica.ai/` links, with the rule set named for each value. On 2026-12-21 the home page still linked the same two stylesheet files, and each of the palette's 24 rows matched the declaration in the rule set it names. Their SHA-256 digests on that date, `21f06fed…a7500e2562` (`1ij0i-kko448m.css`) and `51cb7c76…dc42e36eb` (`3-dd4sf3mjqpv.css`), are the comparison point for any later read;
- the red in `docs/assets/logo-square.svg`;
- values derived from those by decision 2's rules.

Whether a stylesheet the home page shares with pages of the web app still meets adr-006 is a reading of adr-006 for its owner; this record does not decide it, and takes no value from a web-app page.

The typeface file comes from Inter's own project. The icons come from one open-licence set. No Multica logo, screenshot, copy text, font file or icon drawing is used. The glyphs in the HTML example are Unicode placeholders.

## Decision

### Colour

**1. Each theme-role member takes the values below and is measured on its "shown on" set** (DEC-DS-01; FR-001, FR-002, FR-003, FR-005, FR-006, FR-052).

How to read the table:

- Light values come from `:root`, or from `.landing-light` where the two differ. Dark values come from `.dark`, declared and not seen on screen.
- "HC" marks the value used while increased contrast is on (FR-006). "Derived" marks a value from decision 2.
- **Shown on** is the set of surface members the member can be drawn on or next to: **B** background, **R** raised surface, **F** field fill, **P** pressed, **S** selected. Each contrast check for the member runs over that set (CHK-DS-02).

| Role · member | Shown on | Light | Light HC | Dark | Dark HC | Source |
|---|---|---|---|---|---|---|
| Surface · background | — | `#ffffff` | `#ffffff` | `#101013` | `#101013` | L `--background` `.landing-light`; D `--page-canvas` `.dark` |
| Surface · raised surface | — | `#ffffff` | `#ffffff` | `#212124` | `#212124` | `--surface-raised` |
| Surface · field fill | — | `#ffffff` | `#ffffff` | `#17171a` | `#17171a` | `--surface` |
| Surface · scrim | over content | `#0000002e` | `#0000002e` | `#0000008c` | `#0000008c` | `--backdrop-scrim` |
| Surface · pressed *(proposed member, G-01)* | — | `#f4f4f5` | `#f4f4f5` | `#2a2a2d` | `#2a2a2d` | `--surface-hover` |
| Surface · selected *(proposed member, G-01)* | — | `#eeeef0` | `#eeeef0` | `#2f2f33` | `#2f2f33` | `--surface-selected` |
| Text · primary | B R F P S | `#09090b` | `#09090b` | `#fafafa` | `#fafafa` | `--foreground` |
| Text · secondary | B R F P S | `#64636e` | `#4f4e57` derived | `#9f9fa9` | `#bcbcc3` derived | `--muted-foreground` |
| Text · disabled | B R F P S | `#64636e` | `#4f4e57` derived | `#9f9fa9` | `#bcbcc3` derived | `--muted-foreground` (decision 9) |
| Text · on-accent | accent, accent pressed (large text only, FR-005) | `#ffffff` | `#ffffff` | `#ffffff` | `#09090b` | `--surface` `:root`; DH `--foreground` `:root`. Not used by 0.0.1: no text is drawn on the accent (G-02) |
| Text · on-status | status fills; none drawn in 0.0.1 | `#ffffff` | `#ffffff` | `#09090b` | `#09090b` | `--surface` / `--foreground` `:root`; open (G-11) |
| Divider · separator | B R (decorative) | `#e4e4e7` | `#e4e4e7` | `#ffffff0f` | `#ffffff0f` | `--border`; HC equals default |
| Divider · control outline | B R F P S | `#89898b` derived | `#6b6b6d` derived | `#79797a` derived | `#979798` derived | `--input`, adjusted |
| Primary · fill *(proposed member, G-02)* | B R | `#18181b` | `#18181b` | `#e4e4e7` | `#e4e4e7` | `--primary`, L `:root`, D `.dark`; HC equals default (G-07) |
| Primary · pressed *(proposed member, G-02)* | B R | `#161618` derived | `#161618` derived | `#e7e7e9` derived | `#e7e7e9` derived | `--primary`; HC equals default (G-07) |
| Primary · label *(proposed member, G-02)* | primary fill, primary pressed | `#fafafa` | `#fafafa` | `#18181b` | `#18181b` | `--primary-foreground`, L `:root`, D `.dark`; HC equals default (G-07) |
| Accent · accent | S, P; the brand mark | `#f43c29` | `#cb3222` derived | `#f43c29` | `#f7695a` derived | The logo's red |
| Accent · accent pressed | B R | `#dc3625` derived | `#b72d1f` derived | `#dc3625` derived | `#f8786b` derived | The logo's red. Not used by 0.0.1: the accent fills no control (G-02) |
| Accent · accent text | B R F P S (no 0.0.1 use) | `#cb3222` derived | `#952519` derived | `#f7695a` derived | `#faa79f` derived | The logo's red |
| Accent · focus | B R F P S | `#71717b` (REPLACE) | `#6b6b75` derived | `#9f9fa9` | `#9f9fa9` | L `--ring` `.dark`; LH from it; D `--muted-foreground` `.dark` |
| Status · working; step running | B R F P S | `#0074c9` | `#006ebf` derived | `#0f92f7` | `#229bf8` derived | `--info` |
| Status · idle; step passed | B R F P S | `#1c882d` | `#1a7d29` derived | `#4aa651` | `#4fa956` derived | `--success` |
| Status · failed; step failed; message error | B R F P S | `#e40014` | `#db0013` derived | `#ff6568` | `#ff6568` | `--destructive` (hex declaration) |
| Status · blocked; step not encrypted; message warning | B R F P S | `#ad8200` derived | `#8a6700` derived | `#c99500` | `#c99500` | `--warning`, adjusted in light |
| Status · offline; unknown; step waiting; step not run | B R F P S | `#64636e` | `#64636e` | `#9f9fa9` | `#9f9fa9` | `--muted-foreground` |

Notes on the table:

- Members that share a value are told apart by word and symbol (decision 3). Each stays a separate member.
- **Where the accent is used.** The selectrica red is drawn in two places only: the brand mark, which is the logo's own artwork, and the selected row's `check` (decision 8). On the selected fill it measures 3.28:1 in L and 3.51:1 in D, against the 3:1 non-text target, and 4.51 in LH and 4.52 in DH, against 4.5:1. A selected row can also be pressed, so the check is measured on the pressed fill too: 3.46 in L, 3.76 in D, 4.75 in LH and 4.85 in DH. The brand mark is the project's logo artwork, which FR-001 exempts from the theme roles, so it has no contrast target and CHK-DS-02 measures only the check. The accent fills no control, draws no text, and is not the primary button's fill in either theme. On-accent and accent pressed keep values under FR-002 and FR-006, measured above and in decision 2, but are not used by 0.0.1. The focus member, listed under the accent role in prd-010, stays neutral (decision 11).
- **Pressed outline (G-10, proposal).** The 2-unit inner outline of the pressed state uses existing members: text primary on the pressed and selected fills (at least 12.77:1), and the primary label on the primary pressed fill (17.31:1 in L and LH, 14.35 in D and DH). No other member is needed.
- **Placement (layout choice).** The primary button sits only on B or R, never on a row fill or a field. This is a layout choice, not a contrast need: the primary fill measures at least 15.29:1 in L and 10.51:1 in D on every surface member.
- Under HC, the surfaces and the separator keep their default values (G-07, open). The separator is decorative, has no minimum, and is the determinate bar's track (decision 8b). Both readings depend on G-07.
- Translucent values (the scrim and the dark separator) are used as declared, and are measured over the surface beneath them.
- **Website variables not used by 0.0.1.** No member takes `--brand-foreground`, `--sidebar` or `--sidebar-accent`, whose dark declarations (`#fafafa`, `#17171a`, `#2a2a2d`) prd-010 does not record, nor the `:root` declarations of `--background`, `--card` and `--popover`, which alias `--page-canvas`, `--surface` and `--surface-raised`. The light background takes `--background` from `.landing-light`, as the table states. A member that later takes one of these takes its dark value derived under FR-052.

**2. Values are derived by three named rules, and every derivation is recorded** (DEC-DS-02; FR-052, NFR-002 to NFR-004, FR-053, FR-006).

- **Arithmetic.** Each channel is an 8-bit integer. A mixed channel is `s × (100 − p)/100 + e × p/100`, rounded half up to the nearest integer, that is `floor(x + 0.5)`. Contrast is prd-010's contrast ratio, compared unrounded against its target.
- **MIX(source, end, target, set).** `end` is `#000000` in light and `#ffffff` in dark. Take the smallest whole p, from 0, at which the result meets `target` against every surface in the member's shown-on set.
- **REPLACE(source → palette value).** Use another palette value that meets the target on the set, in place of a mix. Used once, for Focus L, so that the value is a palette value under FR-002, not a derived one.
- **PRESS(fill, label).** Mix the fill 10%, fixed, toward the end away from its label colour: toward black under a white label, toward white under a black one. Then check the label and the shown-on set.
- **Targets, default:** 4.5:1 text, 3:1 large text, 3:1 non-text.
- **Targets, HC (proposal):** 7:1 text, **4.5:1 large text**, 4.5:1 non-text. These are WCAG's AAA text levels, with non-text raised to the AA text level.

| Member, mode | Rule | Source | End | p | Target · set | Result | Worst after |
|---|---|---|---|---|---|---|---|
| Control outline, L | MIX | `#e4e4e7` (`--input`) | black | 40 | 3 · BRFPS | `#89898b` | 3.01 (S) |
| Control outline, D | MIX | `#3a3a3c` = `--input` `#ffffff26` over `--surface` `#17171a` | white | 32 | 3 · BRFPS | `#79797a` | 3.07 (S) |
| Control outline, LH | MIX | `#e4e4e7` | black | 53 | 4.5 · BRFPS | `#6b6b6d` | 4.59 (S) |
| Control outline, DH | MIX | `#3a3a3c` | white | 47 | 4.5 · BRFPS | `#979798` | 4.57 (S) |
| Warning, L | MIX | `#dba400` | black | 21 | 3 · BRFPS | `#ad8200` | 3.04 (S) |
| Warning, LH | MIX | `#dba400` | black | 37 | 4.5 · BRFPS | `#8a6700` | 4.51 (S) |
| Focus, L | REPLACE | `#9f9fa9` (`--ring` `:root`) → `#71717b` (`--ring` `.dark`) | — | — | 3 · BRFPS | `#71717b` | 4.17 (S). MIX alternative: p = 15, `#878790`, 3.07 |
| Focus, LH | MIX | `#71717b` | black | 5 | 4.5 · BRFPS | `#6b6b75` | 4.55 (S) |
| Accent text, L | MIX | `#f43c29` | black | 17 | 4.5 · BRFPS | `#cb3222` | 4.51 (S) |
| Accent text, LH | MIX | `#f43c29` | black | 39 | 7 · BRFPS | `#952519` | 7.09 (S) |
| Accent text, D | MIX | `#f43c29` | white | 23 | 4.5 · BRFPS | `#f7695a` | 4.52 (S) |
| Accent text, DH | MIX | `#f43c29` | white | 55 | 7 · BRFPS | `#faa79f` | 7.04 (S) |
| Accent, LH | MIX | `#f43c29` | black | 17 | 4.5 · S | `#cb3222` | 4.51 (S) |
| Accent, DH | MIX | `#f43c29` | white | 23 | 4.5 · S | `#f7695a` | 4.52 (S) |
| Accent pressed, L | PRESS | `#f43c29`, white label | black | 10 | label 3 (large); 3 · BR | `#dc3625` | label 4.57; 4.57 (B, R) |
| Accent pressed, LH | PRESS | `#cb3222`, white label | black | 10 | label 4.5 (large); 4.5 · BR | `#b72d1f` | label 6.16; 6.16 (B, R) |
| Accent pressed, D | PRESS | `#f43c29`, white label | black | 10 | label 3 (large); 3 · BR | `#dc3625` | label 4.57; 3.52 (R) |
| Accent pressed, DH | PRESS | `#f7695a`, `#09090b` label | white | 10 | label 4.5 (large); 4.5 · BR | `#f8786b` (blue channel 106.5 → 107) | label 7.48; 6.03 (R) |
| Primary pressed, L and LH | PRESS | `#18181b`, `#fafafa` label | black | 10 | label 4.5; 4.5 · BR | `#161618` | label 17.31; 18.07 (B, R) |
| Primary pressed, D and DH | PRESS | `#e4e4e7`, `#18181b` label | white | 10 | label 4.5; 4.5 · BR | `#e7e7e9` | label 14.35; 13.00 (R) |
| Text secondary and disabled, LH | MIX | `#64636e` | black | 21 | 7 · BRFPS | `#4f4e57` | 7.08 (S) |
| Text secondary and disabled, DH | MIX | `#9f9fa9` | white | 30 | 7 · BRFPS | `#bcbcc3` | 7.06 (S) |
| Working, LH / DH | MIX | `#0074c9` / `#0f92f7` | black / white | 5 / 8 | 4.5 · BRFPS | `#006ebf` / `#229bf8` | 4.55 / 4.51 (S) |
| Idle, LH / DH | MIX | `#1c882d` / `#4aa651` | black / white | 8 / 3 | 4.5 · BRFPS | `#1a7d29` / `#4fa956` | 4.52 / 4.53 (S) |
| Failed, LH | MIX | `#e40014` | black | 4 | 4.5 · BRFPS | `#db0013` | 4.51 (S) |

Every value not in this table meets its target on its set at p = 0 and is used unchanged. Examples: the accent measures 3.28 (L) and 3.51 (D) on S, the primary fill and label meet the HC targets unchanged in both themes, and dark failed, warning and focus already meet the HC targets.

**3. Every failed or error member is told apart from the accent by its word and the octagon, which the accent never uses** (DEC-DS-03; FR-054, NFR-006, SC-020).

- **Recorded ratios between failed and accent** (FR-054):

  | Mode | Failed | Accent | Ratio |
  |---|---|---|---|
  | L | `#e40014` | `#f43c29` | 1.28:1 |
  | D | `#ff6568` | `#f43c29` | 1.32:1 |
  | LH | `#db0013` | `#cb3222` | 1.00:1 |
  | DH | `#ff6568` | `#f7695a` | 1.03:1 |

  Colour never carries the distinction.
- **The accent never marks a failure, a status, a step or a message**. It draws the brand mark and the selected row's check, and nothing else.
- **Failure always carries the octagon** (`octagon-x`): the agent's failed status, the step's failed state, the error message and a field in error. No accent element uses an octagon.
- **Symbols** (current names in decision 7's set; the build confirms each name in the package it uses):

  | Member | Symbol | Member | Symbol |
  |---|---|---|---|
  | working | `activity` | step waiting | `hourglass` |
  | idle | `circle` | step running | `loader-circle` (static under reduced motion) |
  | failed | `octagon-x` | step passed | `circle-check` |
  | offline | `cloud-off` | step failed | `octagon-x` |
  | blocked | `circle-pause` | step not run | `circle-minus` |
  | unknown | `circle-question-mark` | step not encrypted | `lock-open` |
  | message error | `octagon-x` | message warning | `clock-exclamation-point` |
  | message notice (no status member; text secondary) | `info` | | |

  Every symbol carries its word.
- **Ring symbols at 20.** `circle`, `loader-circle`, `circle-check`, `circle-minus`, `circle-pause` and `circle-question-mark` share one ring. Step waiting takes `hourglass`, which is not a ring, so under reduced motion a still step running (a ring with a gap) and step waiting differ in outline, not by a gap alone. Words carry every state. Every symbol is drawn with a 2-unit stroke (decision 7).
- **The primary button beside a field error.** The primary button is neutral, so the field error's octagon and outline are the only red near the field. The proposed comprehension test (CHK-DS-14, proposed, not run) checks whether people notice the error.

**4. The primary button is a dark neutral in light and near-white in dark, with its label set as large text** (DEC-DS-04; NFR-002, NFR-004; owner direction of 2026-12-21, G-02).

- **Fill:** the primary fill, not the accent. `#18181b` in L and LH; adr-013's near-white, `#e4e4e7`, in D and DH. Both are the palette's `--primary`.
- **Label:** "Label large", Inter Bold at 19 pt / 19 sp by default, which is large text under NFR-002. Every text in the primary button, busy text included, uses this style.
  - Light: `#fafafa` on `#18181b` measures 16.97:1 in L and LH.
  - Dark: `#18181b` on `#e4e4e7` measures 13.96:1 in D and DH.
  - Both pass the normal-text targets too, so the label's contrast does not depend on its size.
- **Boundary:** the fill measures 17.72:1 on B and R in L and LH, and 12.66:1 on R (14.97 on B) in D and DH, against the 3:1 and 4.5:1 non-text targets. FR-043's outline is not needed.
- **Placement:** only on B or R, a layout choice (decision 1). One primary button per screen or prompt.
- *Why:* on 2026-12-21 the owner directed greys, black and white, with the selectrica red kept for a few brand accents, because a red main button can read as a destructive action. A neutral button in both themes follows that direction: ordinary actions look ordinary, and red near a field means an error. The dark button keeps adr-013's accepted near-white. The light button is this amendment's direction, pending the owner's approval of it. The conflicts with prd-010 are recorded in G-02.
- *Rejected:*
  - **A.** The logo red with a white label in Label large (3.80:1), in light or in both themes. A red main button can read as a destructive action, and its red sits 1.28:1 from the failed member in light. Against the owner's direction (G-02).
  - **B.** The logo red with a `#09090b` label (5.23:1). The same objection as A.
  - **C.** A darker red such as adr-013's `#DF1F0B`. No role member exists for it, and it carries the same objection as A.
- *Cost:* primary labels wrap sooner at the largest text sizes.
- **Label large never goes below 19** (owner ruling of 2026-12-21, G-15). It grows with Body, with no cap, and at a text size smaller than the default it stays at 19. With the neutral fills the label's contrast no longer depends on its size; the floor keeps the main action the most prominent text at small settings. Smaller text elsewhere leaves more room, so nothing wraps or moves.

### Type

**5. Text is set in Inter, in nine named styles** (DEC-DS-05; FR-009, FR-010, NFR-009, FR-055, FR-056).

| Style | Size / line at default (pt iOS, sp Android) | Weight | Scales with (iOS) | Used for |
|---|---|---|---|---|
| Title | 28 / 34 | Bold 700 | Title 1 | Screen title |
| Heading | 22 / 28 | Semibold 600 | Title 2 | Section heading, prompt title |
| Headline | 17 / 24 | Semibold 600 | Headline | Row title, message title, step name |
| Body | 17 / 24 | Regular 400 | Body | Body text, field content, empty state, detail value |
| Label large | 19 / 24 | Bold 700 | Body, never below 19 (G-15) | Primary button only |
| Label | 17 / 24 | Semibold 600 | Body | Secondary button, link |
| Subhead | 15 / 20 | Medium 500 | Subheadline | Field label, status word, step state, detail label, field error |
| Footnote | 13 / 18 | Regular 400 | Footnote | Dated line, helper text, list end |
| Caption | 12 / 16 | Medium 500 | Caption 1 | Step counter |

- **Size floor.** The smallest style is 12, above the 11 floor (NFR-009).
- **Large text.** Label large and Title count as large text: at least 19 bold, or at least 24. Heading (22, semibold) does not, and is held to the normal-text target.
- **Scaling.** Every style scales with the phone's setting, with no cap (FR-010). Label large has a floor of 19 (decision 4, G-15). On iOS each style follows the iOS style named and Bold Text. On Android sizes and line heights are in sp. Line height keeps its ratio to size.
- **Font files.** From the `rsms/inter` project, release v4.1 of 2024-11-16, under the SIL Open Font License 1.1. Only the four weights above are bundled.
- **Coverage.** Characters Inter does not cover fall back to the system font (FR-055). The font is bundled, so nothing is redrawn in another face (FR-056).

### Space, size and shape

**6. Spacing comes from one scale on a 4-point base. Paddings are fixed steps, and heights follow** (DEC-DS-06; FR-007, NFR-007, NFR-008, FR-008, NFR-011, SC-019).

- **Steps** (pt on iOS, dp on Android):

  | Step | Value | Typical use |
  |---|---|---|
  | `space-1` | 4 | Icon to text |
  | `space-2` | 8 | Minimum gap between targets |
  | `space-3` | 12 | Padding inside controls |
  | `space-4` | 16 | Screen margins, horizontal padding |
  | `space-6` | 24 | Between groups |
  | `space-8` | 32 | Between sections |
  | `space-12` | 48 | Above an empty or failed-without-content state |

  The steps 12 and 24 make Apple's suggested padding available on iOS.
- **Paddings are fixed, and heights follow from content plus padding**. At the default size:

  | Element | Padding | Height |
  |---|---|---|
  | Primary button | `space-3` vertical, `space-4` horizontal | 24 + 24 = 48 |
  | Secondary button | `space-3` vertical, `space-4` horizontal | 24 + 24 = 48 |
  | Text field | `space-3` all round | 24 + 24 = 48 |
  | One-line row | `space-3` vertical, `space-4` horizontal | 24 + 24 = 48 |
  | Two-line row | `space-3` vertical, `space-4` horizontal | 24 + 20 + 24 = 68 |
  | Row with a status label (agents) | `space-3` vertical, `space-4` horizontal; `space-1` from title to status label | 24 + 4 + 20 + 24 = 72 |
  | Text field with helper or error text | `space-1` from the box to the helper or error text | box 48, then 4, then the text |
  | Icon control | `space-3` round a 24 icon | 48 |

  Heights grow with text, and nothing truncates.
- **Outlines are drawn inside the box edge.** Padding is measured from the box edge, so an outline that thickens from 1 to 2 overlays the padding and does not move content.
- **Touch targets** are at least 48 × 48 on both platforms, beyond iOS's 44 and meeting Android's 48. Where a visible box is smaller, the target extends invisibly to 48. Rows of one list may touch, as NFR-008's exception allows. Every other pair of targets keeps at least `space-2` apart.
- **Exempt from SC-019**: the invisible target extension, outline widths (1, 2 and the 4 message bar), and focus-ring geometry (2 wide, 2 offset). None of these is a space between or around elements. This reading is a proposal (G-12).
- **Corner radius** is selectrica's own: 12 for buttons, fields and messages, 16 for the prompt sheet, none for rows. FR-052 governs colour, typeface and icons only.
- **Layout bounds.** Every element stays inside the safe areas, with `space-4` margins (FR-008). Every screen is laid out for a width of 320 with no horizontal scrolling (NFR-011).

**7. Icons come from Lucide, under the ISC License, with the MIT notice for its icons derived from Feather** (DEC-DS-07; FR-038, FR-052, FR-012, NFR-004, FR-048).

- **The set.** Lucide is a stroke set on a 24 grid. At release 1.94.0 (published 2026-12-17, read 2026-12-21) its packages declare the ISC License. The repository's `LICENSE` at that tag holds the ISC License and adds that the icons derived from the Feather project are under the MIT License. Twelve of the names this record uses are among them: `check`, `chevron-left`, `chevron-right`, `circle`, `clock`, `external-link`, `info`, `arrow-left`, `octagon-x`, `circle-question-mark`, `circle-pause` and `circle-minus`. Both licences ask that their notice be kept. No drawing from the set appears here.
- **Sizes:** 24 in an icon control, 20 beside Headline or Subhead, 16 beside Footnote. **The stroke is 2 units at 16, 20 and 24**, so the inner marks of the ring symbols keep their full weight at 20.
- **Scaling** (FR-012): icons scale with the text beside them, and icon controls scale with Body. An icon control's target is always the scaled icon plus 2 × `space-3`, and never less than 48. Its pressed fill is the scaled icon plus 2 × `space-2`.
- **Colour.** Each meaningful icon takes a member that is at least 3:1 on its set, and is named. Each decorative icon is hidden from the screen reader.
- **Notices** (proposal). The ISC notice and the MIT notice for the Feather-derived icons both ship with the app, whichever icons the build uses. Where they are shown is the screen documents' to state.
- *Rejected:* Multica's own set, which is not shown to be open-licence (FR-038). Material Symbols (Apache-2.0) and Phosphor (MIT) are viable alternatives. Changing the set changes only the names in decision 3.

### Controls, display elements and their states

**8. Each control kind takes the form below, with every state of the PRD's state matrix** (DEC-DS-08; FR-022, FR-023, FR-025, FR-027, FR-028, FR-030, FR-033, FR-036, FR-041, FR-045, NFR-005, NFR-006).

These rules apply to every control:

- A tap runs only when the finger lifts inside the target (FR-033).
- **Pressed** (G-10, proposal): at touch-down, the pressed fill shows, with a 2-unit inner outline at its edge in text primary, or in the primary label on the primary button. Pressed clears when the finger leaves the target and returns if it comes back. A busy control shows no pressed state. Whether pressed counts as a state under NFR-006 stays with the owner (G-10).
- Every control has a name, a role and a state, and its visible label is contained in its name.

| Kind | Default | Pressed | Disabled | Focused | Selected | Busy | Error |
|---|---|---|---|---|---|---|---|
| **Text field** (address, email, code, token) | Label above (Subhead, text primary), then a `space-1` gap. A box in field fill with a 1-unit control outline. Helper text `space-1` below the box (Footnote, secondary). While editing, the outline is 2 | – | Dashed 1-unit outline; label and content in text disabled; announced as dimmed or disabled | Decision 11 | – | – | 2-unit outline in failed. `space-1` below the box: `octagon-x` and the message in Subhead, text primary, replacing the helper. Announced with the label (FR-028). The error clears only when the person changes the content, by typing, pasting or accepting a suggestion. It does not clear on focus, nor when the app changes the content, for example when the sign-in feature empties the code field under FR-029. When it clears, the helper returns and nothing is spoken |
| **Primary button** | Primary fill; Label large in the primary label | Primary pressed fill, with an inner outline in the primary label | No fill; dashed 1-unit control outline; label in text disabled | Decision 11 | – | See "Busy" below | – |
| **Secondary button** | Background fill; 1-unit control outline; Label in text primary | Pressed fill, with an inner outline in text primary | Dashed outline; label in text disabled | Decision 11 | – | See "Busy" below | – |
| **Selectable list row** | Headline, with an optional Subhead | Pressed fill, with an inner outline in text primary | – | Decision 11 | Selected fill; trailing `check` (20) in accent; "selected" announced | – | – |
| **Navigation row** | Headline, with an optional Subhead; trailing `chevron-right` (20, secondary) | Pressed fill, with an inner outline in text primary | – | Decision 11 | – | – | – |
| **Back control** | `chevron-left` on iOS, `arrow-left` on Android; icon control; named "Back" | Pressed fill (decision 7), with an inner outline | – | Decision 11 | – | – | – |
| **Link** | Label in text primary, underlined, with a trailing `external-link` (16). Role link; the name says it opens outside the app | Pressed fill behind the text, with an inner outline | – | Decision 11 | – | – | – |
| **Refresh control** | `refresh-cw`; icon control; named after what it refreshes | Pressed fill (decision 7), with an inner outline | – | Decision 11 | – | See "Busy" below | – |

**Busy** (G-13; FR-030; decision 13):

- **Which controls show busy**. Every control bound to the running action shows busy. Example: "Try again" in a message and the refresh control both run the refresh. Only the control the person used is announced. A refresh started by the platform's pull gesture is announced as if the refresh control had been used.
- **From the first moment:** the busy state is exposed as a property of the control. The screen reader reads it with the name and role whenever the control is focused. Example, predicted: "Send code, busy, button". The exact words are a device check (G-06). **Nothing is spoken before 1 s** (proposal beyond PAR-009).
- **From 0 to 1 s:**
  - The fill stays as in default, at full strength: primary fill for primary, background for secondary (G-13). The fill is not dimmed, so the button reads the same, and keeps its boundary, while busy.
  - The original label stays, and a busy indicator (decision 8b) appears at the leading edge, `space-1` from the label.
  - For the refresh control, the indicator replaces the icon.
- **From 1 s until the task ends**:
  - The fill is unchanged and the indicator stays.
  - The label becomes the task text, in the same style.
  - For the refresh control, the dated line shows the task text after the load time, on the same line where they fit (decision 8b, G-17).
  - **The accessible name follows the visible label**, so the visible label is always contained in the name (FR-025).
  - **One announcement is spoken, once** (prd-010 US-3): the original name, the busy state, then the task text. Example: "Send code, busy, Sending code".
  - **The refresh control** keeps its name, because its visible part is an icon. Its announcement is its name, busy, then the dated line's task text. Example: "Refresh agents, busy, Refreshing agents".
  - *Predicted, to be checked with TalkBack and VoiceOver*: a screen reader that speaks a change of the focused element's name could say the task text twice. If a device shows this, the build suppresses one of the two (G-06).
- **Size while busy** (G-13):
  - The button keeps its width. Buttons on a screen are full width, as the catalogue draws them.
  - The height may grow when the task text wraps, and does not shrink until the task ends.
  - The feature documents are asked for task text close to the label's length, so that a button rarely grows at 1 s.
  - **At the largest text sizes,** decision 10's stacking rule applies inside the button: once the indicator and the label no longer fit on one line, the indicator moves above the label, centred.
- **When the task ends,** the name returns to the original label, and the height returns to fit the label.
- **A task that ends within 1 s** is never spoken. Its result or failure is told as decision 14 states.
- **While its task runs, the action ignores every trigger**: tap, keyboard, switch, screen-reader action and, for the refresh control, the platform's pull-to-refresh. A pull made while the refresh already runs starts nothing new, speaks nothing, and the running refresh continues.
- **A refresh started by the pull gesture**. It shows the same busy state on every control bound to the refresh. At 1 s it makes the refresh control's announcement: "Refresh agents, busy, Refreshing agents". It is a refresh the person started, so prd-010's "Status message" already covers it. The platform's own pull indicator stays for the whole refresh, as the platform's default, beside the busy state of the bound controls. Its shape and motion are the platform's. **Its colour is set by the app to text secondary**, so FR-001 holds without reading its exemption list as open. Measured over B R F P S, its worst pair is 5.10:1 in L, 5.08:1 in D, 7.08:1 in LH and 7.06:1 in DH, all at least 3:1 (NFR-004). Device checks are under G-06. Focus does not move. A pull answered within 1 s speaks nothing, as for any task.
- **An activation of a busy control**, by any of those means, starts nothing and speaks the busy state again: "Send code, busy" before 1 s, then "Send code, busy, Sending code". It answers the person's own action, so it does not break "nothing is spoken before 1 s". The control stays focusable. A cancel, where a feature offers one, is a separate control.

**Text fields:**

- The **code field** is marked as a one-time-code field. It always accepts paste, and fills completely from an accepted suggestion (FR-036).
- A **growing field** wraps onto more lines instead of scrolling (FR-041). With the keyboard open, it is capped so that the label, the primary action and any message stay visible (FR-045).

**Placement guidance**: putting the refresh control at the trailing end of the app bar is guidance for the screen documents, not part of the control.

**8b. Each display element kind takes the form below** (DEC-DS-08; FR-022, FR-025, FR-031, FR-042, SC-011).

| Kind | Anatomy | Colour members | Screen reader |
|---|---|---|---|
| **Step indicator** | A vertical list, one entry per step, with `space-2` between entries. Each entry has a leading step icon (20), then, `space-3` after it, three lines: Caption "Step n of N" (text secondary), Headline step name (text primary), Subhead state word (text primary). The running icon turns, unless reduced motion is on | Step members (decision 1) | One element per step, read as "Step n of N, name, state". A change of state is announced without moving focus (prd-005 FR-024) |
| **Status label** | Status icon (20), then `space-1`, then the word in Subhead, text primary. Always on its own line, `space-1` under the row title (decision 10) | Agent status members | Read as the word |
| **Dated line** | Two states. **Load time:** `clock` (16), then `space-1`, then the load time in Footnote, text secondary. **Refreshing** (G-17): the load time stays where it was. After it come `space-3`, a busy indicator (16) and the task text in Footnote, text secondary, on the same line. No space is reserved. Only when the two parts do not fit on one line does the task text, with its indicator, stack under the load time (decision 10). The load time is never hidden or moved | Text secondary | Read as its text: the load time, then the task text while refreshing |
| **Message** | Decision 14 | Status members | Decision 14 |
| **Detail row** | Label in Subhead, text secondary; `space-1` below it, the value in Body, text primary. Padding `space-3` above and below. A separator between rows. The label is always above the value, and a value with no break point breaks at any character | Text secondary and primary; separator | One element, "label, value"; no target |
| **Busy indicator** | An open ring with a gap, a 2-unit stroke. 20 in a control, and in Headline or Subhead text. 24 in a loading area. 16 in a list end beside Footnote, and 16 in the dated line's refreshing state. It scales with the text beside it. It turns once a second; under reduced motion it is static | The primary label in the primary button; text primary in secondary and refresh controls; text secondary in areas and list ends | Hidden itself. The busy state is a property of its control, read on focus. At 1 s, the original name, busy, and the task text are spoken (decisions 8, 13) |
| **Determinate bar** | Shown on B and R only (a loading area, a message or a prompt). Full width of its container, 4 high, radius 2, `space-2` below the task text. Filled part, then track | Filled part: text primary. Track: separator, decorative, which keeps its default value under HC (depends on G-07). Over B and R, in L and LH: fill on surface 19.90, fill on track 15.68. In D and DH: fill on surface 18.20 (B) and 15.39 (R), fill on track 15.93 (B) and 12.97 (R) | Read as the task text with a percentage, updated as a value |
| **Text** | A text style from decision 5 | Text members | Headings are marked as headings |
| **Image** | The logo or another image (FR-048) | Its own artwork (exempt under FR-001) | Named if meaningful, hidden if decorative |
| **List end** | Decision 14 | — | Decision 14 |

**9. Disabled is shown by shape, and stays readable** (DEC-DS-09; NFR-005, NFR-006, SC-005).

- A disabled control loses its fill and takes a dashed outline.
- Its label stays at least 4.5:1, because text disabled has the same value as text secondary.
- It is announced as dimmed (iOS) or disabled (Android).

**10. Large text changes layout, never content** (DEC-DS-10; NFR-010, FR-011, FR-041, FR-045, FR-012, SC-003).

- **Rows.** A row's status label always sits on its own line under the title.
- **Stacking.** Side-by-side elements stack once either would wrap, inside a control too: a busy button's indicator moves above its label (decision 8, G-13). Prompt actions are always stacked.
- **Breaking.** Unbreakable strings break at any character. Detail rows keep the label above the value.
- **App bar**. While the app bar's height would exceed a quarter of the available height, it scrolls away with the content. Available height is the space inside the safe areas, minus an open keyboard. This applies on both platforms and in both orientations, whatever the text size. Every control stays reachable by scrolling.
- **Check conditions.** Checked at iOS AX5 (Body 53 pt, about 312%) and Android 200%, both at a width of 320, and in landscape.

**11. Focus indicators: the platform's own on iOS, the design system's ring on Android** (DEC-DS-11; FR-014 to FR-018, FR-040, FR-051, SC-010).

| Platform · input | Indicator, for every control kind (text field, primary, secondary, selectable row, navigation row, back, link, refresh) |
|---|---|
| iOS · Full Keyboard Access | The platform's own focus indicator, unchanged. The app draws no ring (FR-015 exempts it) |
| iOS · Switch Control | The platform's own cursor. The app draws no ring |
| Android · hardware keyboard | The design system's ring, on every kind, so that focus is visible whether or not the platform draws a default for a custom control |
| Android · Switch Access | The platform's own highlight, unchanged. Where the control also holds input focus, the ring as well |
| Both · screen reader | The platform's own indicator. Out of scope (prd-010 Non-Goals) |

That each platform draws its indicator as described is to be confirmed on a device (G-06).

- **The ring.**
  - Shape: 2 units wide in the focus member, drawn 2 units outside the control's visible edge, with the control's radius plus 2. On rows, inset 2.
  - Contrast: the ring covers background pixels, so focused against unfocused is the focus member against the surface. That is at least 4.17:1 in L and 5.08:1 in D, and at least 4.55:1 under HC (FR-015).
  - Visibility: never clipped. A scrolling container keeps the focused control in full view (FR-016).
- **Order and keys.** Focus order and reading order are top to bottom, leading to trailing, then any docked bar. No key combination is assigned (FR-051, SC-018).
- **Prompts.** When a prompt opens, focus goes to its title and the screen behind is hidden from the screen reader. When it closes, focus returns to the opener, or to the screen's first element when there is none (FR-018).
- **A control that disappears.** When the focused control goes away, focus moves to the control that takes its place, as adr-013 decision 17 states, so the screen is not read again from the top. A control takes its place when it takes over the same action, or the same position in reading order within the same element. A control that only moves into the space on screen does not. Where no control takes its place, focus moves to the content area's first element. Example: in SB3-F2 the message holding "Try again" goes, so focus moves to the content area's first element.
- **Focus moves and announcements together.** When one change both moves focus and makes an announcement, focus moves first and the announcement comes second. A polite announcement, such as a result or a status, is queued after the platform's speech for the newly focused element. A failure announcement is assertive and interrupts that speech, as adr-013 decision 17 states for a failed check. Both orders are predictions, to be checked with TalkBack and VoiceOver (G-06).

**12. Motion is short, never blocks a tap, and becomes a cross-fade or an instant change under reduced motion** (DEC-DS-12; FR-019, FR-021, NFR-012, NFR-013, SC-006, SC-013).

- **Triggers**:
  - **iOS:** Reduce Motion on.
  - **Android:** the system animator duration scale equal to 0 ("Remove animations").
  - Any other Android scale, such as 0.5 or 2, is not reduced motion. The default motion is used, with its durations multiplied by the scale.

| Motion | Default | Reduced motion |
|---|---|---|
| Press feedback | At touch-down; fades out over 100 ms on release | Immediate on and off |
| Moving to another screen or back | The platform's standard transition | iOS: cross-fade 150 ms. Android at scale 0: instant |
| Content replaced after a refresh | Cross-fade 150 ms | Instant |
| A message appears or goes | Fade 150 ms; content below moves over 200 ms | Instant |
| A prompt opens or closes | Scrim fades over 200 ms; the sheet rises 16 | iOS: fade 150 ms, no rise. Android at scale 0: instant |
| Busy indicator, step running | One turn per second | Static; the text carries the meaning |
| Landing (adr-013 decision 2) | About 400 ms | Cut to the welcome screen |

- **Easing:** out when entering, in when leaving. No spring and no bounce.
- **Taps:** taken during any motion (FR-021).
- **Duration:** no motion lasts over 5 s, except a task indicator that stops when its task ends.
- **Flashing:** nothing flashes.

**13. Waiting is told in words after a short delay of 1 s** (DEC-DS-13; FR-020, FR-026, FR-030, FR-031, FR-047).

- **The short delay is 1 s.** adr-004 PAR-009 sets 1 s as the delay before announcing a loading state or a refresh. This record **extends it, as a proposal**, to two more cases: actions the person starts, such as sending a code, and the visible task text. That way, what is seen and what is heard start together. PAR-008 is a separate delay and is not used.
- **Before 1 s:** a busy control shows its indicator with its original label, and its busy state is exposed as a property read on focus. A loading area shows its busy indicator (24) at once, with no text. An empty area has nothing for a brief indicator to flash over. Nothing is spoken (decision 8; a proposal beyond PAR-009).
- **After 1 s:** the task text shows. One announcement is spoken: for a control, its original name, busy, then the task text (decision 8); for a loading area, the task text. The task text's words are the feature document's, and name the task.
- **Known progress** shows the determinate bar (decision 8b). No 0.0.1 task is known to report progress.
- **A reload the app starts by itself** shows and announces nothing until its result or failure (FR-047).

**14. Content areas, list ends, messages and prompts** (DEC-DS-14; FR-024, FR-050, FR-032, FR-034, FR-035, FR-046, FR-026).

- **Loading with nothing to show**: the busy indicator (24) at once, at `space-12` from the top. From 1 s the task text in Body below it, spoken once.
- **Refreshing with content:** the content is unchanged. Every control bound to the refresh is busy, and from 1 s the dated line shows the task text after the unchanged load time, on one line where they fit, and stacked under it otherwise (G-17). No space is reserved. With a short load time at the default size the rows do not move. With a long one the task text stacks, so the rows move at 1 s and again at the end. Those moves follow decision 12, and the second coincides with the list's cross-fade. A refresh started by the pull gesture behaves the same, and is announced at 1 s as decision 8 states.
- **Failed with content:** an error message above the content. The content and its dated line are unchanged. The message is announced, and focus stays where it was.
- **Failed without content:** an error message at `space-12` from the top, with a one-tap "try again" secondary button.
- **Empty:** one Body sentence at `space-12` from the top, with an optional secondary button.
- **Dated:** the dated line gives the load time. While the copy is offline or older than the feature allows, a warning message sits above the content.
- **Error and warning together**. The two coexist, with the error message above the warning. The warning stays while the copy is still dated, and the error goes once the failure is resolved. When a later refresh succeeds, both go: the error because it is resolved, the warning because the copy is fresh. Only a newly shown message is announced.
- **List end** (FR-050):
  - more loading: busy indicator (16) and Footnote task text;
  - more failed: a compact error message with "try again" (secondary), the only thing that restarts the load;
  - end reached: a separator and a Footnote sentence.

  Each state is announced.
- **Message:**
  - Raised surface, radius 12, 1-unit separator outline, a 4-unit leading bar in its status member, and padding `space-3`.
  - Icon (24) in its status member, then `space-2`. Title in Headline, body in Body, text primary.
  - Actions are secondary buttons, `space-3` below the body.
  - It persists until dismissed or resolved (FR-032). Only a message the feature calls dismissable has a trailing `x` icon control named "Dismiss".
  - A notice uses `info` in text secondary and has no bar. A notice that reports the result of an action, such as "Send code", goes when the step it belongs to ends, or when a *successful* newer result of the same action replaces it. A failed newer result leaves it in place.
  - **Result notice, compact form** (G-16). A notice with no title and no action uses the message's container: raised surface, radius 12, 1-unit separator outline, padding `space-3`, no bar. Inside it are `info` (20) in text secondary, then `space-2`, then one sentence in Subhead, text primary. It is 44 high for one line at the default size (12 + 20 + 12). It has no title, no dismiss control and no touch target, and is read as its sentence.
    - Its quiet form leaves the octagon of a field error as the strongest mark near the field.
    - An address or other unbreakable string in the sentence breaks at any character and is never shortened, because the address is how a person catches a mistyped email.
  - **A failed resend** (proposal for the sign-in feature document to confirm). When a repeated "Send code" fails, the earlier "Code sent" notice stays, because the earlier code may still work. The failure shows beside it as an error message, which is announced. Only a successful newer result replaces the notice. The error message is resolved, and goes, when a later resend succeeds or when the code step ends (FR-032).
- **Refresh:** a screen that refreshes by hand has the refresh control as well as the platform's pull-to-refresh (FR-035).
- **Confirmation prompt:**
  - Scrim, then a raised-surface sheet with radius 16 and padding `space-4`.
  - **Width** `min(320 × s, available width − 2 × space-4)`, where s is the current Body size divided by 17 (proposal for G-14). At the default size this is 320. As text grows, the sheet widens up to the available width. **Centred** on both axes. Centring is part of the prompt's anatomy, since a prompt overlays whatever screen it opens on.
  - Title in Heading, then body in Body. Actions stacked full width, with the primary on top and "Cancel" (secondary) below, `space-2` apart.
  - **Scrolling**. When the content is taller than the space, the body scrolls inside the sheet, but only while at least three body lines stay visible. If the title and actions would leave fewer than three, the whole sheet scrolls as one piece: title, body and actions together.
  - **Dismissal**. The platform's back gesture or button, and the escape key, equal "Cancel". A tap on the scrim also equals "Cancel" on the confirmation prompt (proposal), because cancelling never changes anything. The sign-in feature decides for the sign-in prompt. Focus then returns as FR-018 states.
  - It may be a system dialog (FR-046). The sign-in prompt never is: it uses the same sheet, with content owned by the sign-in feature.

**15. Input survives failures and the app's end** (DEC-DS-15; FR-029, FR-013, FR-044, FR-049).

- **A field whose step fails keeps its content** (FR-029). The error state adds a message, and never clears the field. A field earlier in the same process also keeps its content. The exceptions are the sign-in code and a pasted token: the sign-in feature decides on those.
- **A change of text size or appearance** redraws in the new values without clearing any field or ending any busy state (FR-013). After a return from the background, a busy state that ended shows its result or failure in its normal form (FR-044).
- **After the phone ended the app** (FR-049), reopening shows the kept text in its fields in the default state. No busy state is restored. The control that starts the check is in its default state, ready to use.

## Component examples

The HTML block shows a part of the catalogue in each theme, at the default size, with one panel of scaled text.

- The glyphs are placeholders, not icons from the set.
- The busy button is shown in both phases: 0 to 1 s, then after 1 s.
- Pressed, the result notice with a field error, the refreshing dated line, and one panel of scaled text are shown as well.
- The build produces the full catalogue, covering every kind and state in L, D, LH and DH at the default size and at the largest sizes, and the CHK-DS checks run there.

```html title="Design system catalogue (light and dark; default text size, and one panel at 200%)"
<div style="display:flex;flex-wrap:wrap;gap:16px;font-family:Inter,system-ui,sans-serif">
<div style="flex:1;min-width:300px;background:#ffffff;color:#09090b;padding:16px;border:1px solid #e4e4e7;border-radius:12px">
<div style="font:700 28px/34px Inter,system-ui;margin-bottom:16px">Light</div>
<div style="background:#18181b;color:#fafafa;font:700 19px/24px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center;margin-bottom:8px">Primary</div>
<div style="background:#18181b;color:#fafafa;font:700 19px/24px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center;margin-bottom:8px">◌ Primary <span style="font-weight:400;font-size:13px">(busy, 0–1 s)</span></div>
<div style="background:#18181b;color:#fafafa;font:700 19px/24px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center;margin-bottom:8px">◌ Task text <span style="font-weight:400;font-size:13px">(busy, after 1 s)</span></div>
<div style="box-shadow:inset 0 0 0 1px #89898b;font:600 17px/24px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center;margin-bottom:8px">Secondary</div>
<div style="border:1px dashed #89898b;color:#64636e;font:700 19px/24px Inter,system-ui;padding:11px 16px;border-radius:12px;text-align:center;margin-bottom:16px">Disabled</div>
<div style="font:500 15px/20px Inter,system-ui;margin-bottom:4px">Email</div>
<div style="box-shadow:inset 0 0 0 2px #e40014;border-radius:12px;padding:12px;font:400 17px/24px Inter,system-ui">name@example</div>
<div style="font:500 15px/20px Inter,system-ui;margin:4px 0 16px"><span style="color:#e40014">⯃</span> Error in words, with the fix</div>
<div style="font:500 15px/20px Inter,system-ui;line-height:28px">
<div><span style="color:#0074c9">∿</span> Working</div><div><span style="color:#1c882d">○</span> Idle</div><div><span style="color:#e40014">⯃</span> Failed</div>
<div><span style="color:#64636e">☁̸</span> Offline</div><div><span style="color:#ad8200">⏸</span> Blocked</div><div><span style="color:#64636e">?</span> Unknown</div></div>
<div style="margin-top:12px;font:500 12px/16px Inter,system-ui;color:#64636e"><span style="color:#1c882d;font-size:17px">✓</span> Step 1 of 3</div>
<div style="font:600 17px/24px Inter,system-ui;margin-left:20px">Step name</div><div style="font:500 15px/20px Inter,system-ui;margin-left:20px">Done</div>
<div style="background:#eeeef0;padding:12px 16px;display:flex;justify-content:space-between;margin-top:12px;font:600 17px/24px Inter,system-ui">Selected row <span style="color:#f43c29">✓</span></div>
<div style="margin-top:12px;box-shadow:inset 0 0 0 1px #e4e4e7;border-left:4px solid #e40014;border-radius:12px;padding:12px;font:400 17px/24px Inter,system-ui"><b style="font-weight:600"><span style="color:#e40014">⯃</span> Error message</b><br>What failed, and what to do next.</div>
<div style="margin-top:8px;box-shadow:inset 0 0 0 1px #e4e4e7;border-left:4px solid #ad8200;border-radius:12px;padding:12px;font:400 17px/24px Inter,system-ui"><b style="font-weight:600"><span style="color:#ad8200">◷</span> Dated warning</b><br>What is shown, and from when.</div>
<div style="margin-top:8px;color:#64636e;font:400 13px/18px Inter,system-ui">◷ Dated line: load time</div>

<div style="margin-top:16px;font:500 12px/16px Inter,system-ui;color:#64636e">PRESSED</div>
<div style="background:#161618;color:#fafafa;box-shadow:inset 0 0 0 2px #fafafa;font:700 19px/24px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center;margin:4px 0 8px">Primary <span style="font-weight:400;font-size:13px">(pressed)</span></div>
<div style="background:#f4f4f5;box-shadow:inset 0 0 0 2px #09090b;padding:12px 16px;font:600 17px/24px Inter,system-ui">Row <span style="font-weight:400;font-size:13px">(pressed)</span></div>
<div style="margin-top:16px;font:500 12px/16px Inter,system-ui;color:#64636e">RESULT NOTICE, FIELD IN ERROR</div>
<div style="margin-top:4px;background:#ffffff;box-shadow:inset 0 0 0 1px #e4e4e7;border-radius:12px;padding:12px;font:500 15px/20px Inter,system-ui"><span style="color:#64636e">ⓘ</span> Code sent to name@example</div>
<div style="font:500 15px/20px Inter,system-ui;margin:16px 0 4px">Code</div>
<div style="background:#ffffff;box-shadow:inset 0 0 0 2px #e40014;border-radius:12px;padding:12px;font:400 17px/24px Inter,system-ui">123 456</div>
<div style="font:500 15px/20px Inter,system-ui;margin:4px 0 16px"><span style="color:#e40014">⯃</span> That code is wrong. Check it, or send a new one.</div>
<div style="background:#18181b;color:#fafafa;font:700 19px/24px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center">Sign in</div>
<div style="margin-top:16px;font:500 12px/16px Inter,system-ui;color:#64636e">DATED LINE, REFRESHING</div>
<div style="margin-top:4px;color:#64636e;font:400 13px/18px Inter,system-ui">◷ Updated 10:42&nbsp;&nbsp;&nbsp;◌ Refreshing agents</div>
<div style="margin-top:16px;font:500 12px/16px Inter,system-ui;color:#64636e">TEXT AT 200% (BODY 34), 320 WIDE</div>
<div style="margin-top:4px;width:320px;box-sizing:border-box;background:#ffffff;box-shadow:inset 0 0 0 1px #e4e4e7;padding:16px;border-radius:12px">
<div style="background:#ffffff;box-shadow:inset 0 0 0 1px #e4e4e7;border-left:4px solid #e40014;border-radius:12px;padding:12px;font:400 34px/48px Inter,system-ui;overflow-wrap:anywhere"><b style="font-weight:600"><span style="color:#e40014">⯃</span> Couldn't refresh</b><br>You're offline.
<div style="margin-top:12px;box-shadow:inset 0 0 0 1px #89898b;font:600 34px/48px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center">◌<br>Refreshing agents</div></div>
<div style="margin-top:16px;color:#64636e;font:400 26px/36px Inter,system-ui">◷ Updated 10:42<br>◌ Refreshing agents</div>
</div>
</div>
<div style="flex:1;min-width:300px;background:#101013;color:#fafafa;padding:16px;border-radius:12px">
<div style="font:700 28px/34px Inter,system-ui;margin-bottom:16px">Dark</div>
<div style="background:#e4e4e7;color:#18181b;font:700 19px/24px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center;margin-bottom:8px">Primary</div>
<div style="background:#e4e4e7;color:#18181b;font:700 19px/24px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center;margin-bottom:8px">◌ Primary <span style="font-weight:400;font-size:13px">(busy, 0–1 s)</span></div>
<div style="background:#e4e4e7;color:#18181b;font:700 19px/24px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center;margin-bottom:8px">◌ Task text <span style="font-weight:400;font-size:13px">(busy, after 1 s)</span></div>
<div style="box-shadow:inset 0 0 0 1px #79797a;font:600 17px/24px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center;margin-bottom:8px">Secondary</div>
<div style="border:1px dashed #79797a;color:#9f9fa9;font:700 19px/24px Inter,system-ui;padding:11px 16px;border-radius:12px;text-align:center;margin-bottom:16px">Disabled</div>
<div style="font:500 15px/20px Inter,system-ui;margin-bottom:4px">Email</div>
<div style="background:#17171a;box-shadow:inset 0 0 0 2px #ff6568;border-radius:12px;padding:12px;font:400 17px/24px Inter,system-ui">name@example</div>
<div style="font:500 15px/20px Inter,system-ui;margin:4px 0 16px"><span style="color:#ff6568">⯃</span> Error in words, with the fix</div>
<div style="font:500 15px/20px Inter,system-ui;line-height:28px">
<div><span style="color:#0f92f7">∿</span> Working</div><div><span style="color:#4aa651">○</span> Idle</div><div><span style="color:#ff6568">⯃</span> Failed</div>
<div><span style="color:#9f9fa9">☁̸</span> Offline</div><div><span style="color:#c99500">⏸</span> Blocked</div><div><span style="color:#9f9fa9">?</span> Unknown</div></div>
<div style="margin-top:12px;font:500 12px/16px Inter,system-ui;color:#9f9fa9"><span style="color:#4aa651;font-size:17px">✓</span> Step 1 of 3</div>
<div style="font:600 17px/24px Inter,system-ui;margin-left:20px">Step name</div><div style="font:500 15px/20px Inter,system-ui;margin-left:20px">Done</div>
<div style="background:#2f2f33;padding:12px 16px;display:flex;justify-content:space-between;margin-top:12px;font:600 17px/24px Inter,system-ui">Selected row <span style="color:#f43c29">✓</span></div>
<div style="margin-top:12px;background:#212124;box-shadow:inset 0 0 0 1px #ffffff0f;border-left:4px solid #ff6568;border-radius:12px;padding:12px;font:400 17px/24px Inter,system-ui"><b style="font-weight:600"><span style="color:#ff6568">⯃</span> Error message</b><br>What failed, and what to do next.</div>
<div style="margin-top:8px;background:#212124;box-shadow:inset 0 0 0 1px #ffffff0f;border-left:4px solid #c99500;border-radius:12px;padding:12px;font:400 17px/24px Inter,system-ui"><b style="font-weight:600"><span style="color:#c99500">◷</span> Dated warning</b><br>What is shown, and from when.</div>
<div style="margin-top:8px;color:#9f9fa9;font:400 13px/18px Inter,system-ui">◷ Dated line: load time</div>

<div style="margin-top:16px;font:500 12px/16px Inter,system-ui;color:#9f9fa9">PRESSED</div>
<div style="background:#e7e7e9;color:#18181b;box-shadow:inset 0 0 0 2px #18181b;font:700 19px/24px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center;margin:4px 0 8px">Primary <span style="font-weight:400;font-size:13px">(pressed)</span></div>
<div style="background:#2a2a2d;box-shadow:inset 0 0 0 2px #fafafa;padding:12px 16px;font:600 17px/24px Inter,system-ui">Row <span style="font-weight:400;font-size:13px">(pressed)</span></div>
<div style="margin-top:16px;font:500 12px/16px Inter,system-ui;color:#9f9fa9">RESULT NOTICE, FIELD IN ERROR</div>
<div style="margin-top:4px;background:#212124;box-shadow:inset 0 0 0 1px #ffffff0f;border-radius:12px;padding:12px;font:500 15px/20px Inter,system-ui"><span style="color:#9f9fa9">ⓘ</span> Code sent to name@example</div>
<div style="font:500 15px/20px Inter,system-ui;margin:16px 0 4px">Code</div>
<div style="background:#17171a;box-shadow:inset 0 0 0 2px #ff6568;border-radius:12px;padding:12px;font:400 17px/24px Inter,system-ui">123 456</div>
<div style="font:500 15px/20px Inter,system-ui;margin:4px 0 16px"><span style="color:#ff6568">⯃</span> That code is wrong. Check it, or send a new one.</div>
<div style="background:#e4e4e7;color:#18181b;font:700 19px/24px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center">Sign in</div>
<div style="margin-top:16px;font:500 12px/16px Inter,system-ui;color:#9f9fa9">DATED LINE, REFRESHING</div>
<div style="margin-top:4px;color:#9f9fa9;font:400 13px/18px Inter,system-ui">◷ Updated 10:42&nbsp;&nbsp;&nbsp;◌ Refreshing agents</div>
<div style="margin-top:16px;font:500 12px/16px Inter,system-ui;color:#9f9fa9">TEXT AT 200% (BODY 34), 320 WIDE</div>
<div style="margin-top:4px;width:320px;box-sizing:border-box;background:#101013;box-shadow:inset 0 0 0 1px #ffffff0f;padding:16px;border-radius:12px">
<div style="background:#212124;box-shadow:inset 0 0 0 1px #ffffff0f;border-left:4px solid #ff6568;border-radius:12px;padding:12px;font:400 34px/48px Inter,system-ui;overflow-wrap:anywhere"><b style="font-weight:600"><span style="color:#ff6568">⯃</span> Couldn't refresh</b><br>You're offline.
<div style="margin-top:12px;box-shadow:inset 0 0 0 1px #79797a;font:600 34px/48px Inter,system-ui;padding:12px 16px;border-radius:12px;text-align:center">◌<br>Refreshing agents</div></div>
<div style="margin-top:16px;color:#9f9fa9;font:400 26px/36px Inter,system-ui">◷ Updated 10:42<br>◌ Refreshing agents</div>
</div>
</div>
</div>
```

## Storyboards

How to read the storyboards:

- **Copy and speech.** Quoted words, spoken ones included, are illustrative and predicted until the device checks under G-06. "On focus" is what is read when the person moves to the element. The feature documents (prd-005, prd-009, prd-012, prd-007) and adr-013 own the copy and any feature behaviour.
- **App title.** Shown as "[app title]" (adr-013 open question 1).
- **Themes.** Every frame applies in light and in dark.
- **Frame IDs** are stable.

### SB1: Success, from Welcome to agents (default text, screen reader on)

| Frame | Screen and state | Components (state) | Screen reader, focus |
|---|---|---|---|
| SB1-F1 | Welcome (adr-013 W01) | Title; primary "Use Multica Cloud"; secondary "Use a self-hosted server" | Once the landing ends, focus on the heading: "[app title], heading". Then, moving on: "Use Multica Cloud, button", "Use a self-hosted server, button" |
| SB1-F2 | Cloud check under way (adr-013 W02) | Step indicator: step 1 running, steps 2 and 3 waiting | On each change: "Step 1 of 3, [step name], [state word]", for example "Step 1 of 3, [step name], Checking". Focus does not move |
| SB1-F3 | Sign-in, email entered | Email field (default, filled). Primary "Send code": pressed, then busy (0 to 1 s: indicator and "Send code"; after 1 s: indicator and "Sending code") | Focus stays on the button, which reads as busy if focus returns to it. Nothing spoken before 1 s. At 1 s the name becomes "Sending code", and "Send code, busy, Sending code" is spoken once. Further taps ignored |
| SB1-F4 | Sign-in, code (G-16) | The result of "Send code" as a **result notice** (compact form, decision 14) above the code field: "Code sent to name@example" (illustrative), with the address never shortened. It stays until the code step ends (sign-in succeeds, or the person goes back), or until a successful newer "Send code" result replaces it. A rejected code, or a failed resend, leaves it in place; a failed resend adds its error message beside it, which goes when a later resend succeeds or the code step ends (proposal for the sign-in feature document). Code field (one-time-code, empty; paste offered); primary "Sign in" (default) | Focus moves to the code field: "Code, text field". Then the notice, queued after it: "Code sent to name@example" |
| SB1-F5 | Workspace selection | Selectable rows; one pressed (pressed fill and inner outline), then selected (`check`, selected fill). Activating a row chooses that workspace and opens its agents; there is no separate "Continue" (prd-009, "chooses") | Each row is read with its role. Predicted: "Borealis, button", and "Atlas, selected, button" on the current workspace. The exact words are a device check (G-06) |
| SB1-F6 | Agents | App bar with the refresh control (placement per the screen document); rows with the name in Headline and the status label on its own line; dated line | Rows in order: "[agent name], Working". The dated line: "Updated 10:42". The refresh control: "Refresh agents, button" |

### SB2: Interruption (agents screen)

| Frame | Situation | What changes | Screen reader, focus |
|---|---|---|---|
| SB2-F1 | The person taps refresh, or pulls to refresh, with no network | The refresh control is busy. After a pull, the platform's own pull indicator also stays for the whole refresh, tinted in text secondary. From 1 s the dated line shows the load time, then the indicator (16) and "Refreshing agents" on the same line. With a short load time at the default size and a width of 320, the rows do not move at 1 s or at the end, and the load time stays where it was (G-17) | "Refresh agents, busy, Refreshing agents" spoken at 1 s, whether the refresh came from the control or from the pull gesture. Focus stays where it was |
| SB2-F2 | The refresh fails while the copy is already offline-dated | An error message ("Couldn't refresh. You're offline.") with "Try again" sits above the existing dated warning. The list and its load time are unchanged | "Couldn't refresh. You're offline." once, assertive. The warning is not spoken again. Focus stays |
| SB2-F3 | The app is reopened later, still offline | Dated warning (`clock-exclamation-point`) above the readable rows | The warning's text once, for example "Offline. Showing agents from 10:42." Focus on the first element |
| SB2-F4 | The app reloads by itself (FR-047) | Nothing changes until the reply | Nothing announced |
| SB2-F5 | The server refuses the credential during a refresh | The sign-in prompt opens by itself | Focus moves into the prompt: "[prompt title], heading". The screen behind is hidden. On dismissal, focus goes to the first element (FR-018) |
| SB2-F6 | The sign-in code is rejected | Code field in error; the email is still in its field (FR-029, SC-014) | "Code, [what is wrong and how to fix it]", assertive. Focus stays in the field. The result notice is not spoken again |

### SB3: Recovery

| Frame | Situation | What changes | Screen reader, focus |
|---|---|---|---|
| SB3-F1 | The connection returns; the person taps "Try again" | "Try again" and the refresh control both busy. "Try again" keeps its label from 0 to 1 s, then shows "Refreshing agents". The dated line shows the task text after the load time, which stays where it was and readable throughout (G-17) | Only "Try again" is announced. The busy state is read if focused; nothing spoken before 1 s. At 1 s its name becomes "Refreshing agents", and "Try again, busy, Refreshing agents" is spoken once. Activating it again says "Try again, busy, Refreshing agents" |
| SB3-F2 | The refresh succeeds | The error and the warning both go. The list is replaced by cross-fade, and the dated line shows the new time | "Try again" is gone, so focus moves first to the content area's first element. Then "Agents updated" is announced, queued after that element's speech |
| SB3-F3 | A list end fails, then the person retries | More failed, then more loading, then end reached | More failed: "Couldn't load more. Try again, button". More loading, at 1 s: "Loading more agents". End reached: "No more agents". Each once. Only the button restarts the load |
| SB3-F4 | Sign-in: a code is rejected, then a new code is pasted | If the sign-in feature empties the code field after the rejection, the error and its message stay. The error clears once the person pastes the new code, and the field returns to default. The primary is busy, then the next screen | Nothing spoken when the error clears. "Sign in, busy" on focus before 1 s; at 1 s "Sign in, busy, Signing in" once. Then the next screen's first element, for example "Choose a workspace, heading" |
| SB3-F5 | The phone ended the app during a self-hosted check; the person reopens it (FR-049) | The address field shows the kept text in its default state. No step is running. The control that starts the check is in its default state | Focus on the first element, for example "[app title], heading". The address field on focus: "[label], text field, [kept address]". Nothing announced as running |

### SB4: Largest text (iOS AX5, Android 200%) at a width of 320

Text size does not change what is spoken.

| Frame | What it shows | Screen reader, focus |
|---|---|---|
| SB4-F1 | Agents. Names wrap, and status labels sit on their own lines. The refresh icon is scaled, with its target and pressed fill grown to match. The app bar scrolls away, because it exceeds a quarter of the available height. Then a refresh fails on the dated copy: the error message with "Try again" sits above the dated warning, and with the app bar scrolled away "Try again" is the retry within reach. The person taps it: from 1 s the indicator sits above its label, the button has grown, and the task text is stacked under the load time, which stays where it was | Rows as SB1-F6: "[agent name], Working". On the failure: "Couldn't refresh. You're offline." once, assertive; focus stays. On "Try again": "Try again, busy" on focus before 1 s; at 1 s "Try again, busy, Refreshing agents" once |
| SB4-F2 | Welcome. The choices stack, and the labels wrap in full | As SB1-F1: "[app title], heading", "Use Multica Cloud, button", "Use a self-hosted server, button" |
| SB4-F3 | Self-hosted address. A long address wraps. With the keyboard up, the field is capped, while the label, Continue and the message stay visible (FR-045). Then the check fails: the field takes its error, with the octagon and the words under it, and the address is kept in full | On focus: "[label], text field, [address]". On the failure: "[label], [what failed and what to do next]" once, assertive. Focus stays in the field |
| SB4-F4 | Confirmation prompt, portrait and landscape. Its width is `min(320 × s, available − 32)`. Actions are stacked. At least three body lines are visible, or the whole sheet scrolls as one | "[prompt title], heading", then the body, "[action], button", "Cancel, button". On cancel, focus returns to the opener, read by its name |
| SB4-F5 | The text size is changed in the background while a field holds text and a check runs. On return, the text is kept, and the check is still running or ended (FR-044) | The focused field: "[label], text field, [kept text]". If the check ended, its result's words once |

### SB5: Reduced motion, greyscale, keyboard and switch access, landscape

| Frame | What it shows | Screen reader, focus |
|---|---|---|
| SB5-F1 | iOS Reduce Motion: workspace selection to agents is a 150 ms cross-fade. Android at scale 0: instant. Android at scale 0.5: the default transition at half its duration | The new screen's first element, for example "Agents, heading". Motion settings do not change speech |
| SB5-F2 | Reduced motion: the running step's icon is static, with "Checking…" in words until the step ends | "Step 1 of 3, [step name], Checking" |
| SB5-F3 | Greyscale: each agent status is readable from its word and symbol, and the disabled button is readable with its dashed outline | "[agent name], [status word]". The disabled button: "[label], dimmed" on iOS, "[label], disabled" on Android |
| SB5-F4 | Android hardware keyboard: the design system's ring moves through Welcome in reading order. iOS Full Keyboard Access: the platform's indicator moves the same way | Screen reader off. Nothing is spoken |
| SB5-F5 | Switch access: a confirmation prompt opens. Focus goes to its title, and on cancel returns to the opener | Screen reader off, nothing is spoken. With it on, as SB4-F4 |
| SB5-F6 | Landscape: the SB1 journey. No screen locks. *Guidance for the screen documents* (G-09): wherever the available width exceeds 560 + 2 × `space-4`, content sits in a single centred column at most 560 wide, so that Body lines stay within about 80 characters (WCAG 2.2 SC 1.4.8, advisory). The line length is measured in the catalogue | As SB1. Orientation does not change speech |

## Requirement Coverage and Acceptance Checks

prd-010's success criteria remain the release checks. Each CHK below is the design-level check that feeds them.

| ID | PRD requirements | Source of the design value | Acceptance check |
|---|---|---|---|
| DEC-DS-01 | FR-001, FR-002, FR-003, FR-005, FR-006, FR-052 | prd-010 palette (2026-12-20); logo red; DEC-DS-02 | **CHK-DS-01.** *Pre:* catalogue built. *Action:* list every colour with its member and source. *Expected:* each colour is in decision 1 with a source FR-052 allows; the accent appears only in the brand mark and the selected row's check, and fills no control; no normal-size text in `#f43c29` in light (FR-005); the primary button appears only on B or R, as a layout choice (SC-020) |
| DEC-DS-02 | FR-052, NFR-002 to NFR-004, FR-053, FR-006 | MIX, REPLACE and PRESS, rounding half up | **CHK-DS-02.** *Pre:* values set. *Action:* rerun each derivation row by its rule; measure every member against every surface in its shown-on set, in L, D, LH and DH, with the targets of decision 2. *Expected:* each row reproduces; no pair is below its target. On-status is measured according to G-11's ruling (SC-002) |
| DEC-DS-03 | FR-054, NFR-006, FR-037, FR-042 | Symbols from the set, names confirmed in the build | **CHK-DS-03.** *Pre:* greyscale. *Action:* show each status, step state and message. *Expected:* each is named from its word and symbol; no accent element uses the octagon; the four ratios are recorded (SC-005, SC-020) |
| DEC-DS-04 | NFR-002, NFR-004, FR-043 | `--primary` and `--primary-foreground`, `:root` and `.dark`; Label large | **CHK-DS-04.** *Pre:* default size. *Action:* measure the primary label's style and contrast in L, D, LH and DH. *Expected:* at least 19 Bold, growing with the setting, and 19 at the phone's smallest text size (G-15); fill `#18181b` with a `#fafafa` label in L and LH, and `#e4e4e7` with a `#18181b` label in D and DH, never the accent; label at least 3:1 by default and at least 4.5:1 under HC, as large text; fill at least 3:1 on B and R, and at least 4.5:1 under HC (SC-002, SC-020) |
| DEC-DS-05 | FR-009, FR-010, NFR-009, FR-055, FR-056 | Inter v4.1 (2024-11-16), OFL-1.1, `rsms/inter` | **CHK-DS-05.** *Pre:* default size. *Action:* measure each style; show a name in a script Inter lacks; record launch. *Expected:* styles match and are at least 11; system-font fallback with no box; no redraw (SC-012, SC-021) |
| DEC-DS-06 | FR-007, NFR-007, NFR-008, FR-008, NFR-011 | Selectrica's own values | **CHK-DS-06.** *Pre:* default size. *Action:* measure targets, gaps and spaces. *Expected:* targets at least 48; gaps at least 8, except touching rows; every space is a step, the field-to-helper, title-to-status and row paddings included; the exempt geometry of decision 6 is excluded; nothing outside the safe areas (SC-001, SC-019) |
| DEC-DS-07 | FR-038, FR-052, FR-012, NFR-004, FR-048 | Lucide 1.94.0, ISC and MIT (Feather-derived icons) | **CHK-DS-07.** *Pre:* licence recorded with its version. *Action:* review every icon at the default size and at AX5. *Expected:* each from the set; meaningful icons at least 3:1 and named; decorative ones hidden; icon-control targets and pressed fills grown with the icon; every stroke is 2 units at 16, 20 and 24; the ISC and MIT notices both ship (SC-020, SC-004, SC-003) |
| DEC-DS-08 | FR-022, FR-023, FR-025, FR-027, FR-028, FR-030, FR-031, FR-033, FR-036, FR-041, FR-042, FR-045, NFR-005, NFR-006 | — | **CHK-DS-08.** *Pre:* catalogue, screen reader on. *Action:* drive each control kind through its matrix states, and each display element kind (step indicator, status label, dated line, detail row, busy indicator, determinate bar, list end) through its states; tap a busy control again; press and slide off; draw pressed and focused rows together; paste a code into the code field; where the phone offers a one-time-code suggestion, accept it. *Expected:* each drawn and announced as specified; labels visible; a lift outside the target does nothing; a busy control ignores every trigger, a pull-to-refresh during a running refresh included, and speaks its busy state again when activated; every control bound to a running action shows busy; a busy control shows no pressed state; pressed shows its inner outline and clears when the finger leaves; a field error clears when the person types, pastes or accepts a suggestion, and stays when the app empties or changes the field, and on focus; the busy indicator measures 16 in the refreshing dated line; a pasted code fills the code field whole; an accepted suggestion fills the whole code; whether a suggestion is offered for a code sent by email is recorded from the device, and is neither a pass nor a fail (FR-036) (SC-004, SC-011, SC-009) |
| DEC-DS-09 | NFR-005, NFR-006 | Text disabled = text secondary | **CHK-DS-09.** *Pre:* greyscale. *Action:* view each disabled control. *Expected:* label at least 4.5:1; dashed outline; announced as unavailable (SC-005) |
| DEC-DS-10 | NFR-010, FR-011, FR-041, FR-045, FR-012 | — | **CHK-DS-10.** *Pre:* iOS AX5 and Android 200%, width 320, portrait and landscape. *Action:* walk SB4. *Expected:* no truncation; no two-way scrolling; icons larger; every control reachable; the app bar scrolls away when it exceeds a quarter of the available height (SC-003) |
| DEC-DS-11 | FR-014 to FR-018, FR-040, FR-051, FR-026 | Focus member | **CHK-DS-11.** *Pre:* hardware keyboard, then switch access, on iOS and Android. *Action:* walk SB5-F4, SB5-F5 and SB3-F2. *Expected:* the indicator of decision 11's table on each kind; the ring is 2 wide at at least 3:1 and never hidden; reading order kept; prompt focus as specified; when a focused control goes, focus moves to a control that takes over its action, or its position in reading order within the same element, and otherwise to the content area's first element, as SB3-F2 shows; focus moves before the announcement; no key combination assigned (SC-010, SC-018, SC-004) |
| DEC-DS-12 | FR-019, FR-021, NFR-012, NFR-013 | — | **CHK-DS-12.** *Pre:* iOS Reduce Motion; Android scale 0, then 0.5; then off. *Action:* record every transition and busy state, and tap during each. *Expected:* no slide, zoom or scale under reduced motion; at 0.5, default motion at half its duration; no flashing; nothing over 5 s except task indicators; taps act at once (SC-006, SC-013) |
| DEC-DS-13 | FR-020, FR-026, FR-030, FR-031, FR-047 | adr-004 PAR-009, extended (proposal) | **CHK-DS-13.** *Pre:* a server answering in 3 s, then in 0.3 s. *Action:* start a refresh with the refresh control, then with the pull gesture, then a pull during a running refresh; start an action; let the app reload by itself. *Expected:* slow: a loading area shows its indicator at once and its text at 1 s; a control keeps its original label until 1 s; the busy state read on focus from the start; at 1 s the label and accessible name become the task text, and one announcement is spoken: the original name, busy, the task text (refresh control: its unchanged name, busy, the dated line's task text); the task text stays until the end, and the name returns afterwards; the load time stays readable throughout and does not move; in SB2-F1 at the default size and a width of 320 with a short load time, the rows do not move at 1 s or at the end (G-17); a refresh from the pull gesture makes the refresh control's announcement at 1 s, and its platform indicator is drawn in text secondary at at least 3:1 in L, D, LH and DH; a pull during a running refresh starts nothing and speaks nothing. Fast: no task text and nothing spoken; a loading area's indicator may show briefly, though a focused busy control reads as busy while it is busy. Automatic reload: nothing (SC-006, SC-004) |
| DEC-DS-14 | FR-024, FR-050, FR-032, FR-034, FR-035, FR-046 | — | **CHK-DS-14.** *Pre:* catalogue. *Action:* drive each content state, each list-end state, an error during a dated state, and a prompt at a width of 320 and at the largest text, in portrait and landscape; dismiss it by back, escape and a scrim tap; wait 60 s. *Expected:* each drawn as specified; the error sits above the warning; messages persist; the prompt keeps its `space-4` margins, shows at least three body lines or scrolls as one, and each dismissal equals Cancel; one-tap refresh present; in greyscale a tester tells the result notice from an error message and from a field error; at a width of 320 with the keyboard open at the default size, the notice, the code field's label, the field and "Sign in" are all visible, and the notice's address is whole; a failed resend leaves the notice and adds an error message (G-16) (SC-008, SC-011, SC-015). **Proposed, not run** (design review): five to eight people who use a phone daily, at least two with large text, on a device in daylight. Condition: the result notice is on screen above the code field (G-16). Task: "Sign in with this email and the code you are given"; the first code is wrong. *Success:* the person reads the error, changes the code before tapping the main button again, and names what went wrong. *Failure:* the person taps the main button again unchanged, or does not mention the error. Two or more failures would lead the design review to propose the field error in Headline with a 24 icon |
| DEC-DS-15 | FR-029, FR-013, FR-044, FR-049 | — | **CHK-DS-16.** *Pre:* a self-hosted address that fails, and a code that is rejected. *Action:* 1. Fail the address check; reject the code. 2. Change the text size and the appearance with text typed and a check running, in the foreground, then in the background, then let the phone end the app and reopen it. *Expected:* 1. The address is kept, and the email is kept (SC-014). 2. Foreground: the text is kept and the check still running. Background: the text is kept, and the check is running or ended with a result that says the input was kept. Ended: the kept text is shown, no check is running, and the check can be started again (SC-007, all three branches) |
| SB1 to SB5 | Their rows above, plus NFR-014, NFR-015, FR-004 | — | **CHK-DS-15.** *Pre:* the build's catalogue and the storyboard screens are rendered (L, D, LH, DH; default and largest sizes where listed). *Action:* review each storyboard frame and catalogue entry against the decision IDs it cites, with its screen-reader column. *Expected:* each matches; the 560 column's line length is measured at Body 17 (G-09); SB5-F6 passes in landscape; no in-app appearance setting appears (SC-011, SC-016, SC-017) |

**Not applicable at design level:** SC-009's device record of an email code suggestion, and SC-018's reference lists, which are observed on a device. The design's part of SC-018 is that it assigns no key combination.

## Consequences

- **adr-013 needs revising** (G-02). Forced by prd-010: its dark page becomes `#101013` and its typeface Inter. This amendment's direction, pending the owner's approval: its light main button becomes `#18181b` with a `#fafafa` label in Label large, 19 bold. Its dark main button stays near-white with a dark label. Its frames are redrawn in its own revision. Its decision 2 also changes, so that taps are taken during the landing (G-03).
- **A 320 check for adr-013's screens.** NFR-011 requires every screen at a width of 320, and adr-013 was not drawn for it. The welcome and address screens are checked at 320, with vertical scrolling allowed and no horizontal scrolling.
- **The phone's launch screen** takes the background member, `#ffffff` or `#101013`.
- **Notices.** The Inter OFL notice, Lucide's ISC notice and the MIT notice for its Feather-derived icons ship with the app.
- **The primary button** appears once per screen or prompt, and only on B or R. It is a dark neutral in light and near-white in dark. The selectrica red appears only in the brand mark and the selected row's check.
- **prd-010 needs the owner's reading or an amendment** (G-02): US-5's "Text on the accent", FR-005's use and basis, Key Entities' accent role and the primary pair that has no role member.
- **Task text should be short** (G-13). The feature documents are asked for task text close to its label's length, because a busy button that grows at 1 s moves what is below it.
- **Values are fixed** to the stylesheets read on 2026-12-20, and matched again on 2026-12-21.
- **Risk: a field, its label and the primary button may not fit with the keyboard open.** At the largest text on a 320-wide phone with the keyboard open, the design review estimates that the label, a one-line field and the primary button need about 290 of height before any message. FR-045 asks for all of them to stay visible, and NFR-010 asks for the largest text. If the build confirms it, the two conflict inside prd-010, and the conflict goes to the owner. Until then it is a risk, not an owner item.
- **Checked on paper only.** Contrast is computed with the WCAG 2.2 formula, and nothing has been seen on a phone.
- **Downstream to revalidate:**
  - adr-013 decisions 2, 16 and 17, its frames, and its screens at a width of 320;
  - prd-010 Key Entities, if G-01 is settled by amendment; its SC-019 reading, if G-12 is; and US-5, FR-005, the accent role and a primary role, if G-02 is;
  - the feature documents' task text;
  - building the design system.

## Open Questions

None of these is settled in this record.

- **G-01 (owner). Pressed and selected fills are not theme-role members.** *Proposal:* add both to the surface role. *Alternative:* no pressed or selected fill.
- **G-02 (owner). adr-013 decision 16 sets other values.** This record follows prd-010 and proposes revising adr-013. The changes are of two kinds:
  - *Forced by prd-010, no ruling needed:* the dark page becomes `#101013` (FR-002); the typeface becomes Inter (FR-009).
  - *Owner direction of 2026-12-21:* greys, black and white, with the selectrica red kept for a few brand accents, because a red main button can read as a destructive action. The dark main button stays adr-013's near-white, `#e4e4e7` with a `#18181b` label. The label is Label large, never below 19 (G-15).
  - *This amendment's direction, pending the owner's approval of it:* the light main button becomes `#18181b` with a `#fafafa` label, the palette's `--primary` pair in `:root`. The accent stays the selectrica red in both themes, used only for the brand mark and the selected row's check (decision 1).
  - **Conflicts with accepted requirements, flagged and not resolved here.** The primary button is carried by a proposed primary fill, pressed and label, outside the accent role. prd-010 is not changed:
    - **prd-010 US-5, scenario "Text on the accent":** "Given a primary button that carries text on the accent colour, when its contrast is measured in light and in dark, then the text meets the contrast the method requires for its size". No primary button carries text on the accent, so the scenario has nothing to measure.
    - **prd-010 FR-005:** "use the selectrica red … as the light value of the accent member, and, in light appearance, use that member only for fills, icons, control boundaries, state indicators and large text". The light value is kept, and the use is narrower than the clause allows, so its letter holds. Its basis, "3:1 is enough for large text, icons and boundaries", which assumed the red main button with a large-text label, no longer applies to any control.
    - **prd-010 Key Entities, Theme roles:** "Accent: accent, accent pressed, accent text, focus" and "The accent is the selectrica red (FR-005)". Accent pressed and on-accent have no 0.0.1 use. The primary fill, pressed and label have no member in the role list, as pressed and selected had none under G-01.
    - **prd-010 FR-053:** it stands as worded, since the accent stays red in dark. Accent text has no 0.0.1 use.
    - **prd-010 FR-054:** it stands. The failed member against the accent measures 1.28, 1.32, 1.00 and 1.03 (decision 3), and the accent no longer sits beside a failure on a button.
    - Each needs the owner either to accept this reading or to amend prd-010.
- **G-03 (owner). adr-013 decision 2 takes no taps during the landing,** against FR-021 and SC-013. *Proposal:* take taps as soon as the choices are drawn.
- **G-04 (research). Lucide's licence, its version and the symbol names.** Recorded from the publisher on 2026-12-21: release 1.94.0, ISC with an MIT part for the Feather-derived icons (decision 7), and current names for every symbol (decision 3). The build confirms each name in the package it uses.
- **G-05 (owner). The logo and the app title** (adr-013 open question 1). Ruled by the owner on 2026-12-21: both are settled in adr-013. This record keeps the "[app title]" placeholder, and nothing in it depends on the answer.
- **G-06 (owner). Unverified inputs.** The owner runs these device checks, or has them run, and rules on the results, including any exception against decision 13 that the pull-indicator questions might raise:
  - dark values not seen on screen;
  - the signed-in web app not compared;
  - the Android contrast setting not located on a device;
  - "Remove animations" not confirmed to set the scale to 0;
  - each platform's own focus indicators (decision 11) not observed;
  - **the words TalkBack and VoiceOver speak**: for a busy button on focus (predicted "Send code, busy, button"), for a selectable row (SB1-F5), whether a change of the focused button's name at 1 s is spoken a second time, and whether a polite announcement is queued after, and a failure announcement interrupts, the speech for a newly focused element (decision 11);
  - **the platform's own pull indicator** (questions only): does it stay for the whole refresh by default on each platform, and how does it sit with the bound controls' busy state and the dated line? Does the app's text-secondary tint take effect on each platform? Does the indicator speak anything itself before 1 s, which would conflict with decision 13's "nothing is spoken before 1 s", and if it does, can the platform's own speech be suppressed? What is the indicator drawn on, on each platform, and if it is drawn on a backing of its own, what contrast does the tint have against it, and how does FR-001 apply to that backing? What does it do with reduced motion on, for SC-006's recording? The owner rules on each answer, including whether any exception against decision 13 is accepted.
- **G-07 (owner). Surfaces, the separator and the primary pair keep their default values under HC.** The primary fill, pressed and label equal their default values in LH and DH, as they meet the HC targets unchanged. The question: may FR-006's "higher-contrast value" equal the default? For surfaces, the owner may prefer derived pure white and black. For the separator, a ruling against would need a derived HC value that still passes against the determinate bar's fill.
- **G-08** is merged into G-11. The ID is kept and not reused.
- **G-09 (design review). The 560 column** stays guidance for the screen documents. Its reason is WCAG 2.2 SC 1.4.8 (AAA, advisory), lines of at most 80 characters: the design review estimates 528 of text at Body 17 holds 60 to 65. It applies wherever the available width exceeds 560 + 2 × `space-4`, and is measured in the catalogue.
- **G-10 (owner, design review). Pressed is shown by colour alone.** Measured: pressed `#f4f4f5` against `#ffffff` is 1.10:1; dark pressed `#2a2a2d` against `#101013` is 1.33:1; primary pressed against the primary fill is 1.02:1 in L and LH (`#161618` on `#18181b`) and 1.03:1 in D and DH (`#e7e7e9` on `#e4e4e7`), so on the primary button the inner outline carries pressed alone. The question for the owner: is momentary touch feedback a "state" under NFR-006 and SC-005? That ruling is a PRD gap. The design review's shape cue (decision 8: a 2-unit inner outline) is adopted as a proposal whatever the ruling, because 1.10:1 feedback is close to invisible in daylight and is the only sign that sliding off cancels a tap (US-2). A scale-down cue is ruled out by SC-006.
- **G-11 (owner). On-status against NFR-003.** No 0.0.1 control draws text on a status fill, but NFR-003 lists the pair without a condition. Measured:
  - L: white on `#ad8200`, 3.52;
  - LH, against 7:1: white on `#db0013` 5.22, on `#1a7d29` 5.24, on `#8a6700` 5.22;
  - DH: `#09090b` on `#ff6568`, 6.93.

  The question: are these pairs measured only where drawn? If they are not, on-status needs values derived per status member.
- **G-12 (owner). SC-019 and drawn geometry.** Decision 6 reads target extension, outline widths and ring geometry as outside SC-019. That reading is a proposal.
- **G-13 (design review). How busy looks.** Resolved by the design review: the four additions are in decision 8 as proposals (full-strength fill, kept width, height that grows and holds, indicator above the label at the largest text). It awaits the owner.
- **G-14 (design review). The prompt's width.** Resolved by the design review: `min(320 × s, available width − 2 × space-4)`, in decision 14. It awaits the owner.
- **G-15 (owner; decision 4). Label large below its default.** Ruled by the owner on 2026-12-21: Label large keeps 19 as its minimum and grows with the setting. FR-010 is read as not requiring a style to shrink below its default.
- **G-16 (design review). The look of a result notice.** The design review's proposal is now in decision 14 (compact form). It awaits the owner.
- **G-17 (design review). The refreshing dated line's layout.** The design review's proposal is now in decision 8b: no reserved space, load time first, and the task text stacks only when it does not fit. It awaits the owner.

## References

- [prd-010](prd-010-design-system.md) - Source: the requirements this record answers, as merged at `08a3e8e`
- [adr-013](adr-013-welcome-screen.md) - Builds on: decisions 2, 16 and 17, and open questions 1 and 2
- [adr-004](adr-004-multica-client.md) - Builds on: PAR-009 and decision 13
- [adr-006](adr-006-clean-room-compatibility.md) - Constraint: the allowed sources for the look
- [logo-square.svg](../assets/logo-square.svg) - Source: the logo red
- Multica website stylesheets, read 2026-12-20 (palette values only, through prd-010)
- Multica home page stylesheets, matched again 2026-12-21, with the SHA-256 digests given under Context
- Inter, `https://github.com/rsms/inter`, release v4.1 of 2024-11-16, SIL Open Font License 1.1 (`LICENSE.txt` at tag `v4.1`)
- Lucide, `https://lucide.dev`, release 1.94.0: the packages' licence field (ISC), and `LICENSE` at tag `1.94.0` in `lucide-icons/lucide` (ISC, with MIT for the Feather-derived icons), read 2026-12-21
- WCAG 2.2, W3C Recommendation of 12 December 2024
