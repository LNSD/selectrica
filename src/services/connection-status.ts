import {
  Context,
  DateTime,
  Duration,
  Effect,
  Equal,
  Layer,
  Option,
  Stream,
  SubscriptionRef,
} from 'effect';
import type { FailedOutcome, Outcome, Reached } from '../client/activity';
import type { Support } from '../client/capabilities';
import type { Failure } from '../client/failure';
import { parameters } from '../client/parameters';
import { Server, type ServerSession } from '../client/server';
import { DeviceSignals } from '../client/signals';
import { AgentList } from './agents';
import type { CheckEnd, CheckProgress } from './connection-check';
import type { AccountOwner } from './environment/environments';
import { Session, type SessionView } from './session';
import { WorkspaceChoice } from './workspace';

const problems = ['phone-offline', 'server-unreachable', 'server-problem', 'signed-out'] as const;

/** What keeps the app from the server's data, as the person is told it. */
export type Problem = (typeof problems)[number];

/**
 * The app's one word on its connection to the current server:
 * - `not-checked`: nothing has said anything of it yet;
 * - `reached`: the last request was answered;
 * - `connected`: reached again after a problem, until the person has been told;
 * - a problem, which stays until a request is answered, or for `signed-out` until the person signs in.
 */
export type Verdict = 'not-checked' | 'reached' | 'connected' | Problem;

export const isProblem = (verdict: Verdict): verdict is Problem =>
  problems.some((problem) => problem === verdict);

/** Where the connection stands with no check running: the verdict and whether the phone could read the sign-in. */
export type SettledState = 'connected' | 'sign-in-not-checked' | 'not-checked' | Problem;

/** The one state to tell of the connection, wherever a screen names it. */
export type ConnectionState = SettledState | 'checking';

/** A check of the connection that ran to its end, and when it did. */
export interface FinishedCheck {
  readonly at: DateTime.Utc;
  readonly end: CheckEnd;
}

/** Why the server is told as unreachable or having a problem. */
export interface ProblemCause {
  /** How the last request, or a check in its place, ended. */
  readonly end: Failure['kind'];
  /** The check that found it, which knows more; kept while requests only end the same way. */
  readonly check: Option.Option<Exclude<CheckEnd, { readonly _tag: 'Passed' }>>;
}

/** What a server that passed a check said of itself, and when. */
export interface Reported {
  readonly at: DateTime.Utc;
  /** None when it reports none. For show only. */
  readonly version: Option.Option<string>;
  readonly supports: Support;
}

export interface Status {
  readonly verdict: Verdict;
  /** The one state to tell. A running check hides a problem, but not that all is well or signed out. */
  readonly state: ConnectionState;
  /** `state` with a running check left out. */
  readonly settled: SettledState;
  /** What is behind "server unreachable" or "server problem". */
  readonly cause: Option.Option<ProblemCause>;
  /**
   * When the server was last reached for the account shown: when a request last succeeded or, until one has since the app
   * opened, when the newer of its saved workspace and agent lists loaded.
   */
  readonly lastReached: Option.Option<DateTime.Utc>;
  /** How the last request that did not succeed ended, and when; kept after a later one succeeds. */
  readonly lastFailure: Option.Option<FailedOutcome>;
  /** Whether a try the person asked for is running, a check included. */
  readonly retrying: boolean;
  /** Where the running check stands. */
  readonly checking: Option.Option<CheckProgress>;
  /** The last check that ran to its end for this account on this server. One that was stopped leaves the earlier one. */
  readonly lastCheck: Option.Option<FinishedCheck>;
  readonly reported: Option.Option<Reported>;
}

export class ConnectionStatus extends Context.Service<
  ConnectionStatus,
  {
    /** The status now, then every change. */
    readonly status: Stream.Stream<Status>;
    /**
     * Runs `work`, the requests that try again, as the person's one try; nothing while another runs. Until it ends the
     * problem told stays as it is, so one request answered before another fails does not tell of a connection.
     */
    readonly tryAgain: <R>(work: Effect.Effect<void, never, R>) => Effect.Effect<void, never, R>;
    /**
     * Runs a check of the current server as the person's one try, and gives how it ended: none when another try runs or
     * there is no account. Until it ends the word told is not touched by it. Its end, its result and the word that
     * follows are one change.
     */
    readonly check: <R>(
      run: (
        session: ServerSession,
        tell: (progress: CheckProgress) => Effect.Effect<void>,
      ) => Effect.Effect<CheckEnd, never, R>,
    ) => Effect.Effect<Option.Option<CheckEnd>, never, R>;
    /** The person has been told that the connection is back. */
    readonly toldConnected: Effect.Effect<void>;
  }
>()('connection/ConnectionStatus') {}

const sameOwner = (a: AccountOwner, b: AccountOwner) =>
  a.environment === b.environment && a.account === b.account;

/** How long the phone reports no network before it counts, so moving from Wi-Fi to mobile data tells nothing. */
export const offlineDelay = Duration.seconds(1);

/**
 * How long a returned network waits for a request to end before "Phone offline" goes without one: longer than any
 * request that began with it.
 */
export const returnLimit = Duration.sum(parameters.waitLimit, Duration.seconds(1));

/**
 * The phone's network:
 * - `there`: it has one, or has not said;
 * - `gone`: it reports none, for less than `offlineDelay`;
 * - `offline`: it has none;
 * - `back`: it has one again after `offline`, and no request has ended since to say whether the server can be reached.
 */
type Network = 'there' | 'gone' | 'offline' | 'back';

/** When a list the phone holds loaded, and whose it is. */
interface SavedList {
  readonly owner: AccountOwner;
  readonly loadedAt: number;
}

interface Known extends Omit<Status, 'state' | 'settled' | 'checking' | 'cause' | 'lastReached'> {
  readonly network: Network;
  /** The last request's problem with the server and its cause, none once one is answered. */
  readonly server: Option.Option<{
    readonly problem: 'server-unreachable' | 'server-problem';
    readonly cause: ProblemCause;
  }>;
  /** Whether any request to this server was answered. */
  readonly answered: boolean;
  readonly signIn: 'none' | 'signed-in' | 'refused';
  /** Whether the phone failed to read the sign-in it keeps, so requests wait and nothing shows that it works. */
  readonly unreadable: boolean;
  /** The account shown, signed in or refused, on its server. What a check found is told to that account only. */
  readonly owner: Option.Option<AccountOwner>;
  /** When a request to this server last succeeded. */
  readonly lastSuccess: Option.Option<DateTime.Utc>;
  readonly saved: {
    readonly workspaces: Option.Option<SavedList>;
    readonly agents: Option.Option<SavedList>;
  };
  /** The running check: `run` tells it from one started since, whose place a late end must not take. */
  readonly checkRun: Option.Option<{ readonly run: symbol; readonly progress: CheckProgress }>;
  /** How many outcomes are taken in, as the end of a try can take one in before the record's own stream brings it. */
  readonly taken: number;
}

type Change = (known: Known) => Known;

/** The one answer to when the server was last reached. With no account it is nobody's to be told. */
const lastReachedOf = ({ owner, lastSuccess, saved }: Known): Option.Option<DateTime.Utc> => {
  if (Option.isNone(owner)) return Option.none();
  const loaded = [...Option.toArray(saved.workspaces), ...Option.toArray(saved.agents)]
    // The lists follow the session on their own, so for a moment they may still be the previous account's.
    .filter((list) => sameOwner(list.owner, owner.value))
    .map(({ loadedAt }) => loadedAt);
  return Option.orElse(lastSuccess, () =>
    loaded.length === 0 ? Option.none() : Option.some(DateTime.makeUnsafe(Math.max(...loaded))),
  );
};

/** The word that follows from what is known alone. */
const judge = ({ network, signIn, server, answered }: Known): Exclude<Verdict, 'connected'> => {
  if (network === 'offline') return 'phone-offline';
  if (signIn === 'refused') return 'signed-out';
  if (Option.isSome(server)) return server.value.problem;
  if (network === 'back') return 'phone-offline';
  return answered ? 'reached' : 'not-checked';
};

/**
 * Works `verdict` out anew after every change: it comes in as the word told before and leaves as the word to tell now.
 * A recovery is told once, never of a sign-in the phone cannot read, and a running try changes nothing.
 */
const settle = (known: Known): Known => {
  const told = known.verdict;
  const next = judge(known);
  if (known.retrying && isProblem(told) && next !== 'phone-offline') return known;
  // With no account, as in setup, nobody was told of the problem.
  const recovered =
    next === 'reached' &&
    known.signIn !== 'none' &&
    !known.unreadable &&
    (isProblem(told) || told === 'connected');
  return { ...known, verdict: recovered ? 'connected' : next };
};

const settledState = ({ verdict, unreadable }: Known): SettledState => {
  if (isProblem(verdict)) return verdict;
  if (unreadable) return 'sign-in-not-checked';
  return verdict === 'not-checked' ? verdict : 'connected';
};

const stateOf = (known: Known): ConnectionState => {
  const settled = settledState(known);
  return Option.isNone(known.checkRun) || settled === 'connected' || settled === 'signed-out'
    ? settled
    : 'checking';
};

/**
 * What a request's end says of the server. A refusal the server explained is an answer. A refused sign-in is left to
 * the session, which knows whether it was the one in use.
 */
const meaning = (
  end: Outcome['end'],
): 'answered' | 'server-unreachable' | 'server-problem' | 'nothing' => {
  switch (end) {
    case 'succeeded':
    case 'not-allowed':
    case 'not-found':
    case 'not-accepted':
    case 'feature-turned-off':
    case 'too-many-requests':
      return 'answered';
    case 'unreachable':
      return 'server-unreachable';
    case 'took-too-long':
    case 'server-problem':
    case 'unreadable':
    case 'address-not-allowed':
      return 'server-problem';
    case 'signed-out':
    case 'sign-in-unreadable':
      return 'nothing';
  }
};

/** Whether this end of a request is an answer of the server's, so its connection works. */
export const isAnswer = (end: Outcome['end']) => meaning(end) === 'answered';

/**
 * Whether a failure is about the connection, which the status tells, or about what was asked. A refused sign-in is, by
 * way of the session.
 */
export const isAboutConnection = (kind: Failure['kind']): boolean => {
  if (kind === 'signed-out') return true;
  const says = meaning(kind);
  return says !== 'answered' && says !== 'nothing';
};

const requestEnded =
  ({ ended, last, lastSuccess, lastFailure }: Reached): Change =>
  (known) => {
    if (Option.isNone(last) || ended <= known.taken) return known;
    const { end } = last.value;
    const next: Known = {
      ...known,
      taken: ended,
      lastSuccess,
      lastFailure,
    };
    const says = meaning(end);
    if (says === 'nothing') return next;
    // A success is an answer too: naming it leaves only a failure's kind below, which the types cannot tell from `says`.
    if (says === 'answered' || end === 'succeeded')
      // A reply taken in just as the network went says nothing of the time after it.
      return {
        ...next,
        network: known.network === 'gone' ? 'gone' : 'there',
        server: Option.none(),
        answered: true,
      };
    // Without a network the failure is the phone's, and it confirms that there is none.
    if (known.network === 'gone' || known.network === 'offline')
      return { ...next, network: 'offline' };
    const check = Option.flatMap(known.server, ({ cause }) =>
      cause.end === end ? cause.check : Option.none(),
    );
    return {
      ...next,
      network: 'there',
      server: Option.some({ problem: says, cause: { end, check } }),
    };
  };

const withCheck = (server: Known['server'], check: ProblemCause['check']): Known['server'] =>
  Option.map(server, (told) => ({ ...told, cause: { ...told.cause, check } }));

/** A check ended, and what it found is taken in. With no network its failure was the phone's, not the server's. */
const checkEnded =
  (finished: FinishedCheck): Change =>
  (known) => {
    const { at, end } = finished;
    return {
      ...known,
      checkRun: Option.none(),
      lastCheck: Option.some(finished),
      reported:
        end._tag === 'Failed'
          ? known.reported
          : Option.some({ at, version: end.checked.version, supports: end.checked.supports }),
      server:
        end._tag === 'Passed' || known.network !== 'there'
          ? known.server
          : withCheck(known.server, Option.some(end)),
    };
  };

/** Forgets the word told before, so what follows is no recovery from it. `settle` then works out the word to tell. */
const forgetTold: Change = (known) => ({ ...known, verdict: 'not-checked' });

/** What checks found belongs to one account on one server. A check still running goes on and tells nobody. */
const forgetChecks: Change = (known) => ({
  ...known,
  checkRun: Option.none(),
  lastCheck: Option.none(),
  reported: Option.none(),
  server: withCheck(known.server, Option.none()),
});

/** Another server: nothing is known of it, and the phone's network is what it was. */
const serverChanged: Change = (known) => ({
  ...forgetChecks(forgetTold(known)),
  server: Option.none(),
  answered: false,
  taken: 0,
  lastSuccess: Option.none(),
  lastFailure: Option.none(),
});

const networkGone: Change = (known) => ({
  ...known,
  network: known.network === 'there' || known.network === 'gone' ? 'gone' : 'offline',
});
const networkStaysGone: Change = (known) => ({ ...known, network: 'offline' });
const networkThere: Change = (known) => ({
  ...known,
  network: known.network === 'offline' || known.network === 'back' ? 'back' : 'there',
});
/** No request ended since the network came back: "Phone offline" goes, with no "Connected", as nothing showed one. */
const returnUnanswered: Change = (known) =>
  known.network === 'back' ? { ...forgetTold(known), network: 'there' } : known;

type SignedIn = Pick<Known, 'signIn' | 'unreadable' | 'owner'>;

const signInOf = (session: SessionView): SignedIn => {
  if (session.status === 'signed-in') {
    const { environment, account, unreadable } = session;
    const owner = Option.some({ environment, account: account.id });
    return { signIn: 'signed-in', unreadable, owner };
  }
  if (session.status === 'signed-out' && Option.isSome(session.account)) {
    const { environment, account } = session;
    const owner = Option.some({ environment, account: account.value.id });
    return { signIn: 'refused', unreadable: false, owner };
  }
  return { signIn: 'none', unreadable: false, owner: Option.none() };
};

const sameOwners = Option.makeEquivalence(sameOwner);

const sameSignIn = (a: SignedIn, b: SignedIn) =>
  a.signIn === b.signIn && a.unreadable === b.unreadable && sameOwners(a.owner, b.owner);

const signInChanged =
  (next: SignedIn): Change =>
  (before) => {
    const known = {
      ...(sameOwners(before.owner, next.owner) ? before : forgetChecks(before)),
      ...next,
    };
    // Signing out is no recovery: what was told of the connection ends with the account.
    return next.signIn === 'none' ? { ...forgetTold(known), server: Option.none() } : known;
  };

/** A list the phone holds was read, loaded or put away with its account. */
const listHeld =
  (list: keyof Known['saved'], held: Option.Option<SavedList>): Change =>
  (known) => ({ ...known, saved: { ...known.saved, [list]: held } });

/** `first` at once, and `later` after `delay`, unless a newer signal replaces this one before then. */
const nowAndAfter = (first: Change, delay: Duration.Duration, later: Change) =>
  Stream.concat(Stream.succeed(first), Stream.fromEffect(Effect.as(Effect.sleep(delay), later)));

/**
 * The one place that combines what the app knows of its connection: the phone's network, how each request to the
 * current server ended, from its record (adr-004 decision 14), a refused sign-in, and when the lists the phone holds
 * loaded. It sends nothing itself and knows no screen. It is kept in memory only.
 */
export const layer = Layer.effect(
  ConnectionStatus,
  Effect.gen(function* () {
    const server = yield* Server;
    const signals = yield* DeviceSignals;
    const session = yield* Session;
    const workspaces = yield* WorkspaceChoice;
    const agents = yield* AgentList;

    const known = yield* SubscriptionRef.make<Known>({
      network: 'there',
      server: Option.none(),
      answered: false,
      signIn: 'none',
      unreadable: false,
      owner: Option.none(),
      saved: { workspaces: Option.none(), agents: Option.none() },
      checkRun: Option.none(),
      lastCheck: Option.none(),
      reported: Option.none(),
      taken: 0,
      lastSuccess: Option.none(),
      lastFailure: Option.none(),
      retrying: false,
      verdict: 'not-checked',
    });
    const apply = (change: Change) =>
      SubscriptionRef.update(known, (before) => settle(change(before)));

    const network = Stream.switchMap(signals.networkChanges, ({ type }) =>
      type === 'none'
        ? nowAndAfter(networkGone, offlineDelay, networkStaysGone)
        : nowAndAfter(networkThere, returnLimit, returnUnanswered),
    );
    const requests = Stream.switchMap(server.sessions, ({ activity }) =>
      Stream.concat(Stream.succeed(serverChanged), Stream.map(activity.reached, requestEnded)),
    );
    const signIn = session.view.pipe(
      Stream.map(signInOf),
      Stream.changesWith(sameSignIn),
      Stream.map(signInChanged),
    );
    const workspacesHeld = Stream.map(workspaces.view, (view) =>
      listHeld(
        'workspaces',
        view.status === 'none'
          ? Option.none()
          : Option.map(view.snapshot, ({ copy: { loadedAt } }) => ({
              owner: view.owner,
              loadedAt,
            })),
      ),
    );
    const agentsHeld = Stream.map(agents.view, (view) =>
      listHeld(
        'agents',
        view.status === 'none'
          ? Option.none()
          : Option.map(view.copy, ({ loadedAt }) => ({ owner: view.owner, loadedAt })),
      ),
    );
    for (const changes of [network, requests, signIn, workspacesHeld, agentsHeld])
      yield* Effect.forkScoped(Stream.runForEach(changes, apply));

    /** Starts the person's one try with `change`; false while another runs, or when `change` gives none. */
    const startTry = (change: (known: Known) => Option.Option<Known>) =>
      SubscriptionRef.modify(known, (before): [boolean, Known] => {
        const next = before.retrying ? Option.none<Known>() : change(before);
        return [
          Option.isSome(next),
          Option.match(next, {
            onNone: () => before,
            onSome: (started) => ({ ...started, retrying: true }),
          }),
        ];
      });
    // The try's last outcome, a sign-in it ended and its own end are one change: apart, the old problem would be told
    // again in between.
    const tryEnded = (finish: Change = (before) => before) =>
      Effect.gen(function* () {
        const { activity } = yield* server.current;
        const reached = yield* Stream.runHead(activity.reached);
        const signedIn = yield* Stream.runHead(session.view);
        yield* apply((before) => {
          const after = Option.match(signedIn, {
            onNone: () => before,
            onSome: (view) => signInChanged(signInOf(view))(before),
          });
          const taken = Option.match(reached, {
            onNone: () => after,
            onSome: (now) => requestEnded(now)(after),
          });
          return { ...finish(taken), retrying: false };
        });
      });

    return ConnectionStatus.of({
      status: SubscriptionRef.changes(known).pipe(
        Stream.map(
          (now): Status => ({
            verdict: now.verdict,
            state: stateOf(now),
            settled: settledState(now),
            cause: Option.map(now.server, ({ cause }) => cause),
            lastReached: lastReachedOf(now),
            lastFailure: now.lastFailure,
            retrying: now.retrying,
            checking: Option.map(now.checkRun, ({ progress }) => progress),
            lastCheck: now.lastCheck,
            reported: now.reported,
          }),
        ),
        Stream.changesWith(
          (a, b) =>
            a.verdict === b.verdict &&
            a.state === b.state &&
            a.settled === b.settled &&
            a.retrying === b.retrying &&
            Equal.equals(a.lastReached, b.lastReached) &&
            a.lastFailure === b.lastFailure &&
            Option.getOrUndefined(a.cause) === Option.getOrUndefined(b.cause) &&
            Option.getOrUndefined(a.checking) === Option.getOrUndefined(b.checking) &&
            a.lastCheck === b.lastCheck &&
            a.reported === b.reported,
        ),
      ),
      tryAgain: (work) =>
        Effect.uninterruptibleMask((restore) =>
          Effect.gen(function* () {
            if (!(yield* startTry(Option.some))) return;
            yield* restore(work).pipe(Effect.ensuring(tryEnded()));
          }),
        ),
      check: (run) =>
        Effect.uninterruptibleMask((restore) =>
          Effect.gen(function* () {
            const mine = Symbol('check');
            const running = (progress: CheckProgress) => Option.some({ run: mine, progress });
            /** Changes what this check may, unless its account or server is no longer the one shown. */
            const whileMine =
              (change: Change): Change =>
              (before) =>
                Option.exists(before.checkRun, ({ run }) => run === mine) ? change(before) : before;
            const started = yield* startTry((before) =>
              before.signIn === 'none'
                ? Option.none()
                : Option.some({ ...before, checkRun: running({ _tag: 'At', step: 'reach' }) }),
            );
            if (!started) return Option.none();
            const tell = (progress: CheckProgress) =>
              apply(whileMine((before) => ({ ...before, checkRun: running(progress) })));
            const stopped = whileMine((before) => ({ ...before, checkRun: Option.none() }));
            const end = yield* restore(
              Effect.flatMap(server.current, (now) => run(now, tell)),
            ).pipe(Effect.onError(() => tryEnded(stopped)));
            const at = yield* DateTime.now;
            yield* tryEnded(whileMine(checkEnded({ at, end })));
            return Option.some(end);
          }),
        ),
      toldConnected: apply((before) =>
        before.verdict === 'connected' ? { ...before, verdict: 'reached' } : before,
      ),
    });
  }),
);
