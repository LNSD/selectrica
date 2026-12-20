// Starts a disposable Multica server at one bound of the supported range, as adr-006 decision 22 sets it out:
// the bound's published backend image on an empty pgvector database, with only the settings that decision lists.
import { randomInt } from 'node:crypto';
import {
  GenericContainer,
  getContainerRuntimeClient,
  ImageName,
  Network,
  type StartedNetwork,
  type StartedTestContainer,
  Wait,
} from 'testcontainers';

/**
 * A container whose published ports are bound to 127.0.0.1 only, so nothing outside the machine reaches the server
 * (adr-006 decision 22). Testcontainers has no option for the host IP, so the binding is set on its host config.
 */
class LoopbackContainer extends GenericContainer {
  withLoopbackPort(port: number): this {
    this.withExposedPorts(port);
    this.hostConfig.PortBindings = {
      ...this.hostConfig.PortBindings,
      [`${port}/tcp`]: [{ HostIp: '127.0.0.1', HostPort: '0' }],
    };
    return this;
  }
}

const postgresImage = 'pgvector/pgvector:pg17';
const backendImage = (tag: string) => `ghcr.io/multica-ai/multica-backend:${tag}`;

export interface BoundServer {
  /** The server's base URL, reachable from the test process. */
  readonly url: string;
  /** The backend image's repository digest, `ghcr.io/...@sha256:...`. */
  readonly digest: string;
  /** The host addresses the engine reports the backend's port published on. */
  readonly hostIps: ReadonlyArray<string>;
  /** The sign-in code this run generated, passed as `MULTICA_DEV_VERIFICATION_CODE`; never stored. */
  readonly code: string;
  /** Stops the database, for an outcome that needs the server unable to reach it. */
  readonly stopDatabase: () => Promise<void>;
  readonly stop: () => Promise<void>;
}

export const startServer = async ({
  tag,
  sha,
}: {
  tag: string;
  sha: string;
}): Promise<BoundServer> => {
  const network: StartedNetwork = await new Network().start();
  let database: StartedTestContainer | undefined;
  let backend: StartedTestContainer | undefined;
  let databaseStopped = false;
  const stopDatabase = async () => {
    if (database === undefined || databaseStopped) return;
    databaseStopped = true;
    await database.stop();
  };
  const stopAll = async () => {
    await backend?.stop();
    await stopDatabase();
    await network.stop();
  };
  // Generated for each run, never a literal (adr-006 decision 22).
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  try {
    database = await new GenericContainer(postgresImage)
      .withNetwork(network)
      .withNetworkAliases('postgres')
      .withEnvironment({
        POSTGRES_USER: 'multica',
        POSTGRES_PASSWORD: 'multica',
        POSTGRES_DB: 'multica',
      })
      .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/, 2))
      .start();
    backend = await new LoopbackContainer(backendImage(tag))
      .withNetwork(network)
      .withLoopbackPort(8080)
      .withEnvironment({
        DATABASE_URL: 'postgres://multica:multica@postgres:5432/multica?sslmode=disable',
        APP_ENV: 'test',
        DO_NOT_TRACK: '1',
        MULTICA_DEV_VERIFICATION_CODE: code,
      })
      .withWaitStrategy(Wait.forHttp('/healthz', 8080).forStatusCode(200))
      .start();

    const url = `http://${backend.getHost()}:${backend.getMappedPort(8080)}`;
    // Identity: the server must report the bound's full commit before any test request (decision 22).
    const health = (await (await fetch(`${url}/health`)).json()) as { commit?: unknown };
    if (health.commit !== sha)
      throw new Error(`${tag}: server reports commit ${String(health.commit)}, expected ${sha}`);

    const client = await getContainerRuntimeClient();
    // The limit of decision 22, as the engine reports it: every published binding is on 127.0.0.1.
    const inspected = await client.container.inspect(client.container.getById(backend.getId()));
    const bindings = Object.values(inspected.NetworkSettings.Ports ?? {}).flatMap(
      (list) => list ?? [],
    );
    const hostIps = bindings.map(({ HostIp }) => HostIp);
    if (hostIps.length === 0 || hostIps.some((ip) => ip !== '127.0.0.1'))
      throw new Error(
        `${tag}: the backend is published on ${hostIps.join(', ') || 'no address'}, not only 127.0.0.1`,
      );
    const image = await client.image.inspect(ImageName.fromString(backendImage(tag)));
    const digest = image.RepoDigests?.[0] ?? image.Id;

    return { url, digest, hostIps, code, stopDatabase, stop: stopAll };
  } catch (error) {
    await stopAll();
    throw error;
  }
};
