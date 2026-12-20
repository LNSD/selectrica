import { Schema, SchemaTransformation } from 'effect';

// Decision 16 for a newer server, written once and shared by every resource. HYP-002: `effect@4.2.1`'s
// `Schema.Array` fails whole on one bad item, and `Schema.catchDecoding` can only recover to the item's own
// type, so the placeholder comes from a union with a catch-all member. This departs on purpose from
// ts-effect-schema-decode §5 (items as `Schema.Unknown`, then partitioned): the union keeps each placeholder in
// its item's place, as decision 16 asks.

/** A value the app does not know in a value set a screen shows, kept so the screen can give it a neutral label. */
export const UnknownValue = Schema.TaggedStruct('UnknownValue', { value: Schema.String });
export type UnknownValue = typeof UnknownValue.Type;

/** An open value set: its known literals, or any other string as an `UnknownValue` (FR-034). */
export const openLiterals = <const L extends ReadonlyArray<string>>(known: L) =>
  Schema.Union([
    Schema.Literals(known),
    Schema.String.pipe(
      Schema.decodeTo(
        UnknownValue,
        SchemaTransformation.transform({
          decode: (value) => ({ _tag: 'UnknownValue' as const, value }),
          encode: (unknown) => unknown.value,
        }),
      ),
    ),
  ]);

/** A list item that did not decode; the list shows it as "could not be shown" (FR-035). */
export const UnreadableItem = Schema.TaggedStruct('UnreadableItem', {});
export type UnreadableItem = typeof UnreadableItem.Type;

/** Whether a decoded list entry is the placeholder of an item that did not decode. */
export const isUnreadable = <A>(item: A | UnreadableItem): item is UnreadableItem =>
  typeof item === 'object' && item !== null && '_tag' in item && item._tag === 'UnreadableItem';

const unreadableItem = Schema.Unknown.pipe(
  Schema.decodeTo(
    UnreadableItem,
    SchemaTransformation.transform({
      decode: (_: unknown) => ({ _tag: 'UnreadableItem' as const }),
      encode: (): unknown => null,
    }),
  ),
);

/** A list decoded item by item: an item that fails becomes an `UnreadableItem` in its place (FR-035). */
export const tolerantArray = <S extends Schema.Top>(item: S) =>
  Schema.Array(Schema.Union([item, unreadableItem]));
