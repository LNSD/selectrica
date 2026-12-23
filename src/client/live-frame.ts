import { Option, Schema } from 'effect';

/**
 * Every frame of the live connection, read only as far as the app needs: its `type`, and the `error` sentence and
 * `code` of an error frame.
 *
 * @server since Multica v0.1.28
 */
const Frame = Schema.Struct({
  type: Schema.optionalKey(Schema.String),
  error: Schema.optionalKey(Schema.String),
  /** @server since Multica v0.14.0 */
  code: Schema.optionalKey(Schema.String),
});
export type Frame = typeof Frame.Type;

// Decoded synchronously: a frame that does not decode goes to the consumer as it came, whatever the reason.
const decodeFrame = Schema.decodeUnknownOption(Frame, { errors: 'all' });

// Apart from `decodeFrame`: JSON that is not a frame is forwarded, and only text that is not JSON is ignored.
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown), {
  errors: 'all',
});

/** @server since Multica v0.1.28 */
const authAckType = 'auth_ack';
/** @server since Multica v0.2.16 */
const pongType = 'pong';

/** What one frame asks of the connection that received it (adr-004 decision 18). */
export type FrameDecision =
  /** The server accepted the connection. */
  | { readonly _tag: 'Accepted' }
  /** The server answered a ping. */
  | { readonly _tag: 'Pong' }
  /** An error frame, kept because the last one before an end classifies it (decision 20). */
  | { readonly _tag: 'Error'; readonly frame: Frame }
  /** Any other JSON, known to the app or not: the consumer gets the value as it came. */
  | { readonly _tag: 'Forward'; readonly value: unknown }
  /** Text that is not JSON: nothing can read it. */
  | { readonly _tag: 'Ignore' };

/** Decides what a frame asks for from its text alone. The `type` of a protocol frame counts before its `error`. */
export const decideFrame = (text: string): FrameDecision => {
  const value = decodeJson(text);
  if (Option.isNone(value)) return { _tag: 'Ignore' };
  const forward: FrameDecision = { _tag: 'Forward', value: value.value };
  return Option.match(decodeFrame(value.value), {
    onNone: () => forward,
    onSome: (frame): FrameDecision => {
      if (frame.type === authAckType) return { _tag: 'Accepted' };
      if (frame.type === pongType) return { _tag: 'Pong' };
      return frame.error === undefined ? forward : { _tag: 'Error', frame };
    },
  });
};
