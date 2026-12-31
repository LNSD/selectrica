import {
  Cause,
  Clock,
  DateTime,
  Duration,
  Effect,
  Exit,
  Fiber,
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
  type Past,
  type Refused,
  type Unknown,
} from './action-notices';
import { accountKey } from './chat-transcripts';
import { WorkspaceChoice } from './workspace';

/** One change a person makes, and how it is sent. */
export type ActionDefinition<Input> = {
  /** What the person does, in their words, such as "Rename the agent". No two actions share one. */
  readonly name: string;
  /** What becomes of what was entered, as the failure names it: "may not have been sent". */
  readonly past: Past;
  /**
   * For input that leaves its field as it is sent, as a message does, so the next can be written meanwhile. Absent, the
   * input stays in the field until it was saved.
   */
  readonly leavesField?: {
    /** Puts what was not saved back, with what was entered since. */
    readonly restore: (sent: Input, now: Input) => Input;
    /** Takes what was saved after all out again, and leaves what was entered since. */
    readonly without: (sent: Input, now: Input) => Input;
  };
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
export type Standing<Input = unknown> =
  | { readonly is: 'idle' }
  /** The person said that the change was made, which `undo` takes back until something else is entered or sent. */
  | { readonly is: 'settled' }
  | { readonly is: 'running'; readonly sent: Sent<Input> }
  | Refused
  /** `mustCheck` once the person asked to send again and must first look for what may have been made. */
  | (Unknown & { readonly mustCheck: boolean });

/** What a screen shows of an action on one thing. */
export interface ActionView<Input> {
  readonly input: Input;
  readonly standing: Standing<Input>;
}

/** How a start ended. `nothing` is that nothing was sent, or that the account left before the end. */
export type Ended = { readonly is: 'nothing' } | { readonly is: 'saved' } | Refused | Unknown;

export interface Action<Input> {
  readonly name: string;
  readonly view: (at: ActionAt) => Stream.Stream<ActionView<Input>>;
  readonly now: (at: ActionAt) => Effect.Effect<ActionView<Input>>;
  /** Changes what is entered. It is kept while the app runs and the account stays, whatever screen is shown. */
  readonly write: (at: ActionAt, input: Input) => Effect.Effect<void>;
  /** `write` of what `by` makes of what is there then, in one step. */
  readonly edit: (at: ActionAt, by: (now: ActionView<Input>) => Input) => Effect.Effect<void>;
  /**
   * Sends what is entered, and goes on when the caller leaves. It does nothing while the action runs on that thing, with
   * nothing to send, or before the time a refusal for too many requests stated.
   *
   * After an end that does not say whether the change was made, the same input goes out under the same key where the server
   * recognises it. Otherwise nothing is sent and the standing says `mustCheck`. A later refusal changes none of this.
   * Once one was saved, the others that may have been are forgotten, and what is entered next is a new change.
   */
  readonly start: (at: ActionAt) => Effect.Effect<void>;
  /** `start` for a caller that waits for the end. It posts no notice of a failure: the caller tells, or asks `tell` to. */
  readonly startAndWait: (at: ActionAt) => Effect.Effect<Ended>;
  /** Posts the notice of a failure that stands, unless a screen in front shows it. */
  readonly tell: (at: ActionAt) => Effect.Effect<void>;
  /**
   * Sends what is entered once the person was told to check, and does nothing without that. It is a new change, unless the
   * server recognises it as one that may have been made.
   */
  readonly startChecked: (at: ActionAt) => Effect.Effect<void>;
  /** The person found that the change was made after all: as if the server had said so. */
  readonly settle: (at: ActionAt) => Effect.Effect<void>;
  /** Takes the last `settle` back: what it cleared is entered again, and may have been made. */
  readonly undo: (at: ActionAt) => Effect.Effect<void>;
  /** `settle` for those alone whose input `isMade` tells. The others may still have been made. */
  readonly settleOnly: (at: ActionAt, isMade: (input: Input) => boolean) => Effect.Effect<void>;
  /** Forgets a refusal that what is entered now has answered. What may have been made is never forgotten so. */
  readonly dropRefusal: (at: ActionAt) => Effect.Effect<void>;
}

/** One change on its way, or that may have been made: what was sent, under which key and when first. */
export interface Sent<Input> {
  readonly key: string;
  readonly input: Input;
  readonly at: number;
}

type Phase<Input> =
  | { readonly is: 'idle' }
  | { readonly is: 'settled'; readonly before: Kept<Input> }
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
    const { name, past, isReady, isSame, leavesField } = definition;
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

    /** Once one of `sent`, which the field holds, was saved. What was typed since is not what was saved, so it stays. */
    const saved = (now: Kept<Input>, sent: ReadonlyArray<Sent<Input>>): Kept<Input> => {
      if (sent.some(({ input }) => isSame(now.input, input))) return nothing;
      const input =
        leavesField === undefined
          ? now.input
          : sent.reduceRight((left, its) => leavesField.without(its.input, left), now.input);
      return { input, phase: { is: 'idle' } };
    };
    /** Once those of the ones that may have been made whose input `isMade` tells were. */
    const madeAfterAll = (now: Kept<Input>, isMade: (input: Input) => boolean): Kept<Input> => {
      const { phase } = now;
      if (phase.is !== 'unknown') return now;
      const made = phase.open.filter(({ input }) => isMade(input));
      if (made.length === 0) return now;
      const open = phase.open.filter(({ input }) => !isMade(input));
      const after = saved(now, made);
      return open.length === 0 ? after : { ...after, phase: { ...phase, open } };
    };
    /** Once the one that ran was saved. One that left the field is not in it, even when the same was entered again. */
    const runSaved = (now: Kept<Input>, sent: Sent<Input>): Kept<Input> =>
      leavesField === undefined ? saved(now, [sent]) : { ...now, phase: { is: 'idle' } };
    /** Once the one that ran was not. */
    const runFailed = (now: Kept<Input>, sent: Sent<Input>, phase: Phase<Input>): Kept<Input> => ({
      input: leavesField === undefined ? now.input : leavesField.restore(sent.input, now.input),
      phase,
    });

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

    const post = (at: ActionAt, failed: Refused | Unknown) =>
      notices.post(at.place, {
        ended: endedOf(failed),
        key: actionKey(name, at),
        name,
        target: at.target,
        past,
      });

    const attempt = (at: ActionAt, sent: Sent<Input>, open: ReadonlyArray<Sent<Input>>) =>
      Effect.gen(function* (): Effect.fn.Return<Ended, never, ClientServices> {
        const end = yield* Effect.exit(request(at, sent));
        const failed = Exit.isSuccess(end) ? undefined : phaseAfter(end.cause, sent, open);
        const ended = yield* change(at, (now) => {
          // The account may have left and come back.
          if (now.phase.is !== 'running' || now.phase.sent !== sent) return now;
          return failed === undefined ? runSaved(now, sent) : runFailed(now, sent, failed);
        });
        if (Option.isNone(ended)) return { is: 'nothing' };
        return failed === undefined ? { is: 'saved' } : endedOf(failed);
      }).pipe(Effect.provide(client));

    /** What a start makes of the state, given the change it would send. */
    type Step = (kept: Kept<Input>, fresh: Sent<Input>) => Kept<Input>;
    /**
     * Sends what `step` says to, if anything, unless one runs, nothing is entered or a stated wait lasts. It gives the
     * send, which goes on in the service's scope. `tells` is whether a notice tells of a failure as it comes.
     */
    const begin = (at: ActionAt, step: Step, { tells }: { readonly tells: boolean }) =>
      Effect.gen(function* () {
        const key = yield* randomUuid;
        const now = yield* Clock.currentTimeMillis;
        const isHeld = (failure: Failure) =>
          Option.isSome(heldAt(failure, DateTime.makeUnsafe(now)));
        // In one step, so that a second tap finds the first one under way.
        const started = yield* change(at, (kept) => {
          const { input, phase } = kept;
          if (phase.is === 'running' || !isReady(input)) return kept;
          if ((phase.is === 'refused' || phase.is === 'unknown') && isHeld(phase.failure))
            return kept;
          const next = step(kept, { key, input, at: now });
          return leavesField !== undefined && next.phase.is === 'running'
            ? { ...next, input: definition.initial }
            : next;
        });
        if (Option.isNone(started) || started.value.phase.is !== 'running') return undefined;
        const { sent, open } = started.value.phase;
        const sending = Effect.tap(attempt(at, sent, open), (ended) =>
          tells && (ended.is === 'refused' || ended.is === 'unknown')
            ? post(at, ended)
            : Effect.void,
        );
        return yield* Effect.forkIn(Effect.interruptible(sending), scope);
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

    const standingOf = (phase: Phase<Input>): Standing<Input> => {
      switch (phase.is) {
        case 'idle':
          return phase;
        case 'settled':
          return { is: 'settled' };
        case 'running':
          return { is: 'running', sent: phase.sent };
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

    const viewOf = ({ input, phase }: Kept<Input>): ActionView<Input> => ({
      input,
      standing: standingOf(phase),
    });
    const edit: Action<Input>['edit'] = (at, by) =>
      Effect.asVoid(
        change(at, (now) => {
          const input = by(viewOf(now));
          if (now.input === input) return now;
          return { input, phase: now.phase.is === 'settled' ? { is: 'idle' } : now.phase };
        }),
      );

    const action: Action<Input> = {
      name,
      view: (at) =>
        SubscriptionRef.changes(state).pipe(
          Stream.map((held) => keptIn(held, at)),
          Stream.changesWith((a, b) => a === b),
          Stream.map(viewOf),
        ),
      now: (at) => Effect.map(SubscriptionRef.get(state), (held) => viewOf(keptIn(held, at))),
      write: (at, input) => edit(at, () => input),
      edit,
      start: (at) => Effect.asVoid(begin(at, send, { tells: true })),
      startAndWait: (at) =>
        Effect.flatMap(begin(at, send, { tells: false }), (sending) =>
          sending === undefined ? Effect.succeed<Ended>({ is: 'nothing' }) : Fiber.join(sending),
        ),
      tell: (at) =>
        Effect.flatMap(SubscriptionRef.get(state), (held) => {
          const { phase } = keptIn(held, at);
          return phase.is === 'refused' || phase.is === 'unknown' ? post(at, phase) : Effect.void;
        }),
      startChecked: (at) => Effect.asVoid(begin(at, sendChecked, { tells: true })),
      settle: (at) =>
        Effect.asVoid(
          change(at, (now) => {
            const after = madeAfterAll(now, () => true);
            return after === now ? now : { ...after, phase: { is: 'settled', before: now } };
          }),
        ),
      undo: (at) =>
        Effect.asVoid(change(at, (now) => (now.phase.is === 'settled' ? now.phase.before : now))),
      settleOnly: (at, isMade) => Effect.asVoid(change(at, (now) => madeAfterAll(now, isMade))),
      dropRefusal: (at) =>
        Effect.asVoid(
          change(at, (now) =>
            now.phase.is === 'refused' ? { ...now, phase: { is: 'idle' } } : now,
          ),
        ),
    };
    return action;
  });
