import { appendFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Where a request spends its time. */
export const PHASES = ['waiting', 'boot', 'execution', 'cleanup'] as const;
export type Phase = (typeof PHASES)[number];

/** The launcher in the justfile appends to the file this variable names, one mark per phase it enters. */
export const PHASE_FILE = 'ANDROID_PHASE_FILE';

export interface PhaseSpan {
  readonly phase: Phase;
  readonly startMs: number;
  readonly endMs: number;
  /** What the launcher said about the phase, such as who held the slots. */
  readonly detail?: string;
}

const MARK = /^(\d{16}) (\w+)(?: ([\w .,:-]{0,200}))?$/;

const isPhase = (value: string): value is Phase => PHASES.some((phase) => phase === value);

// A command inside a run appends to the run's file, so the run sees the phases of every command in it.
export function openPhases(requestId: string, first: Phase) {
  const inherited = process.env[PHASE_FILE];
  const file = inherited || join(tmpdir(), `selectrica-android-${requestId}.phases`);
  const startMs = Date.now();
  appendFileSync(file, `${startMs}000 ${first}\n`, { mode: 0o600 });
  return {
    file,
    enter(phase: Phase, detail = '') {
      appendFileSync(file, `${Date.now()}000 ${phase} ${detail}\n`);
    },
    /** The phases since this request opened the file, up to `endMs`. */
    read(endMs: number): PhaseSpan[] {
      const marks = readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line) => {
          const match = MARK.exec(line);
          if (!match || !isPhase(match[2])) return [];
          const at = Math.floor(Number(match[1]) / 1000);
          return at >= startMs ? [{ at, phase: match[2], detail: match[3] }] : [];
        });
      return marks.map(({ at, phase, detail }, index) => ({
        phase,
        startMs: at,
        endMs: Math.max(at, marks[index + 1]?.at ?? endMs),
        ...(detail ? { detail } : {}),
      }));
    },
    close() {
      if (!inherited) rmSync(file, { force: true });
    },
  };
}

export function phaseTotals(spans: readonly PhaseSpan[]): Record<Phase, number> {
  const totals = { waiting: 0, boot: 0, execution: 0, cleanup: 0 };
  for (const { phase, startMs, endMs } of spans) totals[phase] += endMs - startMs;
  return totals;
}
