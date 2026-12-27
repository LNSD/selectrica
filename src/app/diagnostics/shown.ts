import { DateTime, Duration, Option, Record } from 'effect';
import type { Entry, PhoneState, RequestEntry, Try } from '../../client/activity';
import { parameters } from '../../client/parameters';
import { setupLimit, stepIds } from '../../client/server-check';
import type { NetworkState } from '../../client/signals';
import type { Outcome } from '../../design/outcome';
import { endText } from '../connection/messages';
import { failedFact, problemTitles, stepNames } from '../setup/messages';
import {
  answeredText,
  appLeftTitle,
  appReturnedTitle,
  awayText,
  checkEndText,
  failedText,
  imageFailureText,
  liveClosedTitle,
  liveEndText,
  liveLostTitle,
  logosTitle,
  networkChangedTitle,
  networkFirstTitle,
  networkText,
  notKnownText,
  notOnlineText,
  onlineText,
  personPictureTitle,
  picturesTitle,
  requestTitles,
  serverCheckTitle,
  stoppedText,
  type TryWay,
  tookText,
  triesText,
} from './messages';

// What the record of the client's work says, in the app's words. The screens and the copied text both read it here, so
// the text holds nothing the screens do not show.

/** One entry of the record in words. */
export interface ShownEntry {
  /** Its place in the record as it was read, which names it while that reading is shown. */
  readonly place: number;
  readonly entry: Entry;
  /** When it started, in milliseconds. */
  readonly at: number;
  readonly title: string;
  /** How it ended or what happened, one sentence each, without their full stops. */
  readonly sentences: ReadonlyArray<string>;
  /** Of a request or a check. Anything else only happened. */
  readonly run?: {
    readonly outcome: Outcome;
    readonly duration: Duration.Duration;
    /** The part of its limit it took. */
    readonly share: number;
    /** How many times it was sent, in words, for a request. */
    readonly tries?: string;
  };
}

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
const small = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);
const startOf = (entry: Entry) => DateTime.toEpochMillis(entry.at);
const endOf = (entry: Entry) =>
  startOf(entry) + ('duration' in entry ? Duration.toMillis(entry.duration) : 0);

/** The part of `limit` that `duration` took. */
const shareOf = (duration: Duration.Duration, limit: Duration.Duration) =>
  Duration.toMillis(duration) / Duration.toMillis(limit);

/** How a request or one try of it ended. */
const outcomeOf = (end: RequestEntry['end']): Outcome => {
  if (end === 'succeeded') return 'answered';
  return end === 'stopped' ? 'stopped' : 'failed';
};

/** Why a request failed, without its full stop. */
const failureWords = (end: RequestEntry['end']) =>
  end === 'succeeded' || end === 'stopped' ? undefined : endText(end).what.replace(/\.$/, '');

const requestWords = ({ end }: RequestEntry): ReadonlyArray<string> => {
  const why = failureWords(end);
  if (why !== undefined) return [failedText, why];
  return [end === 'stopped' ? stoppedText : answeredText];
};

const checkWords = ({
  step,
  end,
}: Extract<Entry, { _tag: 'ServerCheck' }>): ReadonlyArray<string> => {
  if (end === 'passed' || end === 'cancelled') return [checkEndText[end]];
  return [
    `${failedText} at step ${stepIds.indexOf(step) + 1}, ${stepNames[step]}`,
    failedFact({ step, reason: end }) ?? problemTitles[end],
  ];
};

/** "Wi-Fi, online". A phone with no network has no more to say. */
export const networkWords = ({ type, online }: NetworkState) =>
  Option.isNone(online) || type === 'none'
    ? networkText[type]
    : `${networkText[type]}, ${online.value ? onlineText : notOnlineText}`;

const imageWords = ({
  loaded,
  failed,
}: Extract<Entry, { _tag: 'LogosLoaded' | 'PicturesLoaded' | 'PersonPictureLoaded' }>) => [
  `${loaded} loaded`,
  ...Record.keys(imageFailureText).flatMap((reason) => {
    const count = failed[reason];
    return count === undefined ? [] : [`${count} failed, ${imageFailureText[reason]}`];
  }),
];

/** What an entry says, given the ones that ended before it, the newest first. */
const describe = (
  entry: Entry,
  older: ReadonlyArray<Entry>,
): Pick<ShownEntry, 'title' | 'sentences' | 'run'> => {
  switch (entry._tag) {
    case 'Request':
      return {
        title: requestTitles[entry.name],
        sentences: requestWords(entry),
        run: {
          outcome: outcomeOf(entry.end),
          duration: entry.duration,
          share: shareOf(entry.duration, parameters.waitLimit),
          tries: triesText(entry.tries.length),
        },
      };
    case 'ServerCheck':
      return {
        title: serverCheckTitle,
        sentences: checkWords(entry),
        run: {
          outcome:
            entry.end === 'passed' ? 'answered' : entry.end === 'cancelled' ? 'stopped' : 'failed',
          duration: entry.duration,
          share: shareOf(entry.duration, setupLimit),
        },
      };
    case 'NetworkChanged': {
      const before = older.find((other) => other._tag === 'NetworkChanged');
      if (before === undefined)
        return { title: networkFirstTitle, sentences: [capital(networkWords(entry))] };
      return {
        title: networkChangedTitle,
        sentences: [
          capital(
            before.type === entry.type
              ? networkWords(entry)
              : `${networkText[before.type]} to ${networkText[entry.type]}`,
          ),
        ],
      };
    }
    case 'AppMoved': {
      if (entry.to === 'background') return { title: appLeftTitle, sentences: [] };
      const left = older.find((other) => other._tag === 'AppMoved');
      return {
        title: appReturnedTitle,
        sentences: left?.to === 'background' ? [awayText(startOf(entry) - startOf(left))] : [],
      };
    }
    case 'LiveConnectionEnded': {
      const since = entry.redials === 0 ? '' : ` · ${triesText(entry.redials)} since`;
      return {
        title: entry.reason === 'closed-by-app' ? liveClosedTitle : liveLostTitle,
        sentences: [capital(`${liveEndText[entry.reason]}${since}`)],
      };
    }
    case 'LogosLoaded':
      return { title: logosTitle, sentences: imageWords(entry) };
    case 'PicturesLoaded':
      return { title: picturesTitle, sentences: imageWords(entry) };
    case 'PersonPictureLoaded':
      return { title: personPictureTitle, sentences: imageWords(entry) };
  }
};

/** Every entry in words, the one that started last first. */
export const shownEntries = (entries: ReadonlyArray<Entry>): ReadonlyArray<ShownEntry> =>
  entries
    .map((entry, place) => ({
      place,
      entry,
      at: startOf(entry),
      ...describe(entry, entries.slice(place + 1)),
    }))
    // Stable, so of two that started together the one that ended last stays first.
    .sort((a, b) => b.at - a.at);

export const isFailed = ({ run }: ShownEntry) => run?.outcome === 'failed';

export const countOf = (shown: ReadonlyArray<ShownEntry>) => ({
  all: shown.length,
  failed: shown.filter(isFailed).length,
});

/** The requests and checks for the strip, the oldest first. */
export const outcomesOf = (shown: ReadonlyArray<ShownEntry>): ReadonlyArray<Outcome> =>
  shown.flatMap(({ run }) => (run === undefined ? [] : [run.outcome])).reverse();

/** The first and the last request or check, which the strip runs between. */
export const stripEnds = (shown: ReadonlyArray<ShownEntry>) => {
  const runs = shown.filter(({ run }) => run !== undefined);
  const last = runs[0];
  const first = runs.at(-1);
  return first === undefined || last === undefined ? undefined : { first: first.at, last: last.at };
};

/** How many requests there were, and how long the slowest took. One the app stopped says nothing of the server. */
export const requestsOf = (shown: ReadonlyArray<ShownEntry>) => {
  const requests = shown.map(({ entry }) => entry).filter((entry) => entry._tag === 'Request');
  const ended = requests.filter(({ end }) => end !== 'stopped');
  return {
    count: requests.length,
    slowest:
      ended.length === 0
        ? Option.none<Duration.Duration>()
        : Option.some(ended.map(({ duration }) => duration).reduce(Duration.max)),
  };
};

/** How long nothing happens before the timeline says so. */
export const quietLimit = Duration.toMillis(Duration.minutes(5));

/** How long nothing was recorded right before each entry, by its place, where that was at least `quietLimit`. */
export const quietBefore = (shown: ReadonlyArray<ShownEntry>): ReadonlyMap<number, number> => {
  const quiet = new Map<number, number>();
  let busyUntil: number | undefined;
  for (const { place, at, entry } of shown.toReversed()) {
    if (busyUntil !== undefined && at - busyUntil >= quietLimit) quiet.set(place, at - busyUntil);
    busyUntil = Math.max(busyUntil ?? 0, endOf(entry));
  }
  return quiet;
};

/** The row as one spoken sentence. */
export const spokenEntry = ({ title, sentences, run }: ShownEntry, time: string) =>
  [
    time,
    title,
    ...(run === undefined ? sentences : sentences.map(small)),
    ...(run?.tries === undefined ? [] : [small(run.tries)]),
    ...(run === undefined ? [] : [tookText(run.duration, 'seconds')]),
  ].join(', ');

/** The tries and the duration under a row's bar. */
export const tookWords = ({ tries, duration }: NonNullable<ShownEntry['run']>) =>
  capital([...(tries === undefined ? [] : [tries]), tookText(duration)].join(', '));

/** Whether the server answered a try, whatever it said. */
const howTried = (end: Try['end'], status: Try['status']): TryWay => {
  if (end === 'stopped') return 'stopped';
  if (Option.isNone(status)) return 'unanswered';
  return end === 'took-too-long' ? 'unfinished' : 'answered';
};

/** One try of a request, ready for its words. */
export const tryOf = ({ at, duration, end, status, requestId }: Try) => ({
  at: DateTime.toEpochMillis(at),
  duration,
  share: shareOf(duration, parameters.attemptLimit),
  outcome: outcomeOf(end),
  how: howTried(end, status),
  status,
  id: requestId,
});

/** The phone's network when a request ended; none when the phone had not told it. */
export const networkThen = ({ network }: PhoneState) => Option.map(network, networkWords);

/** The same as a fact with its detail. */
export const networkFact = ({ network }: PhoneState) =>
  Option.match(network, {
    onNone: () => ({ value: notKnownText }),
    onSome: ({ type, online }) => ({
      value: capital(networkText[type]),
      detail:
        type === 'none'
          ? undefined
          : Option.getOrUndefined(
              Option.map(online, (is) => capital(is ? onlineText : notOnlineText)),
            ),
    }),
  });
