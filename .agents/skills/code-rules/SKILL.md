---
name: code-rules
description: Load the repository's code rules that apply to the work at hand, from docs/code/, reading their frontmatter first and only the ones whose triggers match. Use before planning or writing code, or when asked about the repository's conventions, standards, or design principles. Not for checking finished code; see /code-rules-check
compatibility: Reads files only. Requires the code rules to be kept as Markdown documents in docs/code/ with name and description frontmatter
allowed-tools: Bash(grep *) Read
---

# Code Rules

A repository that uses Lorecraft keeps its code rules, the conventions for how its code
is written, as a corpus in `docs/code/`, one convention or topic per code rule. This skill loads only their frontmatter, and you
choose what to read from it. Selecting well is the whole job: read what the task needs, nothing more.

If `docs/code/` does not exist, say so: the repository has no code rules to load. Its corpus spec, if one
exists, is `docs/__meta__/code.md`; `/docs-rules-creator` sets one up.

## 1. The catalog

Run this first; it is the whole index:

```bash
grep -m 3 -E '^(description|type|scope):' docs/code/*.md
```

Where the repository also keeps architecture decision records in `docs/arch/`, an **accepted** one binds code as
a code rule does: it states how the code is built. List them too, and treat only those whose `status` is
`accepted` as binding:

```bash
grep -r -m 2 -E '^(description|status):' --include='adr-*.md' docs/arch/
```

Each `description` says what its document covers and, where the corpus spec asks for one, a trigger
clause — `Load when …` or similar — naming the situations the document governs. Other fields, such as `type`
or `scope`, are whatever `docs/__meta__/code.md` defines; read its frontmatter section once if their meaning is
not obvious.

## 2. Selecting

Match the task against the trigger clauses, then:

- **Take the most specific match, then load its base chain.** For every hyphen-prefix ancestor of the matched
  filename, read the corresponding existing `.md` document in `docs/code/`, broadest first. For example, a
  match to `ts-effect-schema-decode` loads `ts-effect-schema` first. Skip missing ancestors such as
  `ts` and `ts-effect`. The matched document and its base chain count as one selection.
- **Expect two to four selections.** One is common. A selection includes its matched document and its base
  chain. If more match, check the scope again. Keep every independently applicable rule.
- **Break ties by specificity**: a document scoped to the package or directory being changed over a global
  one, where the frontmatter says which is which.
- **Read nothing adjacent.** If no trigger matches, say so: a gap in the code rules is worth reporting.

Read selections at `docs/code/<name>.md`, or `docs/arch/<name>.md` for a decision record. Do not re-read what is
already in context.

## 3. Code rules that apply to all design work

The `principle-*` code rules govern every change, even when no trigger matches. They are outside the
selection count above. Use every catalog description during design. Read the full document for a
decision it governs, including its checklist and Pragmatism Caveat, before choosing a representation
or justifying an exception. Asked for the principles, read them all and summarise.

For review, follow `/code-rules-check`. Its mandatory checklist pass applies even when the catalog
suggests no problem.

## 4. Applying

The code rules are the repository's decisions, and they outrank general practice and your defaults. Where one
seems wrong for the task, follow it and raise the conflict; do not silently deviate. Each code rule usually
ends with a checklist: hold it while writing, since `/code-rules-check` checks the result against it.
