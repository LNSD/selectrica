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
  /** PAR-009: how long a loading state or a refresh lasts before the screen reader announces it. */
  announceDelay: Duration.seconds(1),
} as const;
