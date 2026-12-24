import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { get } from 'node:http';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

// A stale socket can remain after a daemon has stopped. Require a live API before using it.
function responds(socketPath: string) {
  return new Promise<boolean>((resolve) => {
    const request = get(
      { socketPath, path: '/_ping', signal: AbortSignal.timeout(1500) },
      (response) => {
        response.resume();
        resolve(response.statusCode === 200);
      },
    );
    request.on('error', () => resolve(false));
  });
}

/** Respect an explicit endpoint. Locally, reuse a running container runtime before starting rootless Podman. */
export async function prepareContainerRuntime() {
  if (process.env.DOCKER_HOST) return;
  if (!process.env.CI && (await responds('/var/run/docker.sock'))) return;
  const directory = mkdtempSync('/tmp/selectrica-podman-');
  const socket = join(directory, 'podman.sock');
  const host = `unix://${socket}`;
  const service = spawn('podman', ['system', 'service', '--time=0', host], {
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const stop = () => {
    delete process.env.DOCKER_HOST;
    // Rootless Podman forks into another session. Match only this run's private socket.
    const result = spawnSync('pkill', ['-KILL', '-f', ` ${host.replace('.', '\\.')}$`]);
    rmSync(directory, { recursive: true, force: true });
    if (result.error) throw result.error;
    if (result.status !== 0 && result.status !== 1) throw new Error('Could not stop Podman');
  };
  try {
    await once(service, 'spawn');
    const deadline = Date.now() + 10_000;
    while (!existsSync(socket) || !(await responds(socket))) {
      if (Date.now() >= deadline || service.exitCode)
        throw new Error('Podman did not open its socket');
      await sleep(100);
    }
    process.env.DOCKER_HOST = host;
    return stop;
  } catch (error) {
    stop();
    throw error;
  }
}
