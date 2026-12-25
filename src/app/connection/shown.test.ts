/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { DateTime, Option, Result } from 'effect';
import { AccountId } from '../../client/account';
import { parseUrl } from '../../client/api-root';
import { capabilityNames, type Support } from '../../client/capabilities';
import type { Failure } from '../../client/failure';
import { cloudUrl } from '../../client/server';
import type { CheckEnd } from '../../services/connection-check';
import type { Status } from '../../services/connection-status';
import type { EnvironmentKey } from '../../services/environment/record';
import {
  cardOf,
  type Known,
  lastFailureOf,
  ranAt,
  securityOf,
  serverStepsOf,
  stateOf,
  stepsOf,
  versionOf,
} from './shown';

const now = new Date(2026, 11, 22, 10, 0).getTime();
const minute = 60_000;
const at = (ago: number) => DateTime.makeUnsafe(now - ago);

const supports = Object.fromEntries(capabilityNames.map((name) => [name, true])) as Support;
const idle: Status = {
  verdict: 'not-checked',
  cause: Option.none(),
  lastReached: Option.none(),
  lastFailure: Option.none(),
  retrying: false,
  checking: Option.none(),
  lastCheck: Option.none(),
  reported: Option.none(),
};
const url = 'https://multica.example.test';
const session: Known['session'] & { readonly status: 'signed-in' } = {
  status: 'signed-in',
  environment: 'e0' as EnvironmentKey,
  url,
  account: { id: AccountId.make('ada'), name: 'Ada', email: 'ada@example.test' },
  kind: Option.some('token'),
  unreadable: false,
};
const rootOf = (address: string) => Result.getOrThrow(parseUrl(address)).root;
const known = (status: Partial<Status>, over: Partial<Known> = {}): Known => ({
  status: { ...idle, ...status },
  session,
  name: 'Ada',
  now,
  ...over,
});
const failure = (ago: number, end: Failure['kind']) => Option.some({ at: at(ago), end });
const checked = (ago: number, end: CheckEnd) => Option.some({ at: at(ago), end });
const passed: CheckEnd = {
  _tag: 'Passed',
  checked: { root: rootOf(url), version: Option.some('v0.17.0'), supports },
};
const facts = (shown: Known) => stepsOf(shown).map(({ state, fact }) => [state, fact]);

describe('the status card', () => {
  it('dates when the server was last reached', () => {
    const shown = cardOf(known({ lastReached: Option.some(at(24 * 60 * minute)) }));
    expect(shown.reached.replace(' AM', '')).toBe('Last reached yesterday at 10:00');
  });

  it.each([
    ['Cloud', cloudUrl, false],
    ['a self-hosted server', url, true],
  ])('names a tailnet for %s only as it applies', (_, address, named) => {
    const check = Option.some({
      _tag: 'Failed',
      problem: { step: 'reach', reason: 'unreachable' },
    } as const);
    const shown = known(
      { verdict: 'server-unreachable', cause: Option.some({ end: 'unreachable', check }) },
      { session: { ...session, url: address } },
    );
    expect(cardOf(shown).cause?.body.includes('tailnet')).toBe(named);
  });

  it('says that nothing was reached, and offers a first check but not to sign out', () => {
    expect(cardOf(known({}))).toMatchObject({
      state: 'not-checked',
      reached: 'Not reached since the app opened',
      action: { label: 'Check now' },
      offersSignOut: false,
    });
  });

  it('hides an old problem while a check runs, but not that all is well', () => {
    const checking = Option.some({ _tag: 'At', step: 'reach' } as const);
    const state = (verdict: Status['verdict']) => stateOf({ ...idle, verdict, checking }, session);
    expect([state('server-problem'), state('reached')]).toEqual(['checking', 'connected']);
  });

  it('never says connected of a sign-in the phone cannot read', () => {
    const state = stateOf({ ...idle, verdict: 'reached' }, { ...session, unreadable: true });
    expect(state).toBe('sign-in-not-checked');
  });
});

describe('the steps', () => {
  it('show a plain HTTP server as not encrypted', () => {
    const plain = 'http://192.168.1.4:8080';
    const end: CheckEnd = { ...passed, checked: { ...passed.checked, root: rootOf(plain) } };
    const shown = known({ lastCheck: checked(0, end) });
    expect(facts(shown)[1]).toEqual(['not-encrypted', 'Plain HTTP']);
    expect(securityOf(plain)).toMatchObject({ encrypted: false, value: 'Not encrypted' });
  });

  it.each([
    ['http://192.168.1.4:8080', 'not-encrypted'],
    [url, 'passed'],
  ])('say of %s that its connection is %s before the server is identified too', (address, says) => {
    const root = rootOf(address);
    const checking = Option.some({ _tag: 'At', step: 'identify', root } as const);
    const problem = { step: 'identify', root, reason: 'not-multica' } as const;
    const failed = known({ lastCheck: checked(0, { _tag: 'Failed', problem }) });
    expect([facts(known({ checking }))[1], facts(failed)[1]]).toEqual([
      [says, undefined],
      [says, undefined],
    ]);
  });

  it('keep no ended sign-in once the person signed in again', () => {
    const refused: CheckEnd = {
      ...passed,
      _tag: 'SignInNotAccepted',
      failure: { kind: 'signed-out', nextStep: 'sign-in-again' },
    };
    const shown = known({ lastCheck: checked(minute, refused) });
    expect(facts(shown).at(-1)).toEqual(['not-run', undefined]);
  });

  it.each<[string, Partial<Status>, boolean]>([
    [
      'nothing newer is known',
      { verdict: 'reached', lastReached: Option.some(at(5 * minute)) },
      false,
    ],
    [
      'the lists loaded right after it',
      { verdict: 'reached', lastReached: Option.some(at(5 * minute - 1000)) },
      false,
    ],
    [
      'a request succeeded much later',
      { verdict: 'reached', lastReached: Option.some(at(0)) },
      true,
    ],
    [
      'a request failed right after it',
      { verdict: 'server-problem', lastFailure: failure(5 * minute - 1000, 'server-problem') },
      true,
    ],
  ])('say when they ran if %s', (_, status, dated) => {
    const ran = ranAt(known({ ...status, lastCheck: checked(5 * minute, passed) }));
    expect(ran?.replace(' AM', '')).toBe(dated ? 'Ran today at 09:55' : undefined);
  });
});

describe('the server’s steps alone', () => {
  it('name nobody, though the sign-in after them does', () => {
    const shown = known({ verdict: 'reached', lastCheck: checked(minute, passed) });
    expect(JSON.stringify(stepsOf(shown))).toContain('Ada');
    expect(serverStepsOf(shown.status)).toHaveLength(3);
    expect(JSON.stringify(serverStepsOf(shown.status))).not.toContain('Ada');
  });
});

describe('the facts', () => {
  it('tell a version that was not reported from one not known yet', () => {
    const reported = Option.some({ at: at(0), version: Option.none(), supports });
    expect([versionOf(known({})).value, versionOf(known({ reported })).value]).toEqual([
      'Not known yet',
      'Not reported',
    ]);
  });

  it('tell the last failure in words, after a later success too', () => {
    const shown = known({ verdict: 'reached', lastFailure: failure(minute, 'took-too-long') });
    expect(lastFailureOf(shown)).toMatchObject({
      value: expect.stringMatching(/^Today at 09:59/),
      detail: 'The server took too long to answer.',
    });
  });
});
