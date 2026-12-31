import { Schema } from 'effect';
import type { Environments } from './environment/environments';
import type { Records } from './environment/record';
import type { PlaceId } from './workspace-list';

/** One change on its way, or that may have been made: what was sent, under which key and when first. */
export interface Sent<Input> {
  readonly key: string;
  readonly input: Input;
  readonly at: number;
}

/** What a person entered for one thing and that was not sent, as the phone keeps it. */
export interface Unsent<Input> {
  readonly target: string;
  readonly input: Input;
  /** What was sent before and may have been taken. The person must hear of it before anything else is sent. */
  readonly open: ReadonlyArray<Sent<Input>>;
}

/** The record of all that is unsent of one kind in a workspace: they change together, and few are held at a time. */
export const unsentOf = <A, I>(input: Schema.Codec<A, I>) =>
  Schema.Array(
    Schema.Struct({
      target: Schema.String,
      input,
      open: Schema.Array(Schema.Struct({ key: Schema.String, input, at: Schema.Number })),
    }),
  );

/** Where the phone keeps what is unsent of one kind. */
export interface UnsentStore<Input> {
  readonly key: string;
  readonly records: (place: PlaceId) => Records<ReadonlyArray<Unsent<Input>>>;
}

/** Keeps it with the rest of the workspace's data, so that whatever removes that removes it (adr-014 decision 15). */
export const unsentStore = <Input, I>(
  environments: Environments['Service'],
  key: string,
  schema: Schema.Codec<ReadonlyArray<Unsent<Input>>, I>,
): UnsentStore<Input> => ({
  key,
  records: ({ owner, workspace, generation }) =>
    environments.records(
      { environment: owner.environment, account: { id: owner.account, workspace, generation } },
      schema,
    ),
});
