/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { DateTime, Duration, Option } from 'effect';
import type { Entry, RequestEntry, Try } from '../../client/activity';
import { parameters } from '../../client/parameters';
import { setupLimit } from '../../client/server-check';
import {
  countOf,
  outcomesOf,
  quietBefore,
  quietLimit,
  requestsOf,
  shownEntries,
  spokenEntry,
  stripEnds,
  tookWords,
  tryOf,
} from './shown';

const at = (seconds: number) => DateTime.makeUnsafe(seconds * 1000);

const request = (seconds: number, over: Partial<RequestEntry> = {}): RequestEntry => ({
  _tag: 'Request',
  name: 'load agents',
  at: at(seconds),
  duration: Duration.seconds(1),
  end: 'succeeded',
  tries: [],
  phone: { network: Option.none(), app: 'foreground' },
  ...over,
});
const check = (seconds: number, end: 'passed' | 'cancelled' | 'unreachable'): Entry => ({
  _tag: 'ServerCheck',
  at: at(seconds),
  duration: Duration.seconds(5),
  step: 'reach',
  end,
});
const moved = (seconds: number, to: 'background' | 'foreground'): Entry => ({
  _tag: 'AppMoved',
  at: at(seconds),
  to,
});
const network = (seconds: number, type: 'wifi' | 'cellular' | 'none', online = true): Entry => ({
  _tag: 'NetworkChanged',
  at: at(seconds),
  type,
  online: Option.some(online),
});
const words = (entries: ReadonlyArray<Entry>) =>
  shownEntries(entries).map(({ title, sentences }) => [title, ...sentences]);

describe('the record in words', () => {
  it('lists by start, the newest first, whichever ended last', () => {
    const shown = shownEntries([check(10, 'passed'), request(12), request(1)]);

    expect(shown.map((entry) => [entry.at, entry.place])).toEqual([
      [12_000, 1],
      [10_000, 0],
      [1000, 2],
    ]);
  });

  it('says what the network changed from, and only what is new of it', () => {
    expect(words([network(4, 'cellular'), network(3, 'wifi', false), network(2, 'wifi')])).toEqual([
      ['Network changed', 'Wi-Fi to mobile data'],
      ['Network changed', 'Wi-Fi, no internet'],
      ['Network', 'Wi-Fi, online'],
    ]);
  });

  it('says how long the app was away', () => {
    expect(words([moved(4300, 'foreground'), moved(100, 'background')])).toEqual([
      ['App returned from the background', 'Away for 1 h 10 min'],
      ['App moved to the background'],
    ]);
  });

  it('says why live updates were lost and how many tries followed', () => {
    const lost: Entry = {
      _tag: 'LiveConnectionEnded',
      at: at(1),
      reason: 'no-pong',
      redials: 12,
      checks: 4,
    };

    expect(words([lost])).toEqual([['Live updates lost', 'No answer · 12 tries since']]);
    expect(countOf(shownEntries([lost]))).toEqual({ all: 1, failed: 0 });
  });

  it('says why logos did not load, for each reason', () => {
    const logos: Entry = {
      _tag: 'LogosLoaded',
      at: at(1),
      duration: Duration.seconds(1),
      loaded: 3,
      failed: { 'error status': 2, 'not saved': 1 },
    };

    expect(words([logos])).toEqual([
      [
        'Load workspace logos',
        '3 loaded',
        '2 failed, the server answered with an error',
        '1 failed, could not be saved on this phone',
      ],
    ]);
  });

  it('counts a failed check and request as failed, and one the app stopped as neither', () => {
    const shown = shownEntries([
      check(50, 'unreachable'),
      check(40, 'cancelled'),
      request(30, { end: 'server-problem', duration: Duration.seconds(6) }),
      moved(25, 'foreground'),
      request(20, { end: 'stopped', duration: Duration.seconds(20) }),
      request(10),
    ]);

    expect(outcomesOf(shown)).toEqual(['answered', 'stopped', 'failed', 'stopped', 'failed']);
    expect(countOf(shown)).toEqual({ all: 6, failed: 2 });
    expect(requestsOf(shown)).toEqual({ count: 3, slowest: Option.some(Duration.seconds(6)) });
  });

  it('measures a request, a check and a try each against its own limit', () => {
    const [asked, checked] = shownEntries([
      request(2, { duration: Duration.times(parameters.waitLimit, 0.5) }),
      { ...check(1, 'passed'), duration: Duration.times(setupLimit, 0.25) } as Entry,
    ]);
    const tried = tryOf({
      at: at(1),
      duration: parameters.attemptLimit,
      end: 'took-too-long',
      status: Option.none(),
      requestId: 'a1',
    });

    expect([asked?.run?.share, checked?.run?.share, tried.share]).toEqual([0.5, 0.25, 1]);
  });

  it('says of a try whether the server answered it, in full or in part, or the app stopped it', () => {
    const howOf = (end: Try['end'], status?: number) =>
      tryOf({
        at: at(1),
        duration: Duration.seconds(1),
        end,
        status: Option.fromUndefinedOr(status),
        requestId: 'a1',
      }).how;

    expect(howOf('server-problem', 503)).toBe('answered');
    expect(howOf('took-too-long', 200)).toBe('unfinished');
    expect(howOf('took-too-long')).toBe('unanswered');
    expect(howOf('stopped', 200)).toBe('stopped');
  });

  it('runs the strip from the first to the last request or check, whatever the phone did around them', () => {
    const events = [moved(40, 'background'), network(1, 'wifi')];

    expect(
      stripEnds(
        shownEntries([
          moved(40, 'background'),
          request(30),
          check(10, 'passed'),
          network(1, 'wifi'),
        ]),
      ),
    ).toEqual({ first: 10_000, last: 30_000 });
    expect(stripEnds(shownEntries(events))).toBeUndefined();
  });

  it('says the tries and the duration as one line', () => {
    const duration = Duration.millis(20);

    expect(tookWords({ outcome: 'answered', share: 0, tries: '1 try', duration })).toBe(
      '1 try, less than 0.1 s',
    );
    expect(tookWords({ outcome: 'answered', share: 0, duration })).toBe('Less than 0.1 s');
  });

  it('is spoken as one sentence', () => {
    const tries = [1, 2, 3].map(() => ({
      at: at(1),
      duration: Duration.seconds(2),
      end: 'server-problem' as const,
      status: Option.some(503),
      requestId: 'a1',
    }));
    const [failed] = shownEntries([
      request(1, { end: 'server-problem', duration: Duration.millis(6200), tries }),
    ]);

    expect(failed && spokenEntry(failed, '10:51:40')).toBe(
      '10:51:40, Load agents, failed, the server had a problem, 3 tries, 6.2 seconds',
    );
  });
});

describe('a quiet period', () => {
  it('is told from the end of what came before it, once it is long enough', () => {
    const start = quietLimit / 1000;
    const long = check(0, 'passed');

    expect(quietBefore(shownEntries([request(start + 5), long]))).toEqual(
      new Map([[0, quietLimit]]),
    );
    expect(quietBefore(shownEntries([request(start + 4), long]))).toEqual(new Map());
  });
});
