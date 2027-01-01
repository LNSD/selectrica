// Starts a disposable Multica server at one bound of the supported range, as adr-006 decision 22 sets it out:
// the bound's published backend image on an empty pgvector database, with only the settings that decision lists.
import { randomBytes, randomInt } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import {
  GenericContainer,
  getContainerRuntimeClient,
  ImageName,
  Network,
  type StartedNetwork,
  type StartedTestContainer,
  Wait,
} from 'testcontainers';
import { WorkspaceId } from '../../src/client/workspaces';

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
  /** Freezes the backend, so a request waits unanswered until `resume`; for a device's loading state. */
  readonly pause: () => Promise<void>;
  readonly resume: () => Promise<void>;
  readonly stop: () => Promise<void>;
}

/** `extra` holds settings beyond those every run has, each proposed by adr-006 decision 22. */
export const startServer = async (
  { tag, sha }: { tag: string; sha: string },
  extra: Readonly<Record<string, string>> = {},
): Promise<BoundServer> => {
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
        ...extra,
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

    const container = client.container.getById(backend.getId());
    const pause = async () => {
      await container.pause();
    };
    const resume = async () => {
      await container.unpause();
    };

    return { url, digest, hostIps, code, stopDatabase, pause, resume, stop: stopAll };
  } catch (error) {
    await stopAll();
    throw error;
  }
};

/**
 * A plain setup request: the test account, its workspaces and tokens (adr-006 decision 23), and the guest of
 * OUT-004. `headers` carries extra headers, such as the `X-Workspace-ID` a project is made in.
 */
export const post = async (
  url: string,
  path: string,
  body: object,
  token?: string,
  headers: Record<string, string> = {},
) => {
  const response = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
  const reply = (await response.json()) as Record<string, unknown>;
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(reply)}`);
  return reply;
};

/** A plain setup read, such as the guest's pending invitations. */
export const get = async (
  url: string,
  path: string,
  token: string,
  headers: Record<string, string> = {},
) => {
  const response = await fetch(`${url}${path}`, {
    headers: { authorization: `Bearer ${token}`, ...headers },
  });
  const reply: unknown = await response.json();
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(reply)}`);
  return reply;
};

export const fresh = () => randomBytes(4).toString('hex');

/** Steps 1 and 2 of adr-006 decision 23 at the given address, returning its sign-in token. */
export const signInAs = async (server: BoundServer, email: string) => {
  await post(server.url, '/auth/send-code', { email });
  return String((await post(server.url, '/auth/verify-code', { email, code: server.code })).token);
};

/** Steps 1 and 2 of adr-006 decision 23: a fresh test account, named by its role, returning its sign-in token. */
export const signInAccount = (server: BoundServer, role: string) =>
  signInAs(server, `${role}-${fresh()}@example.test`);

export const makeWorkspace = async (
  url: string,
  name: string,
  slugPrefix: string,
  signIn: string,
) =>
  WorkspaceId.make(
    String(
      (await post(url, '/api/workspaces', { name, slug: `${slugPrefix}-${fresh()}` }, signIn)).id,
    ),
  );

/** A square PNG of one colour. */
const pngOf = (side: number, color: readonly [red: number, green: number, blue: number]) => {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  // Eight bits a channel, in RGB.
  header.set([8, 2], 8);
  const row = Buffer.from([0, ...Array.from({ length: side }, () => color).flat()]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: side }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

/** Uploads a file as the web app does, with the other fields of its form, and returns what the server says of it. */
const upload = async (
  url: string,
  { name, type, bytes }: { readonly name: string; readonly type: string; readonly bytes: Buffer },
  fields: Readonly<Record<string, string>>,
  headers: Readonly<Record<string, string>>,
) => {
  const form = new FormData();
  for (const [field, value] of Object.entries(fields)) form.append(field, value);
  form.append('file', new Blob([new Uint8Array(bytes)], { type }), name);
  const uploaded = await fetch(`${url}/api/upload-file`, { method: 'POST', headers, body: form });
  const file = (await uploaded.json()) as Record<string, unknown>;
  if (!uploaded.ok) throw new Error(`upload: ${uploaded.status} ${JSON.stringify(file)}`);
  return file;
};

/**
 * Sends a message with files from the person in a conversation: a small image, one of so many pixels that the server keeps a
 * smaller copy of it, and a text. Returns their IDs in that order.
 */
export const sendFiles = async (
  url: string,
  { workspace, chat }: { readonly workspace: string; readonly chat: string },
  signIn: string,
) => {
  const headers = { authorization: `Bearer ${signIn}`, 'x-workspace-id': workspace };
  const ids: Array<string> = [];
  for (const file of [
    { name: 'small.png', type: 'image/png', bytes: pngOf(8, [72, 144, 216]) },
    { name: 'large.png', type: 'image/png', bytes: pngOf(2100, [240, 180, 60]) },
    { name: 'times.txt', type: 'text/plain', bytes: Buffer.from('one 12 s') },
  ])
    ids.push(String((await upload(url, file, { chat_session_id: chat }, headers)).id));
  await post(
    url,
    `/api/chat/sessions/${chat}/messages`,
    { content: 'A message with files', attachment_ids: ids },
    signIn,
    { 'x-workspace-id': workspace },
  );
  const [small = '', large = '', text = ''] = ids;
  return { small, large, text };
};

/** Gives a workspace a logo of one colour, uploaded as from the web app, and returns the address it is listed at. */
export const setLogo = async (
  url: string,
  workspace: string,
  color: readonly [red: number, green: number, blue: number],
  signIn: string,
) => {
  const authorization = `Bearer ${signIn}`;
  const logo = { name: 'logo.png', type: 'image/png', bytes: pngOf(8, color) };
  const file = await upload(url, logo, {}, { authorization });
  const updated = await fetch(`${url}/api/workspaces/${workspace}`, {
    method: 'PUT',
    headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify({ avatar_url: file.url }),
  });
  const saved = (await updated.json()) as Record<string, unknown>;
  if (!updated.ok) throw new Error(`logo: ${updated.status} ${JSON.stringify(saved)}`);
  return String(saved.avatar_url);
};

/** Step 4 of adr-006 decision 23, with any extra fields such as `workspace_id` or `scopes`. */
export const makeToken = async (url: string, name: string, body: object, signIn: string) =>
  String((await post(url, '/api/tokens', { name, ...body }, signIn)).token);
