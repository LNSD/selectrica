---
name: "module-client-boundary"
description: "src/client/ is the Effect client for the Multica API and imports nothing from another module of src/, from React, React Native or Expo; the phone's adapters (Expo fetch, network and app-state listeners, the client identity) live in src/runtime/ and provide the client's layers. Load when adding an import to src/client/, when wiring a device adapter for the client, or when a lint finding names src/client/"
type: "module"
scope: "module:client"
---

# Keep the Client Independent of the App

## Rule

`src/client/` holds the client for the Multica API: its schemas, errors, transport and calls. It depends on
Effect and on nothing of the app, so it can be tested on its own and a failure in it belongs to the API, not to
the phone:

- A file under `src/client/` imports only from `src/client/`, from Effect and its `@effect/*` packages, and from
  libraries that run without a phone. It never imports another module of `src/`, `react`, `react-native`,
  `expo` or an `expo-*` package. The lint refuses each of these.
- What the client needs from the phone, it declares as a service, such as `DeviceSignals` or `ClientIdentity`.
  The adapters that provide those services over Expo and React Native live in `src/runtime/device.ts`, and
  `src/runtime/` wires them into the app's runtime. The client never imports them.
- A value the client shares with the app, such as the loading text delay PAR-009, is owned by the client. When the
  app holds the same value, a test outside `src/client/` keeps the two equal.

```ts
// ✅ Good — in src/runtime/device.ts: the app provides the client's service over React Native.
import { AppState } from 'react-native';
import { DeviceSignals } from '../client/signals';

// ❌ Bad — in src/client/: the client reaches into the phone and the design system.
import { AppState } from 'react-native';
import { shortDelay } from '../design/delay';
```

## Checklist

Before committing, verify:

- [ ] No file under `src/client/` imports another module of `src/`, `react`, `react-native`, `expo` or `expo-*`
- [ ] A new device adapter for the client lives in `src/runtime/` and provides a service the client declares

## References

- [module-client-server-release](module-client-server-release.md) - Related: the other rule for code in
  `src/client/`
