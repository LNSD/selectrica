---
name: "module-client-server-release"
description: "The @server doc-comment tag that records, beside each part of the Multica server's contract the client relies on, the Multica release that introduced or deprecated it, and the forms that let just check-releases find each part. Load when adding or changing a call, a request or reply schema, a capability flag, a header, a failure code or a live-connection message in src/client/"
type: "module"
scope: "module:client"
---

# Recorded Server Releases

## Rule

Each part of the server's contract the client relies on carries, in its own doc comment, the Multica release in
which it arrived, as an `@server` tag. The tag's text is the entry in the decision record's own wording, always
with the product name, so that it cannot be read as a release of this app:

- `@server since Multica vX.Y.Z` for a confirmed release, with no mark.
- `@server present by Multica vX.Y.Z, unconfirmed (<evidence>)` for the earliest verified release, with the
  evidence it rests on.
- A second tag, only where the server's source marks the part deprecated:
  `@server deprecated since Multica vX.Y.Z, replaced by <what>`, or
  `@server deprecated by Multica vX.Y.Z, unconfirmed (<evidence>), no replacement`.

Never use `@since` or `@deprecated`: editors and linters read those as statements about this app's own code. A
field, an enum value or a parameter carries a tag of its own only when it arrived later than the shape, value set
or route it belongs to. A recorded release is documentation: no code reads it, compares it with the server's
version or shows it.

A route's releases and outcomes are written in the pull request that adds it, not in a document first (adr-006
decisions 9 and 13). That pull request reads the server at the two bound commits and adds the call, its schemas,
their `@server` tags citing the upstream commit read, the route's outcome list and its recorded exchanges in
`test/exchanges/` together; its review accepts them. The rows already in adr-004 decisions 29 to 31 stay as
written, and a new route adds none there.

A call uses a route only if the route exists at the lower bound of the supported range, or a server declaration
covers it (adr-006 decision 9, REQ-COMPAT-007). `just check-releases` reads the lower bound from
`multica-releases.json` (decision 16, REQ-PIN-007) and compares each call's recorded release with it, "present by"
entries included:

- a release at or below the lower bound passes, so raising the bound allows a newer call with no edit to the code;
- a later release fails, naming the call, its release and the lower bound, unless the call carries
  `@server covered by \`<declaration>\` in docs/arch/<document>.md`: the server declaration that covers the route
  and the document that maps the declaration to it. The check requires both, and that the document exists; the
  document's review judges the mapping.

Only calls are compared. A later capability flag, header or failure code is not a failure: the client works
without it, and its tag says since when it can appear.

`just check-releases` parses the source, never runs it, and fails for a part with no tag or a malformed one. It
finds a part by its form, so write each part in that form:

| Part | Form, and where the tag sits |
|---|---|
| Call | A top-level constant whose value builds the request with `HttpClientRequest.get` and its siblings |
| Schema | A top-level constant whose value is `Schema.Struct(…)` |
| Capability flag | A `*_supported` member of a `Schema.Struct`; the tag sits on the member |
| Header | A top-level string constant named `…Header`, used wherever the header is sent or read; `Authorization: Bearer` is a top-level `authorizationHeader` function whose only call is `HttpClientRequest.bearerToken` |
| Failure code | A top-level string constant named `…Code`, used wherever the code is matched |

```ts
// ❌ Bad — the header name is written in place, so the check cannot find it, and the release sits in a
// comment nobody can tell from prose.
// Added in 0.3.0.
const inProject = (projectId: string) => HttpClientRequest.setHeader('X-Project-ID', projectId);
```

```ts
// ✅ Good — the constant is the one place the name is written, and its tag names the server's release.
/** @server since Multica v0.3.0 */
const projectIdHeader = 'X-Project-ID';

const inProject = (projectId: string) => HttpClientRequest.setHeader(projectIdHeader, projectId);
```

```ts
// ✅ Good — the route is newer than the lower bound, and a declaration a document maps to it covers it.
/**
 * @server since Multica v0.16.0
 * @server covered by `inbox_snooze_supported` in docs/arch/prd-NNN-inbox.md
 */
const snooze = HttpClientRequest.post('/api/inbox/snooze');
```

```ts
// ✅ Good — the flag arrived after the reply it sits in, so it carries its own entry.
/** @server since Multica v0.2.0 */
const ProjectConfig = Schema.Struct({
  /** @server present by Multica v0.6.0, unconfirmed (no release before it was searched) */
  project_templates_supported: Schema.optionalKey(Schema.Boolean),
});
```

## Checklist

Before committing code, verify:

- [ ] A new route's tags, outcome list and recorded exchanges arrive in the pull request that adds the call
- [ ] Each new call, schema, capability flag, header and failure code is written in the form the check finds
- [ ] Its `@server` tag names the Multica release with the product name, "since" when confirmed and "present
      by … , unconfirmed" with its evidence otherwise
- [ ] Each new call's release is at or below the lower bound in `multica-releases.json`, or the call carries
      `@server covered by \`<declaration>\` in docs/arch/<document>.md` naming the declaration and the document
      that maps it to the route
- [ ] A field, enum value or parameter carries its own tag only when it arrived later than its shape or route
- [ ] A deprecation is tagged only where the server marks it, with what replaces it or "no replacement"
- [ ] No `@since` or `@deprecated` tag describes a server part, and no code reads a recorded release
- [ ] `just check-releases` passes

## References

- [adr-004-multica-client](../arch/adr-004-multica-client.md) - Foundation: Decision 29, what is recorded and
  what an entry means
- [adr-006-multica-compatibility](../arch/adr-006-multica-compatibility.md) - Decision 9, a route at the
  lower bound or covered by a declaration; decision 16, the range file
