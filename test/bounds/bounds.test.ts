/** @module-tag integration */
/** @module-tag smoke */
// Proves a server at each bound of the supported range starts and is healthy. Needs a container runtime;
// run with `just test-bounds`.

import { getContainerRuntimeClient } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import releases from '../../multica-releases.json' with { type: 'json' };
import { type BoundServer, startServer } from './server.ts';

const startTimeout = 300_000;

beforeAll(async () => {
  // Names the engine the run reached; adr-006 decision 25 leaves open whether this reply can prove it is Podman.
  const { containerRuntime } = (await getContainerRuntimeClient()).info;
  console.log(
    `engine: ${containerRuntime.operatingSystem}, ${containerRuntime.remoteSocketPath}, labels ${containerRuntime.labels.join(' ')}`,
  );
}, startTimeout);

describe.each([
  ['lower', releases.lower],
  ['upper', releases.upper],
])('the %s bound', (_bound, release) => {
  let server: BoundServer;

  beforeAll(async () => {
    server = await startServer(release);
    console.log(
      `${release.tag} (${release.sha}) ${server.digest}, published on ${server.hostIps.join(', ')}`,
    );
  }, startTimeout);

  afterAll(() => server?.stop(), startTimeout);

  it(`serves ${release.tag} healthy`, async () => {
    const response = await fetch(`${server.url}/healthz`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'ok' });
  });
});
