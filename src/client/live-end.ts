import { Data, Option } from 'effect';
import type { Socket } from 'effect/socket';
import { accessNotAllowedCode, accountDeletedCode, type Failure } from './failure';
import type { Frame } from './live-frame';
import { parameters } from './parameters';

/** Why live updates stopped (adr-004 decision 20). Each has its own wording and next step on screen. */
export type StopReason =
  | 'signed-out'
  | 'address-not-allowed'
  | 'not-available-in-workspace'
  | 'account-disabled'
  | 'account-deleted'
  | 'not-allowed-on-server';

/** The stops the app finds itself, before it dials: no sign-in, or an address it may not send to. */
type UnsentStop = 'signed-out' | 'address-not-allowed';

/**
 * What the server's last error frame says of an end (decision 20): a reason that stops live updates, or
 * `token-refused`, which is not yet signed out. A request settles that, and its own entry in the record says so.
 */
type ErrorFrameReason = Exclude<StopReason, UnsentStop> | 'token-refused';

/**
 * Why a connection ended, for its span and the record (decision 14): what the server said, how the connection was
 * lost, or `closed-by-app` when the client closed it itself.
 */
export type LiveEndReason =
  | ErrorFrameReason
  | 'error-frame'
  | 'took-too-long'
  | 'no-pong'
  | 'send-failed'
  | 'closed'
  | 'unreachable'
  | 'closed-by-app';

/** An event that can end a stop (decision 20, "Ends on"). App start ends every stop by building a new client. */
export type StopEnd = 'sign-in' | 'workspace-chosen' | 'server-change';

/** What ends each stop, row for row as decision 20's table states it. */
export const stopEndsOn: Readonly<Record<StopReason, ReadonlySet<StopEnd>>> = {
  'signed-out': new Set(['sign-in', 'server-change']),
  'address-not-allowed': new Set(['server-change']),
  'not-available-in-workspace': new Set(['workspace-chosen', 'server-change']),
  'account-disabled': new Set(['sign-in', 'server-change']),
  'account-deleted': new Set(['sign-in', 'server-change']),
  'not-allowed-on-server': new Set(['sign-in', 'server-change']),
};

/** @server since Multica v0.1.28 */
const invalidTokenFrame = 'invalid token';
/** @server since Multica v0.1.28 */
const invalidClaimsFrame = 'invalid claims';
/** @server since Multica v0.1.28 */
const notMemberFrame = 'not a member of this workspace';
/** @server since Multica v0.4.27 */
const accountDisabledFrame = 'account disabled';

/**
 * Decision 20: what the last error frame says, or none when the end pauses and reconnects. A frame with a `code`
 * is recognised by its code before its sentence; `membership lookup failed` (since Multica v0.6.3),
 * `failed to verify account access` (since Multica v0.14.0), `auth timeout or read error` and
 * `expected auth message as first frame` (since Multica v0.1.28) reconnect like any reason the app does not know.
 */
const classifyEnd = (lastErrorFrame: Option.Option<Frame>): Option.Option<ErrorFrameReason> =>
  Option.flatMap(lastErrorFrame, (frame): Option.Option<ErrorFrameReason> => {
    if (frame.code === accountDeletedCode) return Option.some('account-deleted');
    if (frame.code === accessNotAllowedCode) return Option.some('not-allowed-on-server');
    switch (frame.error) {
      case invalidTokenFrame:
      case invalidClaimsFrame:
        return Option.some('token-refused');
      case notMemberFrame:
        return Option.some('not-available-in-workspace');
      case accountDisabledFrame:
        return Option.some('account-disabled');
      default:
        return Option.none();
    }
  });

/** The classifying request's result (decision 20): only these failures stop live updates. */
export const stopFromFailure = (failure: Failure): Option.Option<StopReason> => {
  if (failure.kind === 'signed-out') return Option.some('signed-out');
  if (failure.kind !== 'not-allowed') return Option.none();
  switch (failure.reason) {
    case 'account-deleted':
      return Option.some('account-deleted');
    case 'not-allowed-on-server':
      return Option.some('not-allowed-on-server');
    case 'role':
      return Option.none();
  }
};

/** The client gave up on a connection: no `auth_ack` within the connect limit, or no `pong`. */
export class Dropped extends Data.TaggedError('Dropped')<{
  readonly why: 'took-too-long' | 'no-pong';
}> {}

/** What the supervisor reads from a connection that ended. */
export interface End {
  readonly acked: boolean;
  readonly lastError: Option.Option<Frame>;
  readonly reason: LiveEndReason;
  /** The ping on a return got no `pong` or could not be sent: dial at once and stay connecting (decision 23). */
  readonly redialAtOnce: boolean;
}

/**
 * Why a connection ended, for its span and the record; decision 20 classifies by the error frame alone. The server's
 * sentence is never recorded: a frame the app does not know is `error-frame`.
 */
export const endReason = (
  error: Dropped | Socket.SocketError,
  lastError: Option.Option<Frame>,
): LiveEndReason => {
  if (Option.isSome(lastError))
    return Option.getOrElse(classifyEnd(lastError), () => 'error-frame' as const);
  if (error._tag === 'Dropped') return error.why;
  if (error.reason._tag === 'SocketWriteError') return 'send-failed';
  if (error.reason._tag !== 'SocketOpenError') return 'closed';
  return error.reason.kind === 'Timeout' ? 'took-too-long' : 'unreachable';
};

/** What the ends so far add up to, for the open workspace. */
export interface Tally {
  /** The reconnects since the last accepted connection, which set the next back-off (PAR-005). */
  readonly attempt: number;
  /** The consecutive ends before `auth_ack`, which decide when to ask the server why (PAR-013). */
  readonly endsBeforeAck: number;
}

/** What the supervisor does after an end. */
export type AfterEnd =
  /** Live updates stop: the server said why, and dialling again would not change it. */
  | { readonly _tag: 'Stop'; readonly reason: Exclude<StopReason, UnsentStop> }
  /** Dial again with no wait, and nothing changes on screen (decision 23). */
  | { readonly _tag: 'RedialAtOnce' }
  /** Wait out the back-off of `attempt`, after a request that asks the server why when `classifyFirst`. */
  | { readonly _tag: 'BackOff'; readonly attempt: number; readonly classifyFirst: boolean };

/**
 * Decides what follows an end, and the tally the next end is judged with. An accepted connection starts the tally
 * again, whatever ended it. A redial at once counts as an end before `auth_ack` but not as a reconnect attempt, and
 * asks nothing, even when a request is due.
 */
export const afterEnd = (tally: Tally, end: End): readonly [Tally, AfterEnd] => {
  const { attempt, endsBeforeAck }: Tally = end.acked
    ? { attempt: 0, endsBeforeAck: 0 }
    : { attempt: tally.attempt, endsBeforeAck: tally.endsBeforeAck + 1 };
  const reason = Option.getOrUndefined(classifyEnd(end.lastError));
  if (reason !== undefined && reason !== 'token-refused')
    return [
      { attempt, endsBeforeAck },
      { _tag: 'Stop', reason },
    ];
  if (end.redialAtOnce) return [{ attempt, endsBeforeAck }, { _tag: 'RedialAtOnce' }];
  // A server that cannot look a token up, as when its database is down, refuses it in the words of an invalid
  // one. A request gets a 503 then, so it settles whether the person is signed out (decision 20).
  const classifyFirst =
    reason === 'token-refused' ||
    (endsBeforeAck > 0 && endsBeforeAck % parameters.classifyEvery === 0);
  return [
    { attempt: attempt + 1, endsBeforeAck },
    { _tag: 'BackOff', attempt, classifyFirst },
  ];
};
