import { spawn } from 'node:child_process';
import { Effect } from 'effect';

export interface Run {
  readonly exitCode: number;
  readonly stdout: string;
  readonly timedOut: boolean;
}

// Each command leads a fresh process group. Its shell can exit before the commands
// it launched, so signal the entire group. A setsid emulator has its own lifecycle.
function signalGroup(pid: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return false;
    console.error(error);
    return false;
  }
}

function stopGroup(pid: number) {
  return Effect.gen(function* () {
    if (!signalGroup(pid, 'SIGTERM')) return;
    for (let attempt = 0; attempt < 20; attempt++) {
      yield* Effect.sleep('100 millis');
      if (!signalGroup(pid, 0)) return;
    }
    signalGroup(pid, 'SIGKILL');
  });
}

/** How long a step may take: a fixed time, or until `deadline` ends. */
type Limit = { readonly timeoutMs: number } | { readonly deadline: Effect.Effect<void> };

/** Run one Android step. The exit code and partial output survive a deadline for the pass summary. */
export function runCommand(
  command: string,
  args: readonly string[],
  options: {
    env?: Record<string, string>;
    quiet?: boolean;
    cwd?: string;
    onOutput?: (chunk: string) => void;
  } & Limit,
): Effect.Effect<Run> {
  return Effect.suspend(() => {
    let stdout = '';
    const run = Effect.callback<Run>((resume) => {
      const failedToStart = (error: unknown) => {
        console.error(error);
        resume(Effect.succeed({ exitCode: 127, stdout, timedOut: false }));
      };
      try {
        const child = spawn(command, args, {
          cwd: options.cwd,
          detached: true,
          stdio: ['ignore', 'pipe', 'inherit'],
          env: { ...process.env, ...options.env },
        });
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => {
          stdout += chunk;
          options.onOutput?.(chunk);
          if (!options.quiet) process.stdout.write(chunk);
        });
        child.once('error', failedToStart);
        child.once('close', (code) => {
          resume(Effect.succeed({ exitCode: code ?? 128, stdout, timedOut: false }));
        });
        // Effect runs this finalizer on interruption, including a timeout.
        return Effect.gen(function* () {
          if (child.pid !== undefined) yield* stopGroup(child.pid);
          // A detached descendant may still hold a copy of the output pipe.
          child.stdout.destroy();
          child.unref();
        });
      } catch (error) {
        failedToStart(error);
      }
    });
    const deadline = 'deadline' in options ? options.deadline : Effect.sleep(options.timeoutMs);
    return Effect.raceFirst(
      run,
      Effect.map(deadline, (): Run => ({ exitCode: 124, stdout, timedOut: true })),
    );
  });
}
