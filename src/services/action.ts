import {
  Cause,
  Clock,
  DateTime,
  Duration,
  Effect,
  Exit,
  Option,
  Stream,
  SubscriptionRef,
} from 'effect';
import { type ClientFailure, type Failure, failureOf, isUnsettled } from '../client/failure';
import { parameters } from '../client/parameters';
import { heldAt } from '../client/retry';
import type { ClientServices } from '../client/services';
import { randomUuid } from '../client/transport';
import {
  type ActionAt,
  ActionNotices,
  accountOf,
  actionKey,
  type Refused,
  type Unknown,
} from './action-notices';
import { accountKey } from './chat-transcripts';
import { WorkspaceChoice } from './workspace';

/** One change a person makes, and how it is sent. */
export type ActionDefinition<Input> = {
  /** What the person does, in their words, such as "Rename the agent". No two actions share one. */
  readonly name: string;
  /** What the field holds before anything is entered, and again once it was saved. */
  readonly initial: Input;
  /** Whether there is something to send. */
  readonly isReady: (input: Input) => boolean;
  /** Whether two inputs send exactly the same. */
  readonly isSame: (a: Input, b: Input) => boolean;
} & (
  | {
      /** The server makes another change each time it is asked. `send` must send once. */
      readonly repeats: 'make-another';
      readonly send: (
        at: ActionAt,
        input: Input,
      ) => Effect.Effect<unknown, ClientFailure, ClientServices>;
    }
  | {
      /** The server recognises a repeat by `key`, a UUID that `send` puts where the route reads it. */
      readonly repeats: 'recognised-by-key';
      readonly send: (
        at: ActionAt,
        input: Input,
        key: string,
      ) => Effect.Effect<unknown, ClientFailure, ClientServices>;
    }
);

/** How an action on one thing stands. Once it was saved, it is idle again. */
export type Standing =
  | { readonly is: 'idle' }
  | { readonly is: 'running' }
  | Refused
  /** `mustCheck` once the person asked to send again and must first look for what may have been made. */
  | (Unknown & { readonly mustCheck: boolean });

/** What a screen shows of an action on one thing. */
export interface ActionView<Input> {
  readonly input: Input;
  readonly standing: Standing;
}

export interface Action<Input> {
  readonly name: string;
  readonly view: (at: ActionAt) => Stream.Stream<ActionView<Input>>;
  /** Changes what is entered. It is kept while the app runs and the account stays, whatever screen is shown. */
  readonly write: (at: ActionAt, input: Input) => Effect.Effect<void>;
  /**
   * Sends what is entered, and goes on when the caller leaves. It does nothing while the action runs on that thing, with
   * nothing to send, or before the time a refusal for too many requests stated.
   *
   * After an end that does not say whether the change was made, the same input goes out under the same key where the server
   * recognises it. Otherwise nothing is sent and the standing says `mustCheck`. A later refusal changes none of this.
   * Once one was saved, the others that may have been are forgotten, and what is entered next is a new change.
   */
  readonly start: (at: ActionAt) => Effect.Effect<void>;
  /**
   * Sends what is entered once the person was told to check, and does nothing without that. It is a new change, unless the
   * server recognises it as one that may have been made.
   */
  readonly startChecked: (at: ActionAt) => Effect.Effect<void>;
  /** The person found that the change was made after all: as if the server had said so. */
  readonly settle: (at: ActionAt) => Effect.Effect<void>;
}

/** One change on its way, or that may have been made: what was sent, under which key and when first. */
interface Sent<Input> {
  readonly key: string;
  readonly input: Input;
  readonly at: number;
}

type Phase<Input> =
  | { readonly is: 'idle' }
  | {
      readonly is: 'running';
      readonly sent: Sent<Input>;
      /** Those sent before it that may have been made, itself among them when it is sent again. */
      readonly open: ReadonlyArray<Sent<Input>>;
    }
  | Refused
  | (Unknown & {
      /** All that may have been made: a refusal of the last says nothing of those before it. */
      readonly open: ReadonlyArray<Sent<Input>>;
      readonly mustCheck: boolean;
    });

interface Kept<Input> {
  readonly input: Input;
  readonly phase: Phase<Input>;
}

interface Held<Input> {
  /** Whose input this is; none while no account is shown. */
  readonly account: string | undefined;
  readonly kept: ReadonlyMap<string, Kept<Input>>;
}

/**
 * Makes an action whose state lives as long as the scope it is made in, so make it in a service's layer. One runs at a
 * time on each thing, whichever screen asks (adr-004 decisions 9, 10 and 25).
 */
export const makeAction = <Input>(definition: ActionDefinition<Input>) =>
  Effect.gen(function* () {
    const { name, isReady, isSame } = definition;
    const choice = yield* WorkspaceChoice;
    const notices = yield* ActionNotices;
    const client = yield* Effect.context<ClientServices>();
    const scope = yield* Effect.scope;
    const nothing: Kept<Input> = { input: definition.initial, phase: { is: 'idle' } };
    const state = yield* SubscriptionRef.make<Held<Input>>({ account: undefined, kept: new Map() });
    yield* Effect.forkScoped(
      Stream.runForEach(choice.view, (view) => {
        const account = accountOf(view);
        return SubscriptionRef.update(state, (now) =>
          now.account === account ? now : { account, kept: new Map() },
        );
      }),
    );

    const keptIn = (held: Held<Input>, at: ActionAt) =>
      held.kept.get(actionKey(name, at)) ?? nothing;
    /** Changes one thing's while its account is shown, and gives what it is after, if changed. */
    const change = (at: ActionAt, by: (now: Kept<Input>) => Kept<Input>) =>
      SubscriptionRef.modify(state, (held): [Option.Option<Kept<Input>>, Held<Input>] => {
        const before = keptIn(held, at);
        const after = held.account === accountKey(at.place.owner) ? by(before) : before;
        return after === before
          ? [Option.none(), held]
          : [
              Option.some(after),
              { ...held, kept: new Map(held.kept).set(actionKey(name, at), after) },
            ];
      });

    /** Once one of `sent` was saved. What was typed since is not what was saved, so it stays. */
    const saved = (now: Kept<Input>, sent: ReadonlyArray<Sent<Input>>): Kept<Input> =>
      sent.some(({ input }) => isSame(now.input, input))
        ? nothing
        : { ...now, phase: { is: 'idle' } };

    const request = (at: ActionAt, { input, key }: Sent<Input>) =>
      definition.repeats === 'recognised-by-key'
        ? definition.send(at, input, key)
        : definition.send(at, input);

    /** How the send of `sent` ended, after those in `open`. */
    const phaseAfter = (
      cause: Cause.Cause<ClientFailure>,
      sent: Sent<Input>,
      open: ReadonlyArray<Sent<Input>>,
    ): Extract<Phase<Input>, { is: 'refused' | 'unknown' }> => {
      const failure = failureOf(cause);
      // An end that is no reply, as when the server is changed, is one that does not say.
      const isOpen = Option.match(Cause.findErrorOption(cause), {
        onNone: () => true,
        onSome: isUnsettled,
      });
      const left = isOpen && !open.includes(sent) ? [...open, sent] : open;
      return left.length === 0
        ? { is: 'refused', failure }
        : { is: 'unknown', failure, isLastRefused: !isOpen, open: left, mustCheck: false };
    };

    /** What others are told of it, without what was sent. */
    const endedOf = (phase: Refused | Unknown): Refused | Unknown =>
      phase.is === 'refused'
        ? phase
        : { is: 'unknown', failure: phase.failure, isLastRefused: phase.isLastRefused };

    const attempt = (at: ActionAt, sent: Sent<Input>, open: ReadonlyArray<Sent<Input>>) =>
      Effect.gen(function* () {
        const end = yield* Effect.exit(request(at, sent));
        const failed = Exit.isSuccess(end) ? undefined : phaseAfter(end.cause, sent, open);
        const ended = yield* change(at, (now) => {
          // The account may have left and come back.
          if (now.phase.is !== 'running' || now.phase.sent !== sent) return now;
          return failed === undefined ? saved(now, [sent]) : { ...now, phase: failed };
        });
        if (failed !== undefined && Option.isSome(ended))
          yield* notices.post(at.place, {
            ended: endedOf(failed),
            key: actionKey(name, at),
            name,
          });
      }).pipe(Effect.provide(client));

    /** What a start makes of the state, given the change it would send. */
    type Step = (kept: Kept<Input>, fresh: Sent<Input>) => Kept<Input>;
    /** Sends what `step` says to, if anything, unless one runs, nothing is entered or a stated wait lasts. */
    const begin = (at: ActionAt, step: Step) =>
      Effect.gen(function* () {
        const key = yield* randomUuid;
        const now = yield* Clock.currentTimeMillis;
        const isHeld = (failure: Failure) =>
          Option.isSome(heldAt(failure, DateTime.makeUnsafe(now)));
        // In one step, so that a second tap finds the first one under way.
        const started = yield* change(at, (kept) => {
          const { input, phase } = kept;
          if (phase.is === 'running' || !isReady(input)) return kept;
          if (phase.is !== 'idle' && isHeld(phase.failure)) return kept;
          return step(kept, { key, input, at: now });
        });
        if (Option.isSome(started) && started.value.phase.is === 'running') {
          const { sent, open } = started.value.phase;
          yield* Effect.forkIn(Effect.interruptible(attempt(at, sent, open)), scope);
        }
      }).pipe(Effect.uninterruptible);

    /** The one of `open` that the server would recognise `fresh` as, if sent under its key. */
    const recognised = (open: ReadonlyArray<Sent<Input>>, fresh: Sent<Input>) =>
      definition.repeats === 'recognised-by-key'
        ? open.findLast(
            ({ input, at }) =>
              isSame(fresh.input, input) && fresh.at - at < Duration.toMillis(parameters.keyLife),
          )
        : undefined;
    const send: Step = (kept, fresh) => {
      const { phase } = kept;
      if (phase.is !== 'unknown')
        return { ...kept, phase: { is: 'running', sent: fresh, open: [] } };
      const { open } = phase;
      const sent = recognised(open, fresh);
      return sent === undefined
        ? { ...kept, phase: { ...phase, mustCheck: true } }
        : { ...kept, phase: { is: 'running', sent, open } };
    };
    const sendChecked: Step = (kept, fresh) => {
      if (kept.phase.is !== 'unknown' || !kept.phase.mustCheck) return kept;
      const { open } = kept.phase;
      return { ...kept, phase: { is: 'running', sent: recognised(open, fresh) ?? fresh, open } };
    };

    const standingOf = (phase: Phase<Input>): Standing => {
      switch (phase.is) {
        case 'idle':
        case 'running':
          return { is: phase.is };
        case 'refused':
          return phase;
        case 'unknown':
          return {
            is: 'unknown',
            failure: phase.failure,
            isLastRefused: phase.isLastRefused,
            mustCheck: phase.mustCheck,
          };
      }
    };

    const action: Action<Input> = {
      name,
      view: (at) =>
        SubscriptionRef.changes(state).pipe(
          Stream.map((held) => keptIn(held, at)),
          Stream.changesWith((a, b) => a === b),
          Stream.map(({ input, phase }) => ({ input, standing: standingOf(phase) })),
        ),
      write: (at, input) =>
        Effect.asVoid(change(at, (now) => (now.input === input ? now : { ...now, input }))),
      start: (at) => begin(at, send),
      startChecked: (at) => begin(at, sendChecked),
      settle: (at) =>
        Effect.asVoid(
          change(at, (now) => (now.phase.is === 'unknown' ? saved(now, now.phase.open) : now)),
        ),
    };
    return action;
  });
