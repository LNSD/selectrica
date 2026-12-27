---
name: "modules-layout"
description: "Where code lives under src/ and what each part may import: screens grouped by feature under src/app/<feature>/, the Multica client in src/client/, the design system in src/design/, shared Effect services in src/services/ that run without React, Expo or the phone, and src/runtime/ alone wiring the phone's adapters into the services' layers. Load when adding a screen, a feature, a service or a device adapter, when moving code between modules, or when a lint finding names src/services/ or src/runtime/"
type: "arch"
scope: "global"
---

# Group Screens by Feature, Keep Services Off the Phone

## Rule

The app is one package. Its code is split so that a feature is found in one place, and so that the logic a
feature keeps between screens runs in a plain test, without a phone.

| Path | Holds | Imports |
|---|---|---|
| `src/app/` | The navigator, the start screens and the screen bindings shared by features, such as the session atoms and the retry hook | Anything below |
| `src/app/<feature>/` | One feature's screens, their parts, view atoms, messages and checks; shared request UI lives in `src/app/request-state/` | `src/app/`, other features, and anything below |
| `src/app/dev/` | Development screens | As a feature |
| `src/runtime/` | The phone adapters (fetch, storage, secure storage, app state) and the one runtime that provides them to the services and the client | `src/services/`, `src/client/`, `src/trace/`, the phone; never `src/app/` |
| `src/services/` | Effect services that outlive a screen: the session, the workspace choice, the saved environments | `src/client/`, other services, Effect and libraries that run without a phone |
| `src/trace/` | The tracer and logger that record the app's spans and logs, provided by `src/runtime/` | `src/client/` and Effect |
| `src/client/` | The Multica API client | Only itself and Effect ([module-client-boundary](module-client-boundary.md)) |
| `src/design/` | Components and tokens | Only itself ([module-design](module-design.md)) |

- **A new screen goes in its feature's directory** and is registered directly in the navigator. No file in
  `src/app/` only re-exports a screen from elsewhere.
- **State that lives longer than a screen is a service.** A service declares what it needs from the phone as
  an Effect service, such as a key-value store or a secret store, and its logic test provides an in-memory
  layer. The phone's implementation of that need lives in `src/runtime/`, never beside the service.
- **Only `src/runtime/` builds the runtime.** A screen reaches services through the runtime and its atoms; it
  never composes layers of its own, so the app holds one session and one workspace choice.
- **Tests sit beside their subject.** A check that spans modules goes under `test/`.
- **App code imports a part of an Effect subpackage from its own module**, `effect/reactivity/Atom` and not
  `effect/reactivity`. The bundler drops no unused export, so an index puts its whole package, HTTP server and RPC
  included, on the phone. An `import type` costs nothing and may name the index.

The lint enforces the import column: it refuses a file under `src/services/` that imports React, React Native,
Expo, `src/runtime/`, `src/app/` or `src/design/`, and a file under `src/runtime/` that imports `src/app/`. A later Biome override replaces an earlier one's import patterns, so the `src/runtime/` override repeats the design-system patterns of the `src/**` override: change both together.

```ts
// ❌ Bad — the service reaches for the phone, so its test needs Expo and a second store opens beside the runtime's.
import AsyncStorage from '@react-native-async-storage/async-storage';
export const readSavedServers = Effect.promise(() => AsyncStorage.getItem('servers'));

// ✅ Good — the service asks for a store; src/runtime/ provides the phone's, the logic test an in-memory one.
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
export const readSavedServers = Effect.flatMap(KeyValueStore.KeyValueStore, (store) => store.get('servers'));
```

## Checklist

Before committing, verify:

- [ ] A new screen sits in `src/app/<feature>/` and the navigator registers it directly
- [ ] A file under `src/services/` imports nothing from React, React Native, Expo, `src/runtime/`, `src/app/` or `src/design/`
- [ ] A new phone adapter lives in `src/runtime/` and provides a service a service or the client declares
- [ ] Nothing under `src/runtime/` imports `src/app/`
- [ ] No value import in app code names an Effect subpackage's index, such as `effect/http`

## References

- [module-client-boundary](module-client-boundary.md) - Related: the client's own import boundary
- [module-design](module-design.md) - Related: the design system's boundary
- [modules-ownership](modules-ownership.md) - Related: who owns what more than one feature needs
