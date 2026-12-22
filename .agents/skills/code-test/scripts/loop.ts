import { watchSources } from '@selectrica/android-runner/watch';

export { GATES } from '@selectrica/android-runner/watch';

let pending = false;

// True when a save arrived during the current pass: the pass should stop at its next step.
export function superseded(): boolean {
  return pending;
}

// Runs `pass`. With `once`, calls `done` with its exit code; otherwise runs it again after each save.
export function watchAndRun(
  pass: () => Promise<number>,
  once: boolean,
  done: (exitCode: number) => void,
): void {
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function run(): Promise<void> {
    // A save during a pass sets `pending`: the pass stops as superseded at its next step,
    // and the loop below starts one fresh pass rather than a second run in parallel.
    pending = true;
    if (running) return;
    running = true;
    let exitCode = 0;
    while (pending) {
      pending = false;
      exitCode = await pass();
    }
    running = false;
    done(exitCode);
  }

  function schedule(): void {
    clearTimeout(timer);
    timer = setTimeout(run, 250);
  }

  if (!once) watchSources(schedule);
  run();
}
