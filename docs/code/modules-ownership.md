---
name: "modules-ownership"
description: "Who owns what more than one feature needs: a service owns state several features read and the action that recovers it, the shared request UI in src/app/request-state/ decides how an app-wide failure and a screen's own failure are shown together, the navigator places app-wide UI, and a feature owns its content and layout and never works out a shared fact from another feature's view model. Load when a screen shows a fact another feature also shows, shows saved data, a request failure or a retry, or when adding UI that appears on more than one screen"
type: "arch"
scope: "global"
---

# One Owner for What Features Share

## Rule

Whatever more than one feature needs has one owner. A feature asks the owner and never works the answer out.

| What | Owner | What a feature does |
|---|---|---|
| State several features read, and the action that recovers it | A service in `src/services/` | Reads the resolved value and calls the action |
| How an app-wide failure and a screen's own failure are shown together | The shared request UI in `src/app/request-state/` | Passes its failure, its saved time and its retry |
| Where app-wide UI sits | The navigator in `src/app/` | Draws inside the space it is given |
| Content, layout and wording of a screen | The feature | Decides them |

- **A service resolves a shared fact once.** When two features show the same fact, the service works it out
  and both read the result. A feature never builds it from another feature's view atoms or hooks. The
  test: would a second screen that shows this fact have to repeat the calculation?
- **A service owns recovery.** The step that ends a failure several features see is one action of the
  service. Each screen calls it, and none assembles its own list of what to reload for the others.
- **The shared request UI decides the overlap.** It alone knows what the app-wide UI already tells: which
  failure a screen still shows, which keeps its next step, and when saved data is marked out of date. A
  screen passes what it has and adds only its own reasons, such as its own failed load.
- **The screen about the shared state draws it itself.** The Connection screen exists to tell that state, so
  it reads the verdict from the service, words it and offers the check in its own layout. Nothing app-wide
  tells it again there. It still works out no part of the state.
- **The navigator places app-wide UI.** A bar, a toast host or a prompt that appears on several screens
  is mounted by the navigator, which also tells each screen the space left. A feature never mounts one or
  moves its content to make room.
- **Showing another feature's part is not deriving.** A screen may render another feature's component and
  retry the content that component shows. It may not read that feature's view model to state a fact of
  its own.

```tsx
// ❌ Bad — the status screen works out "last synced" from two other features' view atoms. Home shows the
// same line from the sync service, and after a sign-out the two disagree.
import { inboxView } from '../inbox/view';
import { projectsView } from '../projects/view';
const lastSynced = newest(useAtomValue(inboxView).loadedAt, useAtomValue(projectsView).loadedAt);

// ✅ Good — the service resolves it, and every screen reads the one value.
const { lastSynced } = useAtomValue(syncStatus);
```

```tsx
// ❌ Bad — the screen asks what the app-wide bar says, so changing what the bar covers means editing
// every screen that asked.
const told = useBarProblem();
return told === undefined ? <Button label="Try again" onPress={reload} /> : null;

// ✅ Good — the screen hands over its retry, and the shared request UI decides whether to show it.
return <Retry onPress={reload} />;
```

## Checklist

Before committing, verify:

- [ ] A fact two features show is resolved in a service, and each feature reads that value
- [ ] No feature reads another feature's view atoms or hooks to state a fact of its own
- [ ] A screen that shows saved data, a failure or a retry passes them to the shared request UI and reads nothing about app-wide UI. Only the screen about the shared state draws that state itself
- [ ] The step that ends a shared failure is one service action, called by every screen that offers it
- [ ] UI that appears on several screens is mounted by the navigator, not by a feature

## References

- [modules-layout](modules-layout.md) - Base: where each part lives and what it may import
- [principle-single-source-of-truth](principle-single-source-of-truth.md) - Related: a shared fact has one declaration
- [principle-information-hiding](principle-information-hiding.md) - Related: a view model is not a surface for other features
