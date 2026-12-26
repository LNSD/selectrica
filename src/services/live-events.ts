import { Context, Effect, Layer, Option, PubSub, Schema, Stream } from 'effect';
import {
  type Acceptance,
  layer as connectionLayer,
  LiveConnection,
  LiveUpdates,
} from '../client/live';

/** One live event: its `type`, such as `agent:status`, and the whole frame, which only its subscriber reads. */
export interface LiveEvent {
  readonly type: string;
  readonly frame: unknown;
}

const decodeTyped = Schema.decodeUnknownOption(Schema.Struct({ type: Schema.String }), {
  errors: 'all',
});

/** An event's kind: its type up to the first colon, so `agent:status` is of kind `agent`. */
const kindOf = ({ type }: LiveEvent) => type.split(':', 1)[0];

/**
 * The live events of the open workspace, for any feature to subscribe to. It keeps none: an event reaches those
 * subscribed when it arrives, and nobody after.
 */
export class LiveEvents extends Context.Service<
  LiveEvents,
  {
    /** The events of the given kinds, in the order they arrive. */
    readonly events: (...kinds: ReadonlyArray<string>) => Stream.Stream<LiveEvent>;
    /**
     * One element each time the connection is accepted, the first time for a workspace included: a list loaded before
     * it may lack a change whose event was sent to nobody.
     */
    readonly accepted: Stream.Stream<Acceptance>;
    /** One element each time the connection is accepted again after a gap, whose events are lost. */
    readonly resumed: Stream.Stream<void>;
  }
>()('live/LiveEvents') {}

/** The live connection with its frames handed to `LiveEvents`. */
export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const received = yield* PubSub.unbounded<LiveEvent>();
    // A frame with no readable `type` is of no kind, so nobody could have asked for it.
    const consumer = Layer.succeed(LiveUpdates, {
      receive: (frame) =>
        Option.match(decodeTyped(frame), {
          onNone: () => Effect.void,
          onSome: ({ type }) => Effect.asVoid(PubSub.publish(received, { type, frame })),
        }),
    });
    const events = Layer.effect(
      LiveEvents,
      Effect.map(LiveConnection, ({ accepted, resumed }) =>
        LiveEvents.of({
          events: (...kinds) =>
            Stream.filter(Stream.fromPubSub(received), (event) => kinds.includes(kindOf(event))),
          accepted,
          resumed,
        }),
      ),
    );
    return events.pipe(Layer.provideMerge(connectionLayer), Layer.provide(consumer));
  }),
);
