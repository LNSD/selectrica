import { Context, Effect, Layer, Option, Record, Ref, Schema, Stream, Struct } from 'effect';
import type * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientRequest from 'effect/http/HttpClientRequest';
import { read } from './call';
import type { ClientFailure } from './failure';
import { Server, type ServerSession } from './server';
import { appMoves, DeviceSignals } from './signals';
import { tolerantOptional } from './tolerant';

const flag = Schema.optionalKey(Schema.Boolean);

/**
 * The capabilities a Multica server declares in `GET /api/config` as `*_supported` flags (adr-004 decision 15). The
 * one place a flag is added: its decoding, the support reported for it and setup's identity check follow from here.
 *
 * @server since Multica v0.4.30
 */
const CapabilityFlags = Schema.Struct({
  /** @server since Multica v0.4.30 */
  local_worktree_supported: flag,
  /** @server since Multica v0.4.35 */
  agent_conversation_starters_supported: flag,
  /** @server since Multica v0.11.0 */
  webhook_payload_conditions_supported: flag,
  /** @server since Multica v0.5.2 */
  issue_create_properties_supported: flag,
  /** @server since Multica v0.13.0 */
  issue_blockers_supported: flag,
  /** @server since Multica v0.4.44 */
  comment_delete_keep_replies_supported: flag,
  /** @server since Multica v0.10.0 */
  issue_batch_ops_supported: flag,
});

/** The name of every declared flag, in the order declared. */
export const capabilityNames = Struct.keys(CapabilityFlags.fields);

export type Capability = (typeof capabilityNames)[number];

/** Whether the server declares each capability. An absent flag is unsupported (FR-029). */
export type Support = { readonly [C in Capability]: boolean };

export interface Capabilities {
  readonly supports: Support;
  /** The version the server reports, for diagnostics only; support is never decided from it (FR-031). */
  readonly serverVersion: Option.Option<string>;
  /** The address of the server's web app as sent, which `issueAddress` alone turns into a link. */
  readonly webApp: Option.Option<string>;
}

/**
 * The reply of `GET /api/config`. Unknown properties, `feature_flags` among them, are dropped by the decode
 * (decision 16, FR-033).
 *
 * @server since Multica v0.2.0
 */
export const ServerConfig = Schema.Struct({
  /** @server since Multica v0.4.2 */
  server_version: Schema.optionalKey(Schema.String),
  /**
   * Where the server's web app is. Multica Cloud leaves it out on purpose (upstream
   * `server/internal/handler/config.go`, read at v0.17.0, `1d0a818`). One of another form reads as none, so it never
   * costs the reply.
   *
   * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
   */
  daemon_app_url: tolerantOptional(Schema.String),
  ...CapabilityFlags.fields,
});

export const supportOf = (config: typeof ServerConfig.Type): Support =>
  Record.map(CapabilityFlags.fields, (_field, name) => config[name] === true);

const toCapabilities = (config: typeof ServerConfig.Type): Capabilities => ({
  supports: supportOf(config),
  serverVersion: Option.fromUndefinedOr(config.server_version),
  webApp: Option.fromNullishOr(config.daemon_app_url),
});

/**
 * One read of `GET /api/config`, needing no credential. Screens learn capabilities from `ServerCapabilities`
 * (decision 15).
 *
 * @server since Multica v0.2.0
 */
export const readCapabilities = read(
  'read server capabilities',
  HttpClientRequest.get('/api/config'),
  ServerConfig,
).pipe(Effect.map(toCapabilities));

export class ServerCapabilities extends Context.Service<
  ServerCapabilities,
  {
    /**
     * The current server's capabilities. After a failed read it reads again; if that fails it keeps the last
     * result from the same server (FR-081), and with nothing learned it fails with the read's failure (FR-032).
     */
    readonly current: Effect.Effect<Capabilities, ClientFailure>;
    /** Reads the capabilities again now, keeping the last result from the same server if the read fails. */
    readonly refresh: Effect.Effect<void>;
  }
>()('client/ServerCapabilities') {}

interface State {
  readonly session: ServerSession;
  readonly learned: Option.Option<Capabilities>;
  readonly failedRead: Option.Option<ClientFailure>;
}

/** Reads the capabilities at once, again on every change of server and on every return to the foreground (FR-063). */
export const layer = Layer.effect(
  ServerCapabilities,
  Effect.gen(function* () {
    const server = yield* Server;
    const signals = yield* DeviceSignals;
    const context = yield* Effect.context<Server | HttpClient.HttpClient>();
    const state = yield* Ref.make<State>({
      session: yield* server.current,
      learned: Option.none(),
      failedRead: Option.none(),
    });

    const readNow = Effect.gen(function* () {
      const session = yield* server.current;
      const result = yield* Effect.result(readCapabilities);
      yield* Ref.update(state, (previous) => {
        const learned =
          previous.session === session ? previous.learned : Option.none<Capabilities>();
        return result._tag === 'Success'
          ? { session, learned: Option.some(result.success), failedRead: Option.none() }
          : { session, learned, failedRead: Option.some(result.failure) };
      });
    }).pipe(Effect.provideContext(context));

    yield* server.sessions.pipe(
      // A read cut short by a change of server must not end the loop, or no later change would read.
      Stream.runForEach(() => Effect.exit(readNow)),
      Effect.forkScoped,
    );
    yield* appMoves(signals.appPhases).pipe(
      Stream.filter((move) => move === 'return'),
      Stream.runForEach(() => Effect.exit(readNow)),
      Effect.forkScoped,
    );

    return ServerCapabilities.of({
      refresh: readNow,
      current: Effect.gen(function* () {
        const session = yield* server.current;
        const before = yield* Ref.get(state);
        // Read again for another server, after a failed read (FR-063), or with nothing learned yet; a failed read
        // after a successful one keeps the earlier result (FR-081).
        if (
          before.session !== session ||
          Option.isSome(before.failedRead) ||
          Option.isNone(before.learned)
        ) {
          yield* readNow;
        }
        const after = yield* Ref.get(state);
        if (Option.isSome(after.learned)) return after.learned.value;
        return yield* Option.match(after.failedRead, {
          // Reached only when the read was cut short by a change of server: there is no result to give.
          onNone: () => Effect.interrupt,
          onSome: (failure) => Effect.fail(failure),
        });
      }),
    });
  }),
);
