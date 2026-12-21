import { type Effect, Option } from 'effect';
import type { ClientFailure, Failure } from './failure';
import type { ClientServices } from './services';

// Decision 17: every long list pages through one interface, with one adapter per server paging style. The list
// state lives outside any stream. HYP-003 held: `Stream.paginate` ends at its first failed part, and running it
// again starts from the first part, so it cannot keep the loaded items and try again from the failed part.

/** One part of a list: its items, and where the next part starts unless the list is complete. */
export interface Part<Item, Next> {
  readonly items: ReadonlyArray<Item>;
  readonly next: Option.Option<Next>;
}

/** A server's paging style turned into the one interface: load the first part, then each next one. */
export interface Pager<Item, Next> {
  readonly first: Effect.Effect<Part<Item, Next>, ClientFailure, ClientServices>;
  readonly next: (from: Next) => Effect.Effect<Part<Item, Next>, ClientFailure, ClientServices>;
}

/**
 * What follows the loaded items. `from` is where the part loading or failed starts: none for the first part,
 * as a refresh loads it again.
 */
export type ListEnd<Next> =
  | { readonly _tag: 'More'; readonly next: Next }
  | { readonly _tag: 'Loading'; readonly from: Option.Option<Next> }
  | { readonly _tag: 'Failed'; readonly from: Option.Option<Next>; readonly failure: Failure }
  | { readonly _tag: 'Complete' };

export interface PagedList<Item, Next> {
  readonly items: ReadonlyArray<Item>;
  readonly end: ListEnd<Next>;
}

/** Adds a part after the loaded items, keeping each identifier once, within the part too (FR-041). */
export const appendPart = <Item, Next>(
  items: ReadonlyArray<Item>,
  part: Part<Item, Next>,
  idOf: (item: Item) => string,
): PagedList<Item, Next> => {
  const seen = new Set(items.map(idOf));
  return {
    items: [
      ...items,
      ...part.items.filter((item) => {
        const id = idOf(item);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      }),
    ],
    end: Option.match(part.next, {
      onNone: () => ({ _tag: 'Complete' }),
      onSome: (next) => ({ _tag: 'More', next }),
    }),
  };
};

/** Whether the first part is loading or failed again over items the list already shows, as a refresh does. */
export const refreshOverItems = <Item, Next>({ items, end }: PagedList<Item, Next>) =>
  (end._tag === 'Loading' || end._tag === 'Failed') && Option.isNone(end.from) && items.length > 0;

/** Whether a refresh runs over items the list already shows. */
export const isRefreshing = <Item, Next>(list: PagedList<Item, Next>) =>
  list.end._tag === 'Loading' && refreshOverItems(list);
