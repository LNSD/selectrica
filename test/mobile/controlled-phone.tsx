import AsyncStorage from '@react-native-async-storage/async-storage';
import { act } from '@testing-library/react-native';
import { Duration, Effect, Layer, Option } from 'effect';
import { Socket } from 'effect/socket';
import { vi } from 'vitest';
import type { AppPhase, NetworkType } from '../../src/client/signals';
import { fakeSignals } from '../../src/client/test-signals';
import { AnsweringSocket, type FakeSocket } from '../../src/client/test-socket';
import {
  type Answer,
  appClientLayer,
  json,
  transportFailure,
} from '../../src/client/test-transport';
import { closeApp, type RenderAppOptions, realWorkEnds, renderApp } from './render-app';
import { secureStore } from './secure-store.setup';
import { testAccount } from './signed-in';

/** A request the server has received and not answered. */
interface Held {
  /** Resolves once a request is held. */
  readonly asked: Promise<void>;
  /** Answers every request held here, and lets the app take the answer in. */
  readonly release: (answer: Answer) => Promise<void>;
}

/**
 * A phone whose connection, clock and storage a test moves by hand. The app's own services, screens and navigation run
 * over it. Live updates run whenever a dial finds it connected. The clock starts at `now` and moves only through
 * `pass`. Call `reset` after each test.
 */
export const controlledPhone = (now: Date) => {
  // Read on every start, whatever a test is about: the person signed in, and a workspace with no computers, skills,
  // tasks, activity, autopilots, squads or issues unless the test answers otherwise.
  const quiet: ReadonlyArray<[string, Answer]> = [
    ['/api/me', () => json(200, testAccount)],
    ['/api/runtimes', () => json(200, [])],
    ['/api/skills', () => json(200, [])],
    ['/api/agent-task-snapshot', () => json(200, [])],
    ['/api/agent-activity-30d', () => json(200, [])],
    ['/api/autopilots', () => json(200, { autopilots: [], total: 0 })],
    ['/api/autopilots/usage', () => json(200, { action: 'off', reached: null, reset_at: null })],
    ['/api/squads', () => json(200, [])],
    ['/api/chat/sessions', () => json(200, [])],
    ['/api/chat/pending-tasks', () => json(200, { tasks: [] })],
    ['/api/issues', () => json(200, { issues: [], total: 0 })],
    // A server that names no web app.
    ['/api/config', () => json(200, {})],
  ];
  const answers = new Map(quiet);
  const sent: Array<string> = [];
  let connected = true;
  let liveAllowed = true;
  let acceptDelay = 0;
  let waiting = 0;
  let sockets: Array<FakeSocket> = [];

  const signals = Effect.runSync(fakeSignals);
  const dialled = Layer.succeed(Socket.WebSocketConstructor, (url: string) => {
    const socket = new AnsweringSocket(url);
    sockets.push(socket);
    setTimeout(() => {
      if (!connected || !liveAllowed) return socket.drop();
      socket.open();
      const accept = () => socket.receive({ type: 'auth_ack' });
      if (acceptDelay === 0) accept();
      else setTimeout(accept, acceptDelay);
    });
    return socket;
  });
  /** What a path that names one thing answers unless the test says otherwise. */
  const quietOf = (path: string): Answer | undefined => {
    // The members and the runs name a workspace or an agent in the path, and a version its skill.
    if (
      /^\/api\/(workspaces\/[^/]+\/members|agents\/[^/]+\/tasks|skills\/[^/]+\/versions)$/.test(
        path,
      )
    )
      return () => json(200, []);
    if (/^\/api\/chat\/sessions\/[^/]+\/messages\/page$/.test(path))
      return () => json(200, { messages: [], limit: 50, has_more: false });
    // The agent has nothing to do there.
    if (/^\/api\/chat\/sessions\/[^/]+\/pending-task$/.test(path))
      return () => json(200, { supports_queue: true, can_supplement: false });
    if (/^\/api\/chat\/sessions\/[^/]+\/read$/.test(path))
      return () => new Response(null, { status: 204 });
    if (/^\/api\/tasks\/[^/]+\/messages$/.test(path)) return () => json(200, []);
    // A skill with nothing written in it and no files.
    if (/^\/api\/skills\/[^/]+$/.test(path)) return () => json(200, { content: '', files: [] });
    return undefined;
  };
  const answered: Answer = (request) => {
    const { pathname } = new URL(request.url);
    sent.push(pathname);
    if (!connected) return transportFailure(request);
    const answer = answers.get(pathname) ?? quietOf(pathname);
    return answer === undefined
      ? Effect.die(new Error(`The test gave no answer for ${pathname}`))
      : answer(request);
  };
  const services = Layer.merge(appClientLayer(answered, { sockets: dialled }), signals.layer);

  /** In steps, each of which lets what it started end: one long step can end before the phone's stores have answered. */
  const pass = async (duration: Duration.Input) => {
    const whole = Duration.toMillis(duration);
    const step = Math.max(1, Math.ceil(whole / 10));
    for (let left = whole; left > 0; left -= step)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(Math.min(left, step));
        await realWorkEnds();
      });
  };

  const start = async (initialUrl = '/', routes?: RenderAppOptions['routes']) => {
    if (!vi.isFakeTimers()) {
      vi.useFakeTimers();
      vi.setSystemTime(now);
    }
    await renderApp({ initialUrl, routes, client: services });
  };

  /** Ends the app's process, and fails when a request or a timer is left. */
  const stop = async () => {
    await closeApp(() => waiting > 0);
    if (!vi.isFakeTimers()) return;
    const timers = vi.getTimerCount();
    if (waiting > 0 || timers > 0)
      throw new Error(`The stopped app left ${waiting} requests and ${timers} timers`);
  };

  /** Removes what is stored under every key that `keep` refuses, in app storage and the protected store. */
  const forget = async (keep: (key: string) => boolean) => {
    const lost = (await AsyncStorage.getAllKeys()).filter((key) => !keep(key));
    await AsyncStorage.multiRemove(lost);
    for (const key of [...secureStore.keys()]) if (!keep(key)) secureStore.delete(key);
  };

  return {
    /** Answers every later request for `path`. A request already held stays held. */
    answer: (path: string, answer: Answer) => void answers.set(path, answer),
    /** Holds every later request for `path`, until another answer is set for it. */
    hold: (path: string): Held => {
      const asked = Promise.withResolvers<void>();
      const released = Promise.withResolvers<Answer>();
      answers.set(path, (request) =>
        Effect.gen(function* () {
          waiting += 1;
          asked.resolve();
          const answer = yield* Effect.promise(() => released.promise);
          const answered = answer(request);
          return Effect.isEffect(answered) ? yield* answered : answered;
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              waiting -= 1;
            }),
          ),
        ),
      );
      return {
        asked: asked.promise,
        release: (answer) => act(async () => released.resolve(answer)),
      };
    },
    /** The live connection drops, and every later request and dial fails to reach the server. */
    disconnect: () =>
      act(async () => {
        connected = false;
        sockets.at(-1)?.drop();
      }),
    /** The live connection alone drops. */
    dropLive: () => act(async () => sockets.at(-1)?.drop()),
    /**
     * Later requests reach the server again, and dials too unless `live` is false; the app finds out when it next
     * tries.
     */
    reconnect: ({ live = true }: { live?: boolean } = {}) => {
      connected = true;
      liveAllowed = live;
    },
    /** The server accepts every later dial only this long after it opens. */
    acceptAfter: (delay: Duration.Input) => {
      acceptDelay = Duration.toMillis(delay);
    },
    /** The server sends a live event of `type`, with a `payload` when the test is about what it names. */
    event: (type: string, payload?: object) =>
      act(async () =>
        sockets.at(-1)?.receive(payload === undefined ? { type } : { type, payload }),
      ),
    /** The phone reports this network, `none` in flight mode. It changes nothing of what a request meets. */
    network: (type: NetworkType) =>
      act(() => Effect.runPromise(signals.network({ type, online: Option.none() }))),
    /** The phone reports that the app went to the background or came back. */
    app: (phase: AppPhase) => act(() => Effect.runPromise(signals.app(phase))),
    /** The path of every request sent since the phone was made or reset, in order. */
    sent: (): ReadonlyArray<string> => sent,
    /** How many requests wait for an answer. */
    waiting: () => waiting,
    /** Moves the clock, and lets the app do what falls due. */
    pass,
    start,
    stop,
    /**
     * Stops the app and starts it again, `at` a link's path if given, over what `keep` accepts of the stored keys;
     * everything when absent.
     */
    restart: async ({
      keep = () => true,
      at,
    }: {
      keep?: (key: string) => boolean;
      at?: string;
    } = {}) => {
      await stop();
      await forget(keep);
      await start(at);
    },
    /** Stops the app and empties the phone, for the next test to start on a new one. */
    reset: async () => {
      try {
        await stop();
      } finally {
        await forget(() => false);
        answers.clear();
        for (const [path, answer] of quiet) answers.set(path, answer);
        sent.length = 0;
        sockets = [];
        connected = true;
        liveAllowed = true;
        acceptDelay = 0;
        vi.useRealTimers();
      }
    },
  };
};
