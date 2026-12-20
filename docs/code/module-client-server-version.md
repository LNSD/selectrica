---
name: "module-client-server-version"
description: "The server's reported version, server_version in GET /api/config and serverVersion once decoded, decides nothing: it is decoded once in src/client/ and read only to be shown in the diagnostics view; no code compares it, tests whether it is present, or passes it to code that does, because Multica Cloud and an unstamped self-hosted build report none and support comes from the server's declarations. Load when reading, decoding, showing or passing server_version or serverVersion anywhere in src/, or when deciding what the app does from what the server reports"
type: "module"
scope: "module:client"
---

# The Server's Version Decides Nothing

## Rule

`server_version` is read only to be shown. The client decodes it once, in the reply of `GET /api/config`, into
`serverVersion`, and the diagnostics view shows it. Nothing else reads it:

- No code compares it with a release, a range or another version.
- No code tests whether it is present: an absent version does not mean Multica Cloud, because an unstamped
  self-hosted build omits it too (adr-006 decision 19, REQ-PIN-005).
- No code passes it to anything that does either, a capability, a refusal, a log decision or a request.

What the app supports on a server comes from the server's declarations alone. The supported range decides what
selectrica is built and proven against, never what it refuses at runtime: a server outside the range, Cloud
included, is not refused for its version (adr-006 decision 20, REQ-PIN-006).

```ts
// ❌ Bad — a missing version is read as Cloud, and an old one as unsupported.
const supportsBlockers = (capabilities: Capabilities) =>
  Option.isNone(capabilities.serverVersion) || capabilities.serverVersion.value >= '0.13.0';
```

```ts
// ✅ Good — the declaration decides; the version is only shown.
const supportsBlockers = (capabilities: Capabilities) => capabilities.supports.issue_blockers_supported;

<Text>Version: {Option.getOrElse(capabilities.serverVersion, () => 'not reported')}</Text>;
```

## Checklist

Before committing code, verify:

- [ ] `server_version` and `serverVersion` appear only where the reply is decoded and where the value is shown
- [ ] No code compares the version, tests whether it is present, or branches on it
- [ ] The version is passed to nothing but the diagnostics view
- [ ] What the app supports is read from the server's declarations

## References

- [adr-006-clean-room-compatibility](../arch/adr-006-clean-room-compatibility.md) - Foundation: decisions 19
  and 20
- [module-client-server-release](module-client-server-release.md) - Related: a recorded release is
  documentation, and no code reads it either
