import type { AgentId } from '../../client/agents';
import type { Answer } from '../../design/answer-panel';
import type { KeptTrigger } from '../../services/autopilot-triggers';
import type { KeptAutopilot } from '../../services/autopilots';
import {
  answerLabel,
  type IssueName,
  issueText,
  itsScheduleText,
  lastTitle,
  nextText,
  type Runner,
  reasonMissing,
  reasonSentence,
  setAsText,
  startedText,
  stateText,
  unknownRunText,
  wayText,
} from './page-messages';
import { type Last, markOfRun } from './runs';
import { setTime } from './schedule';
import { isActive, isPaused, isStopped, nextOf, type Reading } from './standing';

// The answers at the top of an autopilot's page: its state when it does not run, its last run and its next one.

/** Where the one way on of the panel leads. */
export type Way =
  | { readonly to: 'agent'; readonly id: AgentId }
  | { readonly to: 'runtimes' }
  | { readonly to: 'issue'; readonly address: string };

type Told = Omit<Answer, 'way' | 'all'> & {
  readonly way?: { readonly label: string } & Way;
  /** Set on the answer that tells of the last run. */
  readonly isLastRun?: true;
};

export interface Page {
  readonly autopilot: KeptAutopilot;
  readonly reading: Reading;
  /** Whether a new list is on its way. */
  readonly checking: boolean;
  /** Undefined until they are known. */
  readonly triggers: ReadonlyArray<KeptTrigger> | undefined;
  readonly last: Last;
  /** Why the runs are missing, when they are. */
  readonly missing: keyof typeof reasonMissing;
  readonly issue: IssueName;
  /** The web page of the last run's issue, when it has one to open. */
  readonly address: string | undefined;
  readonly runner: Runner;
  /** The title of its project. */
  readonly project: string | undefined;
}

const toAgent = (runner: Runner, label: string) =>
  runner.kind === 'agent' ? { way: { label, to: 'agent' as const, id: runner.id } } : {};

const stateAnswer = ({ autopilot, runner, project }: Page): Told => ({
  label: answerLabel.state,
  mark: isStopped(autopilot) ? 'stopped' : isPaused(autopilot) ? 'paused' : 'unknown',
  ...stateText(autopilot, runner, project),
  ...(autopilot.stopReason === 'agent_runtime_required'
    ? toAgent(runner, wayText.agent(runner))
    : {}),
});

const lastAnswer = ({ last, missing, issue, address, runner, reading }: Page): Told => {
  const { outcome, at, run } = last;
  const answer = {
    isLastRun: true as const,
    label: outcome === 'running' ? answerLabel.current : answerLabel.last,
    mark: markOfRun(outcome),
    title: lastTitle(outcome, at, reading.now),
    note: run === undefined ? undefined : startedText(run),
  };
  switch (outcome) {
    case 'failed':
    case 'skipped': {
      const why =
        run === undefined
          ? { note: reasonMissing[missing] }
          : { body: reasonSentence(run, runner) };
      const way =
        outcome === 'failed'
          ? toAgent(runner, wayText.agent(runner))
          : { way: { label: wayText.runtimes, to: 'runtimes' as const } };
      return { ...answer, ...why, ...way };
    }
    case 'made-issue': {
      if (run?.issue === undefined) return answer;
      const told = { ...answer, body: issueText(issue) };
      return typeof issue === 'string' || address === undefined
        ? told
        : { ...told, way: { label: wayText.issue(issue.key), to: 'issue', address } };
    }
    case 'finished':
      return { ...answer, ...(run === undefined ? {} : toAgent(runner, wayText.work(runner))) };
    case 'unknown':
      return { ...answer, body: unknownRunText };
    default:
      return answer;
  }
};

const nextAnswer = ({ autopilot, reading, checking, triggers = [] }: Page): Told => {
  const { now, stale, loadedAt } = reading;
  const label = answerLabel.next;
  if (!isActive(autopilot)) {
    const title = isStopped(autopilot)
      ? nextText.stopped
      : isPaused(autopilot)
        ? nextText.paused
        : nextText.unknown;
    return { label, mark: 'next', title, note: itsScheduleText(triggers, now) };
  }
  const next = nextOf(autopilot, reading);
  const schedules = triggers.filter(({ kind, on }) => on && kind === 'schedule');
  const due =
    schedules.find(({ nextRunAt }) => nextRunAt === autopilot.nextRunAt) ??
    (schedules.length === 1 ? schedules[0] : undefined);
  const setAs = (at: number) => {
    const time = due === undefined ? undefined : setTime(at, due.zone);
    return time === undefined ? undefined : setAsText(time);
  };
  switch (next?.kind) {
    case 'due':
      return { label, mark: 'next', title: nextText.at(next.at, now), note: setAs(next.at) };
    case 'held':
      return { label, mark: 'held', title: nextText.held(next.at, now), body: nextText.heldBody };
    case 'late':
      return {
        label,
        mark: 'late',
        title: nextText.late(next.at, now),
        body: nextText.lateBody(loadedAt, now),
      };
    case 'passed':
      return {
        label,
        mark: 'next',
        title: nextText.passed(next.at, now),
        note: stale && !checking ? nextText.passedSaved : nextText.passedLoading,
      };
    case 'webhook': {
      const called = triggers
        .filter(({ kind }) => kind === 'webhook')
        .flatMap(({ lastFiredAt }) => (lastFiredAt === undefined ? [] : [lastFiredAt]));
      return {
        label,
        mark: 'next',
        title: nextText.webhook,
        note: called.length === 0 ? undefined : nextText.lastCalled(Math.max(...called), now),
      };
    }
    case 'api':
      return { label, mark: 'next', title: nextText.api };
    case 'nothing':
      return { label, mark: 'next', title: nextText.nothing };
    case undefined:
      return { label, mark: 'next', title: nextText.unknown };
  }
};

/** The answers of the page, of which only the first that has one keeps its way on. */
export const answersOf = (page: Page): ReadonlyArray<Told> => {
  const answers = [
    ...(isActive(page.autopilot) ? [] : [stateAnswer(page)]),
    lastAnswer(page),
    nextAnswer(page),
  ];
  const leading = answers.findIndex(({ way }) => way !== undefined);
  return answers.map(({ way, ...answer }, index) =>
    way !== undefined && index === leading ? { ...answer, way } : answer,
  );
};
