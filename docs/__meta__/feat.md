---
name: "feat"
description: "Feature documentation corpus spec. Load when creating or editing feat docs in docs/feat/"
type: "meta"
scope: "global"
---

# Feature Documentation Format

**MANDATORY for ALL feat docs in `docs/feat/`**

## Table of Contents

1. [Core Principles](#1-core-principles)
2. [Frontmatter Requirements](#2-frontmatter-requirements)
3. [Naming Schema](#3-naming-schema)
4. [Document Structure](#4-document-structure)
5. [Content Guidelines](#5-content-guidelines)
6. [Word Caps and Token Budget](#6-word-caps-and-token-budget)
7. [Template](#7-template)
8. [Checklist](#8-checklist)

---

## 1. Core Principles

The corpus in `docs/feat/` is **the feature documentation**; a single member of it is a **feat doc**.
A feat doc describes something this app provides — a screen, an action a user takes on it, a setting, a
notification — at the level a reader needs to use it, not at the level a reader needs to modify it.
It documents behavior a user can invoke or observe on their phone. Internal architecture and helpers without
such a surface belong in `docs/code/` or `docs/arch/`, and get no feat doc; the schema a response is decoded
with is one example.

The examples in this spec are illustrative: they show the shape of a document in selectrica's subject matter, and
describe no feature selectrica has.

### The Corpus Grows With Features

`docs/feat/` may begin empty, but each implemented feature is documented there in the change that ships it.
The corpus describes existing behavior; it does not reserve names for planned features.

Do not seed the corpus with documents for features that do not exist. A feat doc describing
unimplemented behaviour is indistinguishable from a feat doc describing broken behaviour.

### Feat Docs Describe Shipped Behaviour

Merged implementation and its tests establish what a feature does; its feat doc describes that behaviour for a
reader, and is kept accurate.

- A change that alters a feature's behaviour updates its feat doc in the same pull request
- If code behaves differently than documented, investigate which one matches the intended behaviour, then fix the
  code or the document; neither is presumed right
- Outdated documents are a defect

### Describe Behaviour, Not Implementation

Feat docs describe **what** a feature does and **why** it exists at an architectural level. They are
not meant to document implementation internals — instead, they reference source files and let the code speak
for itself.

- Focus on capabilities, behaviour, and integration points
- Use the Code References section to list source file references, not to explain code logic
- When tempted to describe an algorithm, a data structure, or a signature in detail, add a source file
  reference instead

The dividing line is who the reader is. Someone deciding whether the app can do what they need reads a
feat doc; someone changing how a screen loads its data reads the module. A feat doc that
transcribes the data flow has taken on a second reason to change and will drift from the module on the first
refactor.

### One Document, One Subject

**A feat doc has exactly one reason to change.** Split by subject, not by size: a document that
covers both the inbox list and the notifications sent for it is rewritten whenever
either changes, and neither change can be reviewed on its own.

Decide a document's home by asking what would force it to be rewritten:

| The document changes when…                 | It belongs in…                             |
|--------------------------------------------|--------------------------------------------|
| A screen gains or drops an action          | The document for that action               |
| A screen changes what it shows             | The document for that screen               |
| An error message changes wording           | The document for the action that fails     |
| A setting changes what it accepts          | The document for that setting              |

Siblings **link**; they do not restate. A behaviour documented twice has two places to rot and no authority
when they disagree.

### Feat Docs Describe What Exists

A feat doc describes behaviour that **exists in this repository**, not behaviour that is planned.

- Do not document a screen, an action, or a setting the app does not have
- Do not carry a "coming soon" section; an unbuilt feature has no document
- If a document claims a capability the code lacks, one of the two is a bug — fix the code or delete the
  claim in the same change

### A Document's Path Selects Its Specs

Nothing registers a feat doc with a spec: the document's own path resolves them.

**This spec is the base layer.** It governs every document at `docs/feat/<name>.md`, through two
files in `docs/__meta__/`:

| File | Governs | Read by |
|---|---|---|
| `feat.md` | Everything. This document is the authority | A person, and an agent before it writes |
| `feat.spec.json` | The frontmatter fields under its `frontmatter` key; the section outline, its order, the caps, the token budget | `lorecraft check` |

A **namespace layer** adds to that base for a group of documents: `feat-<namespace>.md` states its rules in
prose, and `feat-<namespace>.spec.json` beside it holds the parts a check
can decide. A layer applies when the namespace equals the document's name or is a hyphen-delimited prefix of
it, and may span several segments: `feat-<a>-<b>` governs `<a>-<b>.md` and `<a>-<b>-*.md`. Every layer is
applied on its own, broad to narrow, so a layer states only what it adds: it can require a section the base
leaves optional, narrow a field, or tighten a cap, and it cannot release a document from anything this base
says. Add a layer when a naming group genuinely shares rules the rest of the corpus does not; a rule that
holds for one group stays out of this file rather than becoming a condition inside it.

The per-type section rules in [§4](#4-document-structure) have no machine-checkable form: a spec
file is selected by the document's path, never by its `type`, and `feat.spec.json` asks no questions
about the document it is applied to. They are checked by review against the [checklist](#8-checklist).

The rules run together as `just check-docs`. Read the relationship in either direction from the shell:

```bash
ls docs/feat/*.md       # from a spec, the documents it governs
ls docs/__meta__/feat*  # from a document, the specs that govern it
```

**Prose and schema are one rule set in two forms.** When a rule here changes, change the JSON companion in
the same commit, or the corpus starts accepting what this document forbids.

### Discoverability Through Frontmatter

Feat docs use YAML frontmatter for lazy loading - agents query frontmatter to determine which
documents to load based on the question in front of them, rather than reading the corpus up front.

### Avoid Context Bloat

Keep feat docs focused and concise. Agent entrypoint documents should NOT hardcode feature lists -
use dynamic discovery instead. A word written here is paid for on every task that touches the subject, which
is what [§6](#6-word-caps-and-token-budget) puts a number on.

---

## 2. Frontmatter Requirements

The rules in this section are held in machine-checkable form under the `frontmatter` key of
[feat.spec.json](feat.spec.json), which `just check-docs` runs against every document in the corpus.

**CRITICAL**: Every feat doc MUST begin with valid YAML frontmatter:

```yaml
---
name: "feature-name-kebab-case"
description: "What it explains + when to load it"
type: "meta|feature|component"
maturity: "stable|experimental|unstable|development"
components: "prefix:name,prefix:name"
---
```

**All five values are double-quoted**, as the block above writes them. YAML accepts a bare `type: feature`,
so the two forms coexist happily and drift apart silently; one form means a diff on a field is always a
change of value, never a change of style. The schema cannot see quoting — a YAML parse has already discarded
it — so this one is verified by reading.

### Field Requirements

| Field         | Required | Format                            | Description                                                         |
|---------------|----------|-----------------------------------|---------------------------------------------------------------------|
| `name`        | YES      | `^[a-z0-9]+(-[a-z0-9]+)*$`        | Unique identifier matching filename (minus .md)                     |
| `description` | YES      | Single line, succinct             | Discovery-optimized description (see guidelines below)              |
| `type`        | YES      | `meta`, `feature`, or `component` | Document classification (see Type Definitions below)                |
| `maturity`    | YES      | enum                              | Feature maturity: `stable`, `experimental`, `unstable`, `development` |
| `components`  | YES      | Prefixed, comma-separated         | The modules behind the feature, each with a type prefix              |

### Why Maturity Is Not `status`

`status` is reserved for the lifecycle of the *document*: `draft`, `stable`, or `deprecated`. Feature maturity
is a property of the *feature*, and its `stable` means something else entirely — a feature can be
`development` while the document describing it is finished and accurate.

Overloading one key with two vocabularies would make `status: "stable"` ambiguous. The maturity ladder
therefore lives under its own key, and `status` keeps naming the lifecycle of the document, as it does for a
code rule.

### Optional Fields Record Status And Provenance

Beyond the five required fields a feat doc MAY carry three optional ones, the same three a code rule may
carry ([code.md §2](code.md#2-frontmatter-requirements)):

| Field       | Format                               | Records                                              |
|-------------|--------------------------------------|------------------------------------------------------|
| `status`    | `draft`, `stable`, or `deprecated`   | The lifecycle of the document; absent means `stable` |
| `generated` | A mapping: `by`, and optionally `at` | How the current content was produced                 |
| `verified`  | A list of such mappings              | Who has since checked the document against the code  |

`by` is `<producer>/<version>`, `human:<id>` or `process:<id>`, and `at` is an ISO 8601 instant with an explicit
UTC offset. No other field is accepted.

### Type Definitions

| Type | Purpose | Characteristics |
|------|---------|-----------------|
| `meta` | Groups related features/concepts | High-level overview, no Usage section |
| `feature` | Documents a user-facing capability | What a user can do, requires Usage section with examples |
| `component` | Documents a software component | Internal architecture, requires Code References section |

**meta documents:**
- Describe a domain or capability group, such as the screens for a workspace's issues
- Provide conceptual foundation and terminology
- MUST NOT carry a Usage or a Code References section (concrete usage and code live in its extensions)

**feature documents:**
- Describe capabilities a user of this app invokes
- Focus on "what can a user do" and "how do they do it"
- MUST include a Usage section with working examples
- May link to related features, to the components that implement them, and to its base

**component documents:**
- Describe an internal building block — a module, a service, the API client
- Focus on architecture, responsibilities, and integration
- MUST include a Code References section with source files
- May link to related components, to features, and to its base

### Maturity Definitions

The `maturity` field indicates the maturity and stability of the feature a document describes:

| Maturity       | Work-in-Progress | Quality                   | Notes                                                                                |
|----------------|------------------|---------------------------|--------------------------------------------------------------------------------------|
| `stable`       | Production Ready | GA (General Availability) | Breaking changes require a deprecation cycle; fully tested and documented            |
| `experimental` | Minor            | Dev Preview               | Functional but the interface may change between releases; suitable for evaluation    |
| `unstable`     | Active           | Alpha                     | Implemented but has sharp edges or incomplete areas; expect significant changes      |
| `development`  | Heavy            | N/A                       | Under active design; details may change or the feature may be removed                |

#### State Progression

Features progress through maturity states:

```
development ─> unstable ─> experimental ─> stable
```

**Progression criteria:**

- **development → unstable**: Core functionality implemented, basic tests pass
- **unstable → experimental**: Interface stabilizing, documentation complete, integration tests pass
- **experimental → stable**: Production testing complete, no breaking changes planned

**Regression**: A feature may regress if a critical bug is found, if significant refactoring is needed, or
if an interface redesign becomes necessary.

`maturity` is not a release note. It states where the feature stands today; it does not narrate how it got
there, and a version number never appears in it.

A feat doc describes only what a user should use. Deprecated functionality — a deprecated screen, action
or setting — does not appear in it, not even marked as deprecated; the release notes carry it until it is
removed.

### Component Prefixes (MANDATORY)

The `components` field names the things a change to this feature would touch. Every entry MUST carry the
one prefix in use:

| Prefix   | Names                    | Spelling                      | Example          |
|----------|--------------------------|-------------------------------|------------------|
| `module:` | A module of the app | Its directory under `src/`, kebab-case | `module:api` |

A `module:` entry names a module and nothing deeper: a file under `src/api/` is `module:api`. The
files inside a module are renamed and split as its code changes, while the module a feature lives in is not, so
a deeper entry goes stale on a refactor that leaves the feature alone. The Code References section names the
files.

**Example:**
```yaml
components: "module:api"
```

The schema enforces the prefix and the character set of each entry. That an entry names a module the app
holds is verified by reading.

### Description Guidelines

Write descriptions optimized for dynamic discovery. Unlike skills, which are executed, feat docs are
loaded to answer questions and to navigate the repository. Your description must answer two questions:

1. **What does this document explain?** - List the specific capabilities or concepts covered
2. **When should an agent load it?** - Include trigger terms via a "Load when" clause

**Requirements:**
- Written in third person (no "I" or "you")
- Include a "Load when" clause with trigger conditions
- Be specific - avoid vague words like "overview", "various", "handles"
- No ending period

**Examples:**
- ✅ `"Which inbox items are listed, and how one is filtered out. Load when changing the inbox or debugging a missing item"`
- ✅ `"Signing in to a workspace and the error a rejected token reports. Load when a request fails authentication"`
- ✅ `"What the app shows offline and how it says the data is stale. Load when a screen loads data from the API"`
- ❌ `"Overview of the screens"` (vague, no trigger)
- ❌ `"Handles various errors"` (vague, no specifics)

### Discovery Command

The discovery command extracts the frontmatter fields of every feat doc for lazy loading:

```bash
grep -m 4 -E '^(description|type|maturity|components):' docs/feat/*.md
```

---

## 3. Naming Schema

Feature names follow a hierarchical pattern from broad domain to specific feature:

**Pattern:** `<domain>-<subdomain>-<variant>`

The first kebab-case segment is the **domain**. A namespace layer in `docs/__meta__/` matches the domain, or
any longer leading run of segments ([§1](#1-core-principles)). Files sharing a domain sort together and are
found by one glob.

### Examples by Domain

The names below are illustrative: they show the shape of a hierarchy, not features selectrica has.

**Inbox features:**
```
inbox                         # Meta: what needs the member's attention
└── inbox-list                # Which items the inbox lists
    ├── inbox-list-filter     # Narrowing the list to one kind of item
    └── inbox-list-archive    # Archiving an item off the list
```

A domain with a namespace layer takes its naming from that layer, which may tie the segments after the domain
to something outside the corpus, such as a screen's route. Read `docs/__meta__/feat-<domain>.md` before naming a
document in such a domain.

### Naming Rules

1. **Use kebab-case** - All lowercase, words separated by hyphens
2. **Domain first** - Start with the broad capability area
3. **Progressively specific** - Add specificity with each segment
4. **Match filename** - The `name` field must match the filename (minus .md)
5. **Alphabetical grouping** - Related features sort together
6. **Flat directory** - Every document lives at the root of `docs/feat/`; the hierarchy is in the name, not
   in subdirectories, because the spec layers resolve on the filename, and the checks ignore a file
   placed in a subdirectory rather than report it
7. **Never `index` or `log`** — `index.md` and `log.md` are reserved at every level of `docs/`; neither may name a
   document in this corpus

### Benefits

- **Discoverable** - Searching "inbox" finds every inbox feature
- **Hierarchical** - An extension references its base for shared context
- **Scalable** - A new feature slots into the existing hierarchy without moving anything
- **Organized** - Natural grouping when listing files

---

## 4. Document Structure

The section order below is held in machine-checkable form in [feat.spec.json](feat.spec.json)
([§1](#1-core-principles)). Which sections each type requires or forbids is not: review checks it against
the [checklist](#8-checklist).

### Required Sections by Type

Different document types have different required sections:

| Section | meta | feature | component |
|---------|:----:|:-------:|:---------:|
| H1 Title | ✓ | ✓ | ✓ |
| Summary | ✓ | ✓ | ✓ |
| Table of Contents | ✓ | ✓ | ✓ |
| Key Concepts | ✓ | ✓ | ✓ |
| Architecture | optional | optional | optional |
| Configuration | optional | optional | optional |
| Usage | ✗ | ✓ | optional |
| Limitations | optional | optional | optional |
| References | optional | optional | optional |
| Code References | ✗ | optional | ✓ |

**Section descriptions:**

1. **H1 Title** - Human-readable feature name, and the only H1 in the document
2. **Summary** - 2-4 sentences expanding on the frontmatter description
3. **Table of Contents** - Links to the sections below it
4. **Key Concepts** - The terms this document uses, defined once
5. **Architecture** - How the feature fits together: data flow, component interaction
6. **Configuration** - Options, defaults, and where they are read from
7. **Usage** - How to invoke the feature, with examples that run
8. **Limitations** - Known constraints
9. **References** - Cross-references to other feat docs, and to the PRD and ADRs the feature comes from
10. **Code References** - The source files behind the feature: references into the code, not an explanation
    of it. Each entry is one line, never wrapped, however long, so a path and its note stay one grep hit

### Section Order

**The order in the table above is the order on the page.** Summary, Table of Contents and Key Concepts open
every document, in that order. References and Code References close it, in that order, and nothing follows
them: both are references, one to other documents and one to the code, so they sit together after everything
a reader needs to use the feature. The optional sections between keep their relative order whether or not each
is present, so two documents that carry different subsets still read the same way.

A document may add a section of its own — a settings reference, a table of error messages — and those go after
Limitations and before References. A section written out of that order is reported against this
section, by name.

### Optional Sections

**CRITICAL**: No empty sections allowed. If you include a section header, it must have content. Omit optional
sections entirely rather than leaving them empty. A required section is not satisfied by a bare heading.

### References Section Format

Use a simple list, with the relationship named before the description:

```markdown
## References

- [inbox-list](inbox-list.md) - Base: which items the inbox lists
- [offline](offline.md) - Dependency: what the filter shows without a connection
- [inbox-list-archive](inbox-list-archive.md) - Related: taking an item off the list instead of hiding it
- [prd-007](../arch/prd-007-push-notifications.md) - Source: the requirements the filter answers
```

**Relationship types:** `Dependency`, `Alternative`, `Related`, `Extended by`, `Base`, `Source`

`Source` names a PRD or an ADR in `docs/arch/` that the feature comes from. The link goes one way: no
architecture document links a feat doc, so a feat doc never expects one to name it back. What the feat doc
describes is what shipped; the PRD and ADRs record what was required and decided before it did.

**No feat doc cites an issue or a pull request**, under References or inline, by link or by number. An issue
tracks work, and a feat doc describes what exists; what a feature does is stated in the feat doc itself.

### Reference Direction Rules

A document's **base** is the document whose name is the longest hyphen-delimited prefix of its own name that
exists in the corpus, and the document is an **extension** of it: `inbox-list.md` is the base of
`inbox-list-filter.md`, and `inbox.md` the base of `inbox-list.md`.
The shorter name is always the base, the rule a spec's namespace follows once its corpus prefix is
set aside. A base is usually a `meta` document, but a `feature` can be the base of the features that extend
it, when what it documents works on its own and each extension adds to it.

Reference rules depend on document type:

| From Type   | Can Link To                                                  |
|-------------|--------------------------------------------------------------|
| `meta`      | Its base, and other meta documents at the same level         |
| `feature`   | Its base, sibling features, related components               |
| `component` | Its base, related features, the components it contains       |

**Key principles:**
- ✅ Every document except the top of a domain links UP to its base, with the `Base` relationship
- ✅ No document links DOWN to its extensions, whatever its type: a base does not know what extends it
- ✅ The one exception: a **component** document MAY link to the components it contains

**This rule applies to:**
- The References section
- Inline links in prose
- Links in Architecture diagrams or tables
- Any markdown link `[text](file.md)` pointing to a feat doc

**Rationale**: a base is written without knowing what extends it, so adding, renaming or removing an extension
never edits the base or leaves a list to go stale. `lorecraft check` reports a breach as `LC505` or `LC506`.

**Examples:**
- ✅ `inbox-list.md` (feature) → `inbox.md` (meta) — extension to base
- ✅ `inbox-list-filter.md` (feature) → `inbox-list.md` (feature) — extension to base
- ✅ `sync.md` (component) → `inbox-list.md` (feature) — component to the feature it serves
- ❌ `inbox-list.md` (feature) → `inbox-list-filter.md` (feature) — FORBIDDEN: base to extension
- ❌ `inbox.md` (meta) → lists every `inbox-*.md` — FORBIDDEN: base to extension, and an inventory besides

Which sibling or component a document may link to is a judgment the checker does not make. It is on the author,
and on review.

---

## 5. Content Guidelines

### DO

- Keep descriptions focused and actionable
- Reference specific modules and files with paths, in the Code References section
- Include examples a user can follow, step by step, on the screens they name
- Use the terminology defined in Key Concepts, and define each term once

### DON'T

- Mention how selectrica is developed: no `just` recipe, CI job or contributor skill. A feat doc is
  read by someone using selectrica, and what a contributor runs lives in `AGENTS.md` and the skills
- Duplicate content from `docs/code/` (link instead)
- Explain code logic; name the source file and let the code speak
- Restate a sibling's or the base's behaviour (link instead)
- Hardcode paths that change frequently
- Add speculative or planned features
- Narrate a migration, or argue the case for a decision already made
- Record dependency versions, release status, or benchmark figures
- Use vague descriptions ("various", "multiple", "etc.")
- Leave an optional section empty (omit it instead)

---

## 6. Word Caps and Token Budget

A feat doc is loaded into an agent's context on demand, and read by people too. Two measures in
[feat.spec.json](feat.spec.json) keep it fit for both, and `lorecraft check`, run by `just check-docs`,
reports what is over. A namespace layer can only tighten them.

**Word caps keep each section concise**, for the person reading it. A word is whitespace-delimited text outside fenced code blocks and outside table rows. Code and tables cost no
words: they are the examples and the reference material a feat doc exists to hold, and charging for
them would push an author toward prose where a table is clearer. Table of Contents, References and
Code References carry no cap — each is a list of links whose length is a function of the document, not a
choice.

**A token budget keeps the document cheap to load**, for the agent reading it. It covers the whole
file, frontmatter, code and tables included, since an agent pays for every character, and counts OpenAI's
`o200k_base` tokens whichever agent reads it.

A section over its cap or a document over its budget is a signal about structure, not an invitation to compress.
Split the subject into two documents ([§1](#1-core-principles)), move the detail into the module it describes,
or replace a paragraph with the table it was describing.

---

## 7. Template

Use this template when creating a new feat doc:

````markdown
---
name: "{{feature-name-kebab-case}}"
description: "{{What it explains + Load when [trigger conditions], third person, no period}}"
type: "{{meta|feature|component}}"
maturity: "{{stable|experimental|unstable|development}}"
components: "{{module:name,module:name}}"
---

# {{Feature Title - Human Readable}}

## Summary

{{2-4 sentences providing more context than the frontmatter description.
What this feature does, why it exists, and its primary use.}}

## Table of Contents

1. [Key Concepts](#key-concepts)
2. [Architecture](#architecture) {{if the flow is not obvious from usage}}
3. [Configuration](#configuration) {{if applicable}}
4. [Usage](#usage) {{REQUIRED for feature, optional for component, forbidden for meta}}
5. [Limitations](#limitations) {{if applicable}}
6. [References](#references) {{if cross-referencing - follow the direction rules}}
7. [Code References](#code-references) {{REQUIRED for component, optional for feature, forbidden for meta}}

## Key Concepts

{{Define the 3-5 terms this document uses throughout:}}

- **Term**: What this term means here, in one line
- **Term**: What this term means here, in one line

## Architecture {{OPTIONAL}}

{{How the pieces fit together. Include this section when the feature has a flow worth
naming or an interaction that usage examples do not show. Omit it when usage is
self-explanatory.}}

### Resolution Flow {{or Data Flow, Component Interaction, etc.}}

1. Step one of the flow
2. Step two of the flow
3. Step three of the flow

## Configuration {{OPTIONAL}}

| Setting | Default | Description |
|---------|---------|-------------|
| option_name | default_value | What this option controls |

## Usage

### Basic Usage

1. {{The step a user takes, on the screen they take it}}
2. {{What the app shows in answer}}

### Advanced Usage {{if applicable}}

1. {{A second walk-through that shows something the first does not}}

## Limitations {{OPTIONAL}}

- Limitation one
- Limitation two

## References {{OPTIONAL}}

- [feature-name](feature-name.md) - Relationship: Brief description
- [another-feature](another-feature.md) - Relationship: Brief description

## Code References {{OPTIONAL}}

{{The source files behind the feature, one entry per line, never wrapped. Name files; do not explain their logic.}}

- `src/{{module}}/{{path/to/file.ts}}` - How this file relates to the feature
````

---

## 8. Checklist

Before committing a feat doc:

### Frontmatter

- [ ] Valid YAML frontmatter with opening and closing `---`
- [ ] All five values are double-quoted
- [ ] `name` is kebab-case and matches the filename (minus .md)
- [ ] `type` is one of: `meta`, `feature`, `component`
- [ ] `maturity` is one of: `stable`, `experimental`, `unstable`, `development`
- [ ] `maturity` reflects where the feature stands today, and names no version
- [ ] An optional `status` is `draft`, `stable` or `deprecated`; `generated` and each `verified` entry carry a `by`
- [ ] No deprecated screen, action or setting appears anywhere in the document
- [ ] `description` says what it covers and includes a "Load when" clause (no ending period)
- [ ] `components` entries all use `module:`, spelled as [§2](#2-frontmatter-requirements) requires
- [ ] Every `module:` entry names a module the app holds

### Structure

- [ ] One H1 title, human readable, before any section
- [ ] Summary (2-4 sentences), then Table of Contents, then Key Concepts
- [ ] **If type=feature**: a Usage section with examples that run (REQUIRED)
- [ ] **If type=component**: a Code References section naming source files (REQUIRED)
- [ ] **If type=meta**: no Usage and no Code References section
- [ ] Optional sections appear in the order [§4](#4-document-structure) fixes
- [ ] Any section the document invents sits after Limitations and before References
- [ ] References and Code References, when present, close the document in that order
- [ ] Each Code References entry is on one line, however long, so a file path and its note never split
- [ ] No empty sections (omit an optional section rather than leaving it empty)

### Cross-References

- [ ] References use the defined relationship types (`Dependency`, `Alternative`, `Related`, `Extended by`, `Base`,
      `Source`)
- [ ] A `Source` entry links a PRD or an ADR in `docs/arch/`, and no other relationship does
- [ ] The document cites no issue or pull request, in the References section or inline
- [ ] The document links UP to its base with `Base`, unless it is the top of its domain
- [ ] The document does NOT link to its extensions, in the References section or inline; only a **component** MAY link to the components it contains

### Content

- [ ] Every behaviour documented exists in this repository today
- [ ] The document describes behaviour, not code logic; internals are a file reference
- [ ] The document has one subject — a single reason to change
- [ ] No behaviour is restated from a sibling or from `docs/code/` (linked instead)
- [ ] Examples are accurate, and every screen and action shown is one the app has
- [ ] Nothing describes how selectrica is developed: no `just` recipe, CI job or contributor skill
- [ ] No dependency version, release status, benchmark figure, or migration narrative appears
- [ ] Terminology matches the Key Concepts section

### Budget

- [ ] The document is within the word caps and the token budget in [§6](#6-word-caps-and-token-budget)
- [ ] A section that ran over was split or moved, not compressed into unreadable prose

### Discovery

- [ ] The description is optimized for agent discovery
- [ ] The document is found by the discovery command in [§2](#2-frontmatter-requirements)
- [ ] Trigger conditions are clear and specific

### Review

Run `just check-docs` before committing, and read this checklist against the document by hand: the checks
cover frontmatter, section outline and length, and nothing else. Reference direction, whether a Summary
actually summarizes, and whether a document has one subject are judgment calls that stay with the author and
the reviewer.

## References

- [meta](meta.md) - Extends: Base meta corpus specification
