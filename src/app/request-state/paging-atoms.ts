import { Cause, Effect, Option } from 'effect';
import { Atom } from 'effect/reactivity';
import { type ClientFailure, failureOf } from '../../client/failure';
import { appendPart, type PagedList, type Pager } from '../../client/paging';
import { appRuntime } from '../../runtime/runtime';

// The binding of decision 17's list state to the app's runtime, apart from the pure paging logic so that logic is
// tested without the runtime.

/**
 * A long list on the app's runtime: its state, and `load`, which loads the part starting at `from`, or the first
 * part again when `from` is none. Loading the first part replaces the loaded items when it arrives; until then they
 * stay. A failed part keeps the loaded items. A new load interrupts the one running, so a refresh drops a late part.
 *
 * Each call makes new atoms: call `pagedList` once, at module level, as `appRuntime.atom(...)` is called. Called in
 * a component body, it would drop the loaded items on every render.
 */
export interface PagedListAtoms<Item, Next> {
  readonly state: Atom.Atom<PagedList<Item, Next>>;
  readonly load: Atom.AtomResultFn<Option.Option<Next>, void, ClientFailure>;
  readonly idOf: (item: Item) => string;
}

/** Makes the atoms of one long list; see `PagedListAtoms` for where to call it. */
export const pagedList = <Item, Next>(
  pager: Pager<Item, Next>,
  idOf: (item: Item) => string,
): PagedListAtoms<Item, Next> => {
  const state = Atom.make<PagedList<Item, Next>>({
    items: [],
    end: { _tag: 'Loading', from: Option.none() },
  });
  const load = appRuntime.fn((from: Option.Option<Next>, get) => {
    const { items } = get(state);
    get.set(state, { items, end: { _tag: 'Loading', from } });
    return Option.match(from, { onNone: () => pager.first, onSome: pager.next }).pipe(
      Effect.map((part): void =>
        get.set(state, appendPart(Option.isNone(from) ? [] : items, part, idOf)),
      ),
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.failCause(cause)
          : Effect.sync(() =>
              get.set(state, { items, end: { _tag: 'Failed', from, failure: failureOf(cause) } }),
            ),
      ),
    );
  });
  return { state, load, idOf };
};
