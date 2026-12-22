import { Effect, Option, Schema } from 'effect';
import { HttpClientRequest } from 'effect/http';
import { readSignedIn } from '../../../src/client/call';
import type { Pager } from '../../../src/client/paging';

// The two paging adapters of SEL-114, for the test only: they show the one interface over two server styles
// (SC-008). Each real server adapter arrives with the resource that first needs it (adr-004 decision 17).

export const Item = Schema.Struct({ id: Schema.String, name: Schema.String });
export type Item = typeof Item.Type;

/** `limit` and `offset`: the list is complete when a part holds fewer than `limit` items. */
export const offsetPager = (path: string, limit: number): Pager<Item, number> => {
  const part = (offset: number) =>
    readSignedIn(
      'load workspaces',
      HttpClientRequest.get(path).pipe(
        HttpClientRequest.setUrlParams({ limit: String(limit), offset: String(offset) }),
      ),
      Schema.Struct({ items: Schema.Array(Item) }),
    ).pipe(
      Effect.map(({ items }) => ({
        items,
        next: items.length < limit ? Option.none() : Option.some(offset + limit),
      })),
    );
  return { first: part(0), next: part };
};

/** A cursor in the body, with `next_cursor` and `has_more`. */
export const cursorPager = (path: string): Pager<Item, string> => {
  const part = (cursor: Option.Option<string>) =>
    readSignedIn(
      'load workspaces',
      Option.match(cursor, {
        onNone: () => HttpClientRequest.get(path),
        onSome: (at) =>
          HttpClientRequest.get(path).pipe(HttpClientRequest.setUrlParam('cursor', at)),
      }),
      Schema.Struct({
        items: Schema.Array(Item),
        next_cursor: Schema.NullOr(Schema.String),
        has_more: Schema.Boolean,
      }),
    ).pipe(
      Effect.map(({ items, next_cursor, has_more }) => ({
        items,
        next: has_more ? Option.fromNullishOr(next_cursor) : Option.none(),
      })),
    );
  return { first: part(Option.none()), next: (at) => part(Option.some(at)) };
};
