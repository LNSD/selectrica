import type { EndedState } from '../../client/tasks';
import type { HistoryEntry, HistoryKind } from '../../design/history';
import type { EndedRun } from '../../services/runs';
import type { KeptTask } from '../../services/tasks';
import type { Week } from '../../services/week';
import { agoText, kindText, otherWorkText, privateWorkText } from './work-messages';

// Every text about how an agent has been doing: its week and the runs that ended.

/** How long something took: "45 s", "6 min" or "1 h 12 min". */
export const tookText = (milliseconds: number) => {
  const seconds = Math.max(1, Math.round(milliseconds / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest === 0 ? '' : ` ${rest} min`}`;
};

export const weekText = {
  /** The reply held a day the app could not read, which may be this agent's. */
  unreadable: 'The runs in the last 7 days could not be shown. Some of them could not be read.',
  loading: 'Loading the runs in the last 7 days…',
  notLoaded: 'Couldn’t load the runs in the last 7 days.',
  notOnPhone:
    'The runs in the last 7 days are not saved on this phone. They show here when you are back online.',
  notYet: 'The runs in the last 7 days are not loaded yet. They load once you are signed in.',
} as const;

/** How many runs the week had: "42 runs in the last 7 days". */
export const runsText = (total: number) =>
  `${total === 0 ? 'No' : total} ${total === 1 ? 'run' : 'runs'} in the last 7 days`;

/**
 * The share that succeeded and the mean time, each only when known: "95% succeeded · 8 min on average". The server gives
 * the total of the times alone, so no usual time can be told (adr-004 decision 34).
 */
export const weekLine = ({ succeeded, average }: Week) =>
  [
    ...(succeeded === undefined ? [] : [`${succeeded}% succeeded`]),
    ...(average === undefined ? [] : [`${tookText(average)} on average`]),
  ].join(' · ');

/** The bars in one sentence, oldest day first: "Runs on each of the last 7 days: 3, 0, 5 with 1 failed". */
export const barsSpoken = (days: Week['days']) =>
  `Runs on each of the last 7 days: ${days
    .map(({ total, failed }) => (failed === 0 ? `${total}` : `${total} with ${failed} failed`))
    .join(', ')}`;

export const recentText = {
  title: 'Recent work',
  none: 'No finished work yet.',
  loading: 'Loading recent work…',
  showMore: 'Show more',
  loadingMore: 'Loading more…',
  notLoaded: 'Couldn’t load recent work.',
  notOnPhone: 'Not saved on this phone. Recent work loads when you are back online.',
  notYet: 'Not loaded yet. It loads once you are signed in.',
} as const;

/** The same under runs that were loaded before, which stay on screen. */
export const olderRecentText = {
  ...recentText,
  notOnPhone: 'Recent work is not saved on this phone. It updates when you are back online.',
  notYet: 'Recent work is not saved on this phone. It updates once you are signed in.',
} as const;

const outcome: {
  readonly [S in EndedState]: { readonly kind: HistoryKind; readonly word: string };
} = {
  completed: { kind: 'done', word: 'Completed' },
  failed: { kind: 'error', word: 'Failed' },
  cancelled: { kind: 'neutral', word: 'Cancelled' },
};

/**
 * Why a run failed, in the app's words, for each reason of the server's that tells a person something. Any other, such
 * as `agent_error.unknown`, says no more than the outcome (adr-004 decision 35; upstream
 * `server/pkg/taskfailure/failure.go`, read at `1d0a818`).
 */
const reasonText: { readonly [reason: string]: string } = {
  queued_expired: 'It waited too long to start',
  runtime_offline: 'The runtime went offline',
  runtime_reconnect_timeout: 'The runtime did not come back in time',
  runtime_recovery: 'The runtime restarted during the run',
  runtime_access_revoked: 'The agent may no longer use its runtime',
  runtime_access_denied: 'The agent may not use its runtime',
  runtime_cli_timeout: 'The agent’s tool did not answer in time',
  timeout: 'It took longer than a run may take',
  idle_watchdog: 'It stopped making progress',
  codex_semantic_inactivity: 'It stopped making progress',
  iteration_limit: 'It reached its limit of steps',
  agent_blocked: 'The agent could not go on by itself',
  api_invalid_request: 'The AI provider did not accept the request',
  skill_bundle_unavailable: 'Its skills could not be loaded',
  environment_prepare_failed: 'Its workspace on the computer could not be set up',
  local_directory_missing: 'Its folder is missing on the computer',
  local_directory_error: 'Its folder on the computer could not be used',
  cleanup_unconfirmed: 'An earlier run may not have stopped',
  cleanup_blocked: 'An earlier run could not be cleaned up',
  codex_resume_oversized: 'The conversation grew too long to go on with',
  'agent_error.provider_auth_or_access': 'The AI provider refused the sign-in',
  'agent_error.provider_quota_limit': 'The AI provider’s usage limit was reached',
  'agent_error.provider_capacity_or_rate_limit': 'The AI provider was too busy',
  'agent_error.provider_server_error': 'The AI provider had a problem',
  'agent_error.provider_network': 'The AI provider could not be reached',
  'agent_error.provider_content_filter': 'The AI provider blocked the content',
  'agent_error.process_failure': 'The agent’s tool stopped unexpectedly',
  'agent_error.empty_or_unparseable_output': 'The agent gave no answer that could be read',
  'agent_error.agent_timeout': 'The agent took too long',
  'agent_error.context_overflow': 'The conversation grew too long for the model',
  'agent_error.missing_config': 'The agent’s setup is incomplete',
  'agent_error.model_not_found_or_unavailable': 'The model is not available',
  'agent_error.runtime_version_unsupported': 'The agent’s tool is too old',
  'agent_error.runtime_missing_executable': 'The agent’s tool is not installed on the computer',
};

/** Words for the kinds that Now names by their issue, for a run whose issue the phone does not hold. */
const runKindText: { readonly [kind: string]: string } = {
  ...kindText,
  comment: 'Reply to a comment',
};

const own = (words: { readonly [key: string]: string }, key: string | undefined) =>
  key !== undefined && Object.hasOwn(words, key) ? words[key] : undefined;

/** Why a run failed, undefined for a reason that tells a person nothing. */
export const whyFailed = (reason: string | undefined) => own(reasonText, reason);

const kindTitle = (kind: string | undefined) =>
  kind === 'direct' ? undefined : (own(runKindText, kind) ?? otherWorkText);

/**
 * The text that asked for a run, fit for one title: the words of its links and never their targets, which can hold an ID,
 * also of a link that the server cut short.
 */
export const plainText = (markdown: string) =>
  markdown
    .replace(/!?\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g, '$1')
    .replace(/!?\[((?:\\.|[^\]\\])*)\]\([^)]*$/, '$1…')
    .replace(/\\([[\]()])/g, '$1')
    .replace(/[*`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * What a run was about: its issue when the phone holds it, else the text that asked for it, else its kind. Nothing for
 * work on an issue the phone does not hold, which would read the same on every row.
 */
const titleOf = (run: EndedRun, issue: KeptTask['issue']) =>
  issue?.title ??
  (plainText(run.asked ?? '') ||
    (run.restricted ? (own(kindText, run.kind) ?? privateWorkText) : kindTitle(run.kind)));

/** A run as Recent work shows it. `issue` is the run's own, when the phone holds it. */
export const runEntry = (run: EndedRun, issue: KeptTask['issue'], now: number): HistoryEntry => {
  const { kind, word } = outcome[run.outcome];
  const aside = [
    ...(run.ended === undefined ? [] : [agoText(run.ended, now)]),
    ...(run.took === undefined ? [] : [tookText(run.took)]),
  ].join(' · ');
  const title = titleOf(run, issue);
  const why = run.outcome === 'failed' ? whyFailed(run.reason) : undefined;
  return {
    id: run.id,
    kind,
    short: issue === undefined ? word : `${issue.identifier} · ${word}`,
    ...(title === undefined ? {} : { title }),
    ...(aside === '' ? {} : { aside }),
    ...(why === undefined ? {} : { detail: why }),
  };
};
