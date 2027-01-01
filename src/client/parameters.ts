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
  /** How long the server recognises the `Idempotency-Key` of a change (adr-004 decision 9). */
  keyLife: Duration.days(7),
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
  /** PAR-011: the live socket's buffer high-water mark, in bytes: about ten times the largest frame a device received. */
  liveHighWaterMark: 1024 * 1024,
  /** PAR-013: every this many consecutive ends before `auth_ack`, one classifying request is made. */
  classifyEvery: 3,
  /**
   * The limits of a workspace's logo, which adr-019 leaves to the build. It is drawn 32 points wide.
   * - `bytes`: 5 MiB, above any logo exported for the web, and little enough to download again after each refresh when it
   *   turns out unusable.
   * - `side`: 4096 pixels, which decode to 64 MB. Android stops the app when it draws a bitmap over 100 MB, and a kept
   *   logo would do so again at every start.
   * - `redirects`: as many as the server check follows. Multica sends one.
   */
  logo: { bytes: 5 * 1024 * 1024, side: 4096, redirects: 5 },
  /**
   * The limits of an agent's picture (adr-020 decision 8), tighter than a logo's since a workspace has many agents.
   */
  agentPicture: { bytes: 2 * 1024 * 1024, side: 2048, redirects: 5 },
  /**
   * The limits of an image in a conversation. No redirect is followed, as its request carries the sign-in.
   * - `bytes`: 10 MiB. The camera of a phone makes less, and the server's smaller copies are far under it.
   * - `side`: 4096 pixels, which decode to 64 MB: Android stops the app when it draws a bitmap over 100 MB.
   * - `held`: 24 MiB of what is shown stays in memory, as text, so that scrolling back loads nothing again.
   */
  chatImage: {
    bytes: 10 * 1024 * 1024,
    side: 4096,
    redirects: 0,
    held: 24 * 1024 * 1024,
  },
  /**
   * The limits of an image sent with a message.
   * - `bytes`: what the server takes, 100 MiB at both bounds (upstream `server/internal/handler/file_upload_limits.go`, read at
   *   `2e230d5e` and `88c2c27d`).
   * - `wait`: in place of PAR-001. A photo of 8 MB needs over two minutes at half a megabit a second, and the person can
   *   cancel all the while.
   */
  chatUpload: { bytes: 100 * 1024 * 1024, wait: Duration.minutes(5) },
  /** How many logos, pictures and images of conversations load at once, together, so a long list leaves the connection to what is waited for. */
  imagesAtOnce: 3,
  /** How long a picture that failed to load is not asked for again (adr-020 decision 5). */
  pictureWait: Duration.minutes(5),
} as const;
