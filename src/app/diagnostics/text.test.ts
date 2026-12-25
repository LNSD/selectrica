/** @module-tag unit */
import { afterEach, describe, expect, it, vi } from '@effect/vitest';
import { DateTime, Duration, Option, Result } from 'effect';
import type { PhoneState, RequestEntry, Try } from '../../client/activity';
import { parseUrl } from '../../client/api-root';
import { capabilityNames, type Support } from '../../client/capabilities';
import type { FinishedCheck } from '../../services/connection-status';
import { writtenZone } from '../when';
import { type Copied, diagnosticsText } from './text';

const time = (hour: number, minute: number, second = 0, day = 22) =>
  DateTime.makeUnsafe(new Date(2026, 11, day, hour, minute, second).getTime());
const copiedAt = DateTime.toEpochMillis(time(10, 53, 2));
const url = 'https://multica.example.org';

const onWifi: PhoneState = {
  network: Option.some({ type: 'wifi', online: Option.some(true) }),
  app: 'foreground',
};
const request = (
  over: Pick<RequestEntry, 'at' | 'duration' | 'end' | 'tries'> & Partial<RequestEntry>,
): RequestEntry => ({
  _tag: 'Request',
  name: 'load agents',
  phone: onWifi,
  ...over,
});
const tried = (second: number, requestId: string, status = Option.some(503)): Try => ({
  at: time(10, 51, second),
  duration: Duration.seconds(2),
  end: Option.isSome(status) ? 'server-problem' : 'unreachable',
  status,
  requestId,
});
const answered = (at: DateTime.Utc) =>
  request({
    at,
    duration: Duration.millis(400),
    end: 'succeeded',
    tries: [{ ...tried(0, 'unlisted', Option.some(200)), end: 'succeeded' }],
  });

const tooOld = ['webhook_payload_conditions_supported', 'issue_batch_ops_supported'];
const supports = Object.fromEntries(
  capabilityNames.map((name) => [name, !tooOld.includes(name)]),
) as Support;

const unreachable: FinishedCheck = {
  at: time(10, 52, 17),
  end: { _tag: 'Failed', problem: { step: 'reach', reason: 'unreachable' } },
};
const status: Copied['status'] = {
  verdict: 'server-unreachable',
  state: 'server-unreachable',
  checking: Option.none(),
  lastCheck: Option.some(unreachable),
  lastReached: Option.some(time(9, 41)),
  reported: Option.some({ at: time(9, 41), version: Option.some('v0.17.0'), supports }),
};

const copied = (over: Partial<Copied> = {}): Copied => ({
  at: copiedAt,
  url,
  signIn: { status: 'signed-in', unreadable: false },
  status,
  installed: '0.0.1 on iOS 26',
  record: {
    since: time(9, 40),
    entries: [
      {
        _tag: 'ServerCheck',
        at: time(10, 52, 7),
        duration: Duration.seconds(10),
        step: 'reach',
        end: 'unreachable',
      },
      { _tag: 'NetworkChanged', at: time(10, 51, 58), type: 'cellular', online: Option.none() },
      request({
        at: time(10, 51, 40),
        duration: Duration.millis(6200),
        end: 'server-problem',
        tries: [tried(40, '7f3a'), tried(43, 'c05d', Option.none())],
      }),
      { _tag: 'NetworkChanged', at: time(9, 41, 11), type: 'wifi', online: Option.none() },
      answered(time(9, 41, 10)),
    ],
  },
  ...over,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the copied diagnostics', () => {
  it('tell the connection, the checks, the activity and the features, in that order', () => {
    expect(diagnosticsText(copied())).toBe(`Mobile app diagnostics
Copied: 22 Dec 2026, 10:53:02 (${writtenZone(copiedAt)})

Server: https://multica.example.org
Status: Server unreachable
Last reached: 22 Dec 2026, 09:41
Server version: v0.17.0, reported 22 Dec 2026, 09:41
Sign-in: Signed in
App: 0.0.1 on iOS 26

Checks
1. Reachability: Failed. No answer from the server
2. Connection security: Not run
3. Multica identity: Not run

Activity since 22 Dec 2026, 09:40 (5 events, 2 failed)
10:52:07  Server check  Failed at step 1, Reachability. No answer from the server. Took 10.0 s.
10:51:58  Network changed  Wi-Fi to mobile data
10:51:40  Load agents  Failed. The server had a problem. 2 tries. Took 6.2 s. Phone network: Wi-Fi, online. App in the foreground.
          Try 1  10:51:40  Status 503  2.0 s  Request ID 7f3a
          Try 2  10:51:43  No answer  2.0 s  Request ID c05d
09:41:11  Network  Wi-Fi
09:41:10  Load agents  Answered. 1 try. Took 0.4 s.

Features: 5 of 7 available
Too old for: Webhook payload conditions; Changing several issues at once
`);
  });

  it('name the day of what happened on another one', () => {
    const text = diagnosticsText(
      copied({
        record: {
          since: time(23, 0, 0, 21),
          entries: [answered(time(9, 41)), answered(time(23, 5, 0, 21))],
        },
      }),
    );

    expect(text).toMatch(/09:41:00 {2}Load agents .*\n21 Dec 2026:\n23:05:00 {2}Load agents/);
  });

  it.each([
    [-330, 'UTC+05:30'],
    [210, 'UTC-03:30'],
    [0, 'UTC+00:00'],
  ])('name the time zone that is %i minutes from UTC', (offset, zone) => {
    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(offset);

    expect(diagnosticsText(copied())).toContain(`(${zone})`);
  });

  it('say what is not known, and that the sign-in ended', () => {
    const text = diagnosticsText(
      copied({
        signIn: { status: 'signed-out' },
        status: { ...status, lastReached: Option.none(), reported: Option.none() },
      }),
    );

    expect(text).toContain('Server version: Not known yet\nSign-in: Ended\n');
    expect(text).toContain('Features: Not known yet\n');
  });

  it('tell the checks that passed without whose sign-in it is', () => {
    const { root } = Result.getOrThrow(parseUrl('http://192.168.1.20'));
    const session = {
      status: 'signed-in',
      unreadable: false,
      account: { name: 'Ada Moreno', email: 'ada@example.org' },
    } as const;
    const end = { _tag: 'Passed', checked: { root, version: Option.none(), supports } } as const;

    const text = diagnosticsText(
      copied({
        signIn: session,
        status: {
          ...status,
          verdict: 'reached',
          state: 'connected',
          lastCheck: Option.some({ at: time(10, 52), end }),
        },
      }),
    );

    expect(text).toContain('Status: Connected\n');
    expect(text).toMatch(
      /\n2\. Connection security: Not encrypted.*\n3\. .*: Passed.*\n\nActivity/,
    );
    expect(text).not.toMatch(/ada/i);
  });

  it('leave out everything of an address after its port', () => {
    const text = diagnosticsText(
      copied({ url: 'https://multica.example.org:8443/acme-team?token=mul_secret' }),
    );

    expect(text).toContain('Server: https://multica.example.org:8443\n');
    expect(text).not.toMatch(/acme-team|mul_secret/);
  });
});
