import type { AgentId } from '../../client/agents';
import type { KeptRun } from '../../services/autopilot-page';
import type { KeptTrigger } from '../../services/autopilot-triggers';
import type { KeptAutopilot } from '../../services/autopilots';
import { dayAndTime, dayAtTime } from '../when';
import { resetText } from './messages';
import type { RunItem } from './runs';
import { outcomeOfRun } from './runs';
import { type Schedule, scheduleOf } from './schedule';
import type { LastRun } from './standing';

// Every text of the page of one autopilot and of its runs, in one place so a later change can revise the wording at once.

const capital = (text: string) => text.slice(0, 1).toLocaleUpperCase() + text.slice(1);

export const runsTitle = 'Runs';
export const autopilotGoneText = 'This autopilot is no longer in the workspace.';
export const autopilotUnreadableText =
  'This autopilot could not be shown. It may have changed on the server.';
export const backToAutopilotsLabel = 'Back to autopilots';

/** Who runs an autopilot, as far as the phone can say. */
export type Runner = {
  /** Undefined when the phone has no name for them. */
  readonly name: string | undefined;
} & (
  | { readonly kind: 'agent'; readonly id: AgentId }
  | { readonly kind: 'squad'; readonly id: string }
  /** None, or of a kind this app does not know. */
  | { readonly kind: 'unknown' }
);

const runnerText = ({ kind, name }: Runner) => {
  if (name !== undefined) return name;
  if (kind === 'unknown') return 'whoever runs it';
  return kind === 'agent' ? 'its agent' : 'its squad';
};

// Schedules and triggers.

const schedulesOf = (triggers: ReadonlyArray<KeptTrigger>, now: number) =>
  triggers.flatMap((trigger) => {
    const schedule =
      trigger.on && trigger.kind === 'schedule' ? scheduleOf(trigger, now) : undefined;
    return schedule === undefined ? [] : [schedule];
  });

/** "Every day at 07:00. Set as 06:00, London time." */
const scheduleText = ({ words, setAs }: Schedule) =>
  setAs === undefined ? words : `${words}. ${setAsText(setAs)}.`;
export const setAsText = (time: string) => `Set as ${time}`;

/** A schedule after other words: "every day at 07:00", where a day's name keeps its capital. */
const inSentence = (words: string) =>
  /^(Every|Weekdays|Weekends|On)\b/.test(words)
    ? words.slice(0, 1).toLocaleLowerCase() + words.slice(1)
    : words;

/** What the schedule of an autopilot that is not active would be: "Its schedule: weekdays at 08:00". */
export const itsScheduleText = (triggers: ReadonlyArray<KeptTrigger>, now: number) => {
  const schedules = schedulesOf(triggers, now);
  const [first] = schedules;
  if (first === undefined) return undefined;
  return schedules.length === 1
    ? `Its schedule: ${inSentence(first.words)}`
    : `It has ${schedules.length} schedules`;
};

const startText = (
  autopilot: KeptAutopilot,
  triggers: ReadonlyArray<KeptTrigger> | undefined,
  now: number,
) => {
  const on = triggers?.filter((trigger) => trigger.on).map(({ kind }) => kind);
  const kinds = on ?? autopilot.triggers;
  if (kinds.includes('schedule')) {
    const [first, ...others] = schedulesOf(triggers ?? [], now);
    if (first === undefined) return 'On a schedule';
    return others.length === 0 ? first.words : `On ${others.length + 1} schedules`;
  }
  if (kinds.includes('webhook')) return 'When its webhook is called';
  if (kinds.includes('api')) return 'When the API is called';
  return 'When someone starts it';
};

/** The whole autopilot in one sentence: "Every day at 07:00, makes an issue for Builder." */
export const summaryText = (
  autopilot: KeptAutopilot,
  triggers: ReadonlyArray<KeptTrigger> | undefined,
  runner: Runner,
  now: number,
) => {
  const who = runnerText(runner);
  const does =
    autopilot.mode === 'create_issue'
      ? `makes an issue for ${who}`
      : autopilot.mode === 'run_only'
        ? `starts ${who} without an issue`
        : `starts ${who}`;
  return `${startText(autopilot, triggers, now)}, ${does}.`;
};

const dayTimeText = (at: number, now: number) => {
  const { day, time } = dayAndTime(at, now);
  return `${day}, ${time}`;
};

const triggerKind = new Map([
  ['schedule', 'Schedule'],
  ['webhook', 'Webhook'],
  ['api', 'API'],
]);

export const triggersText = {
  title: (count?: number) => (count === undefined ? 'Triggers' : `Triggers · ${count}`),
  none: 'It has none. Someone starts it in the browser.',
  loading: 'Loading its triggers…',
  notLoaded: 'Triggers did not load',
  /** They come with the prompt, whose failure is told above them. */
  withPrompt: 'They did not load, as the prompt did not.',
  notOnPhone: 'Not saved on this phone. They show here when you are back online.',
  notYet: 'Not loaded yet. They load once you are signed in.',
  asSaved: (at: number, now: number) => `As saved ${dayAtTime(at, now)}.`,
} as const;

/** What the page says over triggers it could not bring up to date. */
export const olderTriggersText = (loadedAt: number, now: number) => ({
  ...triggersText,
  notOnPhone: triggersText.asSaved(loadedAt, now),
  notYet: triggersText.asSaved(loadedAt, now),
});

/** One trigger: its kind and whether it is on, then what is known of when it starts the autopilot. */
export const triggerText = (trigger: KeptTrigger, now: number) => {
  const { kind, on, lastFiredAt } = trigger;
  const label = `${triggerKind.get(kind) ?? 'Another kind'} · ${on ? 'on' : 'off'}`;
  if (kind === 'schedule') {
    const schedule = scheduleOf(trigger, now);
    return { label, value: schedule === undefined ? 'No schedule given' : scheduleText(schedule) };
  }
  if (kind === 'webhook')
    return {
      label,
      value:
        lastFiredAt === undefined
          ? 'Has not been called yet'
          : `Last called ${dayTimeText(lastFiredAt, now)}`,
    };
  if (kind === 'api') return { label, value: 'Started through the API' };
  return { label, value: 'A trigger this app does not know' };
};

// The answer panel.

export const answerLabel = {
  state: 'State',
  last: 'Last run',
  current: 'This run',
  next: 'Next run',
} as const;

/** Why it does not run, and what would change that. The server never starts it again by itself. */
export const stateText = (
  autopilot: KeptAutopilot,
  runner: Runner,
  project: string | undefined,
): { readonly title: string; readonly body: string } => {
  const { stopReason } = autopilot;
  const who = capital(runnerText(runner));
  if (stopReason === undefined)
    return autopilot.status === 'paused'
      ? { title: 'Paused', body: 'It runs again once someone resumes it in the browser.' }
      : {
          title: 'State not known',
          body: 'It is in a state this version of the app does not know.',
        };
  const title = 'Stopped by the server';
  switch (stopReason) {
    case 'agent_runtime_required':
      return {
        title,
        body:
          runner.kind === 'squad'
            ? `The agent that leads ${runnerText(runner)} has no runtime to run on. Once it has one, someone can resume this in the browser.`
            : `${who} has no runtime to run on. Once it has one, someone can resume this in the browser.`,
      };
    case 'project_archived':
      return {
        title,
        body: `Its project${project === undefined ? '' : `, ${project},`} is archived. It starts again from the browser, with another project.`,
      };
    case 'member_removed':
      return {
        title,
        body: 'The member who made it was removed. Someone else can resume it in the browser.',
      };
    default:
      return { title, body: 'This version of the app does not know why.' };
  }
};

/**
 * Why a run failed or was skipped, in the app's words, for each reason of the server's that tells a person something
 * (upstream `server/internal/dispatch/reason.go`, read at v0.17.0, `1d0a818`). `internal_error` is not among them: the
 * server gives it to anything it did not expect, so its own words say more.
 */
const reasons: ReadonlyMap<string, (whose: string) => string> = new Map<
  string,
  (whose: string) => string
>([
  ['runtime_offline', (whose) => `${whose} runtime was offline`],
  ['runtime_unusable', (whose) => `${whose} tool could not be started on its computer`],
  ['runtime_access_denied', (whose) => `${whose} owner may not use its runtime`],
  ['runtime_profile_missing', (whose) => `${whose} tool is missing a profile on its computer`],
  ['agent_runtime_required', () => 'its agent had no runtime'],
  ['target_unavailable', () => 'who runs it was archived or removed'],
  ['invocation_not_allowed', () => 'whoever started it may not use its agent'],
  ['attribution_blocked', () => 'no member could answer for it'],
  ['already_active', () => 'an earlier run already covers it'],
  ['project_access_blocked', () => 'who runs it may not see its project'],
  ['quota_exceeded', () => 'the workspace’s run allowance was used up'],
]);

/** The reason of a run, undefined when the server gave none. */
const reasonText = ({ code, said }: KeptRun, whose: string) => {
  const own = reasons.get(code ?? '')?.(whose);
  if (own !== undefined) return { own };
  return said === undefined ? undefined : { said: `The server says: ${said}` };
};

/** The reason as a sentence of the panel, which names the agent: "Builder’s runtime was offline, so nothing ran." */
export const reasonSentence = (run: KeptRun, runner: Runner) => {
  const whose =
    runner.kind === 'agent' && runner.name !== undefined ? `${runner.name}’s` : 'the agent’s';
  const reason = reasonText(run, whose);
  if (reason === undefined) return 'The server gave no reason.';
  if (reason.said !== undefined) return reason.said;
  const skipped = outcomeOfRun(run) === 'skipped';
  return `${capital(reason.own)}${skipped ? ', so nothing ran' : ''}.`;
};

/** Why the reason is missing, while the runs that hold it are not there. */
export const reasonMissing = {
  failed: 'Why is with its runs, which did not load.',
  loading: 'Loading why…',
  notOnPhone: 'Why is with its runs, which are not saved on this phone.',
} as const;

const sources: ReadonlyMap<string | undefined, readonly [sentence: string, short: string]> =
  new Map([
    ['schedule', ['Started by its schedule', 'schedule']],
    ['manual', ['Started by hand', 'started by hand']],
    ['webhook', ['Started by its webhook', 'webhook']],
    ['api', ['Started through the API', 'API']],
  ]);
const sourceOf = (source: string | undefined) =>
  sources.get(source) ?? (['Started another way', 'started another way'] as const);

export const startedText = ({ source }: KeptRun) => sourceOf(source)[0];

/** How the last run went and when: "Failed today at 07:00". */
export const lastTitle = (outcome: LastRun, at: number | undefined, now: number) => {
  const when = at === undefined ? '' : ` ${dayAtTime(at, now)}`;
  switch (outcome) {
    case 'failed':
      return `Failed${when}`;
    case 'running': {
      if (at === undefined) return 'Running';
      const { day, time } = dayAndTime(at, now);
      return `Running since ${day === 'today' ? time : dayAtTime(at, now)}`;
    }
    case 'made-issue':
      return `Made an issue${when}`;
    case 'finished':
      return `Finished${when}`;
    case 'skipped':
      return `Skipped${when}`;
    case 'never':
      return 'Has not run yet';
    case 'untold':
      return `Last ran${when}`;
    case 'unknown':
      return `Last run${when}`;
  }
};
export const unknownRunText = 'It ended in a state this version of the app does not know.';

export const wayText = {
  agent: ({ name }: Runner) => `Open ${name ?? 'its agent'}`,
  work: ({ name }: Runner) => `Open what ${name ?? 'its agent'} did`,
  runtimes: 'Open Runtimes',
  issue: (key: string) => `Open ${key}`,
} as const;

export const nextText = {
  at: (at: number, now: number) => capital(dayAtTime(at, now)),
  stopped: 'Not while it is stopped',
  paused: 'Not while it is paused',
  late: (at: number, now: number) => `Late: was due ${dayAtTime(at, now)}`,
  lateBody: (checked: number, now: number) => {
    const { day, time } = dayAndTime(checked, now);
    return `It is active and has not started. Checked ${day === 'today' ? time : dayAtTime(checked, now)}.`;
  },
  passed: (at: number, now: number) => `Was ${dayAtTime(at, now)}`,
  passedSaved: 'What happened since is not on this phone.',
  passedLoading: 'Checking what came of it…',
  held: (until: number, now: number) => `Not before ${resetText(until, now)}`,
  heldBody: 'The workspace’s run allowance is used up until then.',
  webhook: 'When its webhook is called',
  lastCalled: (at: number, now: number) => `Last called ${dayTimeText(at, now)}`,
  api: 'When the API is called',
  nothing: 'Only when someone starts it',
  unknown: 'Not known to this app',
} as const;

// The prompt.

export const promptText = {
  title: 'Prompt',
  none: 'It has no prompt.',
  showAll: 'Show all of it',
  loading: 'Loading the prompt…',
  notLoaded: 'Prompt did not load',
  notOnPhone: 'Not saved on this phone. It shows here when you are back online.',
  notYet: 'Not loaded yet. It loads once you are signed in.',
} as const;

// The runs.

export const runsText = {
  recent: (total?: number) =>
    total === undefined || total === 0 ? 'Recent runs' : `Recent runs · ${total}`,
  none: 'It has not run yet.',
  all: (total: number | undefined) =>
    total === undefined || total < 2 ? 'All runs' : `All ${total} runs`,
  newestFirst: (total: number) => `${total} ${total === 1 ? 'run' : 'runs'}, newest first`,
  loadMore: (count: number) => `Load ${count} more`,
  loadingMore: 'Loading more…',
  end: (total: number) => `That is all ${total}.`,
  loading: 'Loading its runs…',
  notLoaded: 'Runs did not load',
  notOnPhone: 'Not saved on this phone. They show here when you are back online.',
  notYet: 'Not loaded yet. They load once you are signed in.',
} as const;

/** The same under runs that were loaded before, which stay on screen. */
export const olderRunsText = {
  ...runsText,
  notOnPhone: 'Runs are not saved on this phone. They update when you are back online.',
  notYet: 'Runs are not saved on this phone. They update once you are signed in.',
} as const;

/** What names the issue of a run: its key and title, that it still loads, or why neither is known. */
export type IssueName = { readonly key: string; readonly title: string } | 'not-known' | 'refused';

export const issueText = (issue: IssueName) => {
  if (issue === 'refused') return 'An issue this account cannot read';
  return issue === 'not-known' ? 'Made an issue' : `${issue.key} ${issue.title}`;
};

/** A run as its row says it: when and how it began, then what came of it. */
export const runText = (run: KeptRun, issue: IssueName, now: number) => {
  const when = [
    ...(run.at === undefined ? [] : [capital(dayTimeText(run.at, now))]),
    sourceOf(run.source)[1],
  ].join(' · ');
  const reason = reasonText(run, 'the agent’s');
  const because = reason === undefined ? '' : `: ${reason.own ?? reason.said}`;
  const words = {
    failed: `Failed${because}`,
    skipped: `Skipped${because}`,
    running: 'Running',
    'made-issue': issueText(issue),
    finished: 'Finished without an issue',
    unknown: 'Ended in a state this app does not know',
  }[outcomeOfRun(run)];
  return { when, words };
};

/** Several runs skipped one after another: "21 Dec to 24 Dec" and "4 skipped". */
export const skippedText = (
  { runs, mayGoOn }: Extract<RunItem, { kind: 'skipped' }>,
  now: number,
) => {
  const days = [runs.at(-1)?.at, runs[0]?.at]
    .filter((at) => at !== undefined)
    .map((at) => dayAndTime(at, now).day);
  const when = capital([...new Set(days)].join(' to '));
  return { when, words: `${runs.length}${mayGoOn ? ' or more' : ''} skipped` };
};

// The properties.

export const propertyText = {
  title: 'Properties',
  runsAs: 'Runs as',
  eachRun: 'Each run',
  project: 'Project',
  createdBy: 'Created by',
  noProject: 'No project',
  notNamed: 'Name not known',
} as const;

export const modeText = (mode: string | undefined) => {
  if (mode === 'create_issue') return 'Makes an issue';
  return mode === 'run_only'
    ? 'Works without an issue'
    : 'Works in a way this version of the app does not know';
};

/** Who made it and when: "Ada Moreno, 3 Nov 2026". */
export const createdText = (name: string | undefined, at: number | undefined) =>
  [
    name ?? propertyText.notNamed,
    ...(at === undefined
      ? []
      : [
          new Date(at).toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          }),
        ]),
  ].join(', ');
