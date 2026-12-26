import { DateTime, Option, Result } from 'effect';
import { parseUrl, rootText } from '../../client/api-root';
import { type Capability, capabilityNames, type Support } from '../../client/capabilities';
import { connectionTitle, stepWord } from '../../design/state-words';
import type { Status } from '../../services/connection-status';
import { notReachedText } from '../connection/messages';
import { type SignInState, serverStepsOf } from '../connection/shown';
import { capabilityLabels } from '../request-state/messages';
import { writtenDay, writtenTime, writtenZone } from '../when';
import {
  appPlace,
  appTitle,
  countText,
  featuresText,
  noAnswerText,
  requestIdLabel,
  statusText,
  tookText,
  tryName,
} from './messages';
import { countOf, networkThen, type ShownEntry, shownEntries, tryOf } from './shown';
import type { ActivityRecord } from './view';

/**
 * All the copied text is made from. It has no field for an account, a sign-in's secret or a workspace, so none can reach
 * the text: keep it so.
 */
export interface Copied {
  readonly at: number;
  readonly url: string;
  readonly signIn: SignInState;
  readonly status: Pick<
    Status,
    'verdict' | 'state' | 'checking' | 'lastCheck' | 'lastReached' | 'reported'
  >;
  /** The installed release and the phone's system. */
  readonly installed: string;
  readonly record: ActivityRecord;
}

const dayAndMinute = (at: DateTime.Utc) => {
  const then = DateTime.toEpochMillis(at);
  return `${writtenDay(then)}, ${writtenTime(then, { seconds: false })}`;
};

/** The server's scheme, host and port. A path after them could name something private, so it is left out. */
const addressText = (url: string) =>
  Result.match(parseUrl(url), {
    onFailure: () => 'Not readable',
    onSuccess: ({ root }) => rootText(root),
  });

const versionText = (reported: Status['reported']) =>
  Option.match(reported, {
    onNone: () => 'Not known yet',
    onSome: ({ at, version }) =>
      `${Option.getOrElse(version, () => 'Not reported')}, ${Option.isSome(version) ? 'reported' : 'checked'} ${dayAndMinute(at)}`,
  });

/** The server's steps of the check, each with how it ended. The sign-in's step is left out: it names the account. */
const checkLines = (status: Copied['status']) =>
  serverStepsOf(status).map(
    ({ name, state, fact }, index) =>
      `${index + 1}. ${name}: ${stepWord[state]}${fact === undefined ? '' : `. ${fact}`}`,
  );

const signInText = (signIn: SignInState) => {
  if (signIn.status === 'signed-out') return 'Ended';
  return signIn.unreadable ? 'Signed in, but the phone could not read it' : 'Signed in';
};

const ended = (sentences: ReadonlyArray<string>) =>
  sentences.map((sentence) => `${sentence}.`).join(' ');

const indent = ' '.repeat(10);

/** The lines of one entry: itself, then each try of a request that failed. */
const entryLines = (shown: ShownEntry): ReadonlyArray<string> => {
  const { entry, at, title, sentences, run } = shown;
  const time = writtenTime(at, { seconds: true });
  if (run === undefined) return [[time, title, ...sentences].join('  ')];
  const told = ended([
    ...sentences,
    ...(run.tries === undefined ? [] : [run.tries]),
    `Took ${tookText(run.duration)}`,
  ]);
  const line = `${time}  ${title}  ${told}`;
  if (entry._tag !== 'Request' || run.outcome !== 'failed') return [line];
  const network = Option.map(networkThen(entry.phone), (words) => `Phone network: ${words}`);
  return [
    `${line} ${ended([...Option.toArray(network), `${appTitle} in the ${appPlace[entry.phone.app].value.toLowerCase()}`])}`,
    ...entry.tries
      .map(tryOf)
      .map(
        (one, index) =>
          indent +
          [
            tryName(index + 1),
            writtenTime(one.at, { seconds: true }),
            Option.match(one.status, { onNone: () => noAnswerText, onSome: statusText }),
            tookText(one.duration),
            `${requestIdLabel} ${one.id}`,
          ].join('  '),
      ),
  ];
};

/** The activity, with the day over the entries of each day other than the one it was copied on. */
const activityLines = (shown: ReadonlyArray<ShownEntry>, copiedAt: number) => {
  let day = writtenDay(copiedAt);
  return shown.flatMap((entry) => {
    const started = writtenDay(entry.at);
    if (started === day) return entryLines(entry);
    day = started;
    return [`${started}:`, ...entryLines(entry)];
  });
};

const featureLines = (supports: Option.Option<Support>) => {
  if (Option.isNone(supports)) return ['Features: Not known yet'];
  const tooOld = capabilityNames.filter((name: Capability) => !supports.value[name]);
  return [
    `Features: ${featuresText(capabilityNames.length - tooOld.length, capabilityNames.length)}`,
    ...(tooOld.length === 0
      ? []
      : [`Too old for: ${tooOld.map((name) => capabilityLabels[name]).join('; ')}`]),
  ];
};

/**
 * The diagnostics as plain text for whoever runs the server: the connection, the checks, the activity and the features.
 * It is written the same whatever the phone's locale.
 */
export const diagnosticsText = ({ at, url, signIn, status, installed, record }: Copied) => {
  const shown = shownEntries(record.entries);
  return [
    'Mobile app diagnostics',
    `Copied: ${writtenDay(at)}, ${writtenTime(at, { seconds: true })} (${writtenZone(at)})`,
    '',
    `Server: ${addressText(url)}`,
    `Status: ${connectionTitle[status.state]}`,
    `Last reached: ${Option.match(status.lastReached, { onNone: () => notReachedText, onSome: dayAndMinute })}`,
    `Server version: ${versionText(status.reported)}`,
    `Sign-in: ${signInText(signIn)}`,
    `App: ${installed}`,
    '',
    'Checks',
    ...checkLines(status),
    '',
    `Activity since ${dayAndMinute(record.since)} (${countText(countOf(shown))})`,
    ...activityLines(shown, at),
    '',
    ...featureLines(Option.map(status.reported, ({ supports }) => supports)),
    '',
  ].join('\n');
};
