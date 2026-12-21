---
name: "docs-readme"
description: "Narrative entry point to the selectrica documentation, stating how it is organized and where to find what governs it. Load when orienting in docs/ or deciding where a document belongs"
type: "meta"
---

# selectrica Documentation

Start with the [first release](arch/prd-007-first-release-agents.md). For work inside approved scope,
put the goal and observable checks in the issue. Reuse the brief. Only changes to trust, phone storage
or compatibility need a [decision record](../AGENTS.md#brief-led-changes).

Each directory here is a corpus, governed by the spec of the same name in [`__meta__/`](__meta__/) and by the
namespace specs that continue that name. Each spec states what its corpus holds, and `lorecraft inspect` lists
the corpora, their documents and the specs that govern each.

[AGENTS.md](../AGENTS.md) states which corpora are authoritative.

## See Also

- **[Project README](../README.md)** - Project overview
- **[AGENTS.md](../AGENTS.md)** - Technical overview for AI assistants and contributors
