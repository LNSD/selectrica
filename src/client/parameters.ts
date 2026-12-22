import { Duration } from 'effect';

/**
 * Every number of the Multica client, set in one place and read by the code and its tests alike
 * (adr-004, Parameters). Each is a starting value, to be tuned on a device.
 */
export const parameters = {
  /** PAR-001: the whole call, every attempt, repeat, delay, body read and decode included. */
  waitLimit: Duration.seconds(30),
  /** PAR-002: one attempt of a repeat-safe request, to its response headers. */
  attemptLimit: Duration.seconds(9),
  /** PAR-003: at most two repeats of a repeat-safe request, after 0.5 s then 1 s, with jitter. */
  repeats: { times: 2, firstDelay: Duration.millis(500), factor: 2 },
  /** Jitter of PAR-003: each delay is its base value times a factor drawn uniformly in this range. */
  jitter: { min: 0.8, max: 1.2 },
  /**
   * PAR-009: how long a loading state or a refresh lasts before the screen reader announces it. The design system's
   * `shortDelay` is the same value; `src/runtime/delay.test.ts` keeps the two equal.
   */
  announceDelay: Duration.millis(1000),
  /** PAR-004: the live connection's dial through `auth_ack`; reaching it counts as a drop. */
  connectLimit: Duration.seconds(8),
  /** PAR-005: the live back-off, 1 s doubling to a cap of 30 s, with the jitter above, reset by `auth_ack`. */
  backoff: { first: Duration.seconds(1), factor: 2, cap: Duration.seconds(30) },
  /** PAR-006: how often the app pings a running live connection. */
  pingInterval: Duration.seconds(15),
  /** PAR-007: how long the app waits for a `pong` before it counts the connection as dropped. */
  pongLimit: Duration.seconds(5),
  /** PAR-012: how long the live connection stays open in the background before the client closes it. */
  gracePeriod: Duration.seconds(30),
  /** PAR-010: the bound within which live updates resume with no device signal, when the first dial succeeds. */
  liveResumeBound: Duration.seconds(30),
  /** PAR-008: how long a drop waits for `auth_ack` before "paused" shows. */
  pauseDelay: Duration.seconds(2),
  /**
   * PAR-011: the live socket's buffer high-water mark, in bytes. **Provisional** (DEF-006): the ADR leaves it
   * pending until the device run records the frame sizes (SEL-117); this value only bounds the buffer until then.
   */
  liveHighWaterMark: 1024 * 1024,
  /** PAR-013: every this many consecutive ends before `auth_ack`, one classifying request is made. */
  classifyEvery: 3,
} as const;
