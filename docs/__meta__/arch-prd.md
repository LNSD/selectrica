---
name: "arch-prd"
description: "Structure template for `docs/arch/prd-*.md` product requirements documents, one per release, each stating what the release must do, for whom and why. Load when writing or reviewing a PRD in docs/arch/"
type: "meta"
scope: "global"
---

# Product Requirements Document Spec

**Applies to every document in `docs/arch/` named `prd-*.md`.** The namespace also matches a bare `prd.md`, and
no such file may exist: every PRD is about one release, and its name says which. It is a namespace layer on the
[arch](arch.md) corpus spec, and states only what it adds to it. Its machine-checkable half is
[arch-prd.spec.json](arch-prd.spec.json), applied on its own beside the corpus file.

## 1. Naming

Use one `prd-<NNN>-<release>.md` per release. A feature inside its scope needs only an issue with a goal
and observable checks. Change the brief if the release promise changes.

## 2. Frontmatter

Use `type: "prd"` and start in `draft`. Keep owner approval explicit. Mark it `approved` once the
implementation has landed, the owner agrees and release questions are settled. Freeze it when `shipped`
or `dropped`.

## 3. Sections

Write for someone deciding what to ship. Aim for a page. Describe each outcome once in plain language.
Use headings for links. Keep existing identifiers where another document or test relies on them.

- **Problem** names the person, the obstacle and why it matters.
- **Scope** walks through the experience, including waiting, losing connectivity and recovery. Say what can wait.
- **Acceptance** gives a few observable checks that distinguish a useful release from a broken one.
- **Open Questions** is optional. Include only unresolved choices that affect delivery.

Leave implementation choices to the change. Record consequential decisions under
[Brief-Led Changes](../../AGENTS.md#brief-led-changes). Skip parallel stories, numbered requirements
and coverage tables that repeat the checks.

## 4. Template

```markdown
---
name: "prd-016-inbox"
description: "Members can see which agents need a reply while away from their desk."
type: "prd"
status: "draft"
---

# Check the inbox

## Problem

A member away from their desk can miss a request that blocks an agent.

## Scope

Show waiting requests, most recent first. Keep the last list readable offline. Replies can wait.

## Acceptance

- Open offline after a successful load. The same requests and their age are visible.
- Reconnect and refresh. Resolved requests disappear.

## References

- [Phone experience](../../AGENTS.md#the-goal-the-experience-on-a-phone) — Source for offline behaviour
```

## 5. Checklist

- [ ] The brief covers one release and makes the scope boundary clear.
- [ ] A reader can check the outcomes on a phone, including failure and recovery.
- [ ] Approval reflects the owner's decision and no release question remains at approval.

## References

- [arch](arch.md) - Extends: Base architecture corpus spec
