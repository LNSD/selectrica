/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import { Duration, Effect } from 'effect';
import { Linking } from 'react-native';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { typingPause } from '../../src/app/setup/address-check';
import { setupLimit } from '../../src/client/server-check';
import {
  type Answer,
  appClientLayer,
  json,
  transportFailure,
} from '../../src/client/test-transport';
import { writeTo } from '../../src/trace/trace';
import { aboutTexts, press, record, textsInFront } from './helpers';
import { navigation, renderApp } from './render-app';

// Every request the app sends reaches this stub, by full URL; each test sets its own answers. Only the transport is
// replaced: the check, the screen and the stored server run as they ship (adr-004 decision 27).
const stub = {
  answers: new Map<string, Answer>(),
  asked: [] as Array<string>,
};

const services = appClientLayer((request) => {
  stub.asked.push(request.url);
  const answer = stub.answers.get(request.url);
  return answer === undefined ? transportFailure(request) : answer(request);
});

const config = (version?: string) => ({
  ...(version === undefined ? {} : { server_version: version }),
  issue_blockers_supported: true,
  feature_flags: {},
});

/** A Multica server at `root` that is ready. */
const multicaAt = (root: string, version?: string) => {
  stub.answers.set(`${root}/api/config`, () => json(200, config(version)));
  stub.answers.set(`${root}/readyz`, () => json(200, { status: 'ok', checks: {} }));
};

const openWelcome = () => renderApp({ initialUrl: '/', client: services });

const cloud = { name: 'Multica Cloud, multica.ai' };
const selfHosted = { name: 'Self-hosted, A server you or your team run' };

/** Opens a fresh install and goes to the server step, as a tap on Self-hosted does. */
const openServerStep = async () => {
  await openWelcome();
  await userEvent.press(await screen.findByRole('button', selfHosted));
};

/** A phone restarted with `address` typed and never continued with. */
const keptDraft = (address: string) => AsyncStorage.setItem('setup/address', record(address));

const routes = () => navigation.getRootState()?.routes.map((route) => route.name);

const typeAddress = async (text: string) =>
  userEvent.type(await screen.findByLabelText('Server address'), text);

/** Waits until step `index` of the check shows `name` and `state`, and returns the step. */
const step = (index: number, name: string, state: string) =>
  waitFor(() => {
    const shown = screen.getByTestId(`step ${index}`);
    expect(within(shown).getByText(name)).toBeOnTheScreen();
    expect(within(shown).getByText(state)).toBeOnTheScreen();
    return shown;
  });

const pause = (millis: number) => act(() => vi.advanceTimersByTimeAsync(millis));

// App storage is the AsyncStorage stand-in vitest-native provides, emptied between tests.
afterEach(async () => {
  await cleanup();
  await AsyncStorage.clear();
});

beforeEach(() => {
  stub.answers = new Map();
  stub.asked = [];
});

describe('first-run setup', () => {
  test('asks where Multica is, and sends nothing before the person chooses', async () => {
    await openWelcome();

    expect(await screen.findByText('Where is your Multica?')).toBeOnTheScreen();
    expect(screen.getByRole('button', cloud)).toBeOnTheScreen();
    expect(screen.getByRole('button', selfHosted)).toBeOnTheScreen();
    await pause(Duration.toMillis(setupLimit));
    expect(stub.asked).toEqual([]);
  });

  test('opens sign-in on Cloud at the tap, unchecked, and Back returns to Welcome', async () => {
    await openWelcome();

    await userEvent.press(await screen.findByRole('button', cloud));

    expect(await screen.findByText('Sign in to Multica Cloud')).toBeOnTheScreen();
    await pause(Duration.toMillis(setupLimit));
    expect(stub.asked).toEqual([]);

    await act(async () => navigation.goBack());
    expect(await screen.findByText('Where is your Multica?')).toBeOnTheScreen();
  });

  test('starts Self-hosted afresh after Cloud was chosen, whatever was typed before', async () => {
    await openServerStep();
    await typeAddress('multica.example.com');
    await act(async () => navigation.goBack());
    await userEvent.press(await screen.findByRole('button', cloud));
    await screen.findByText('Sign in to Multica Cloud');
    await act(async () => navigation.goBack());

    await userEvent.press(await screen.findByRole('button', selfHosted));

    expect(await screen.findByLabelText('Server address')).toHaveDisplayValue('');
  });

  test('keeps the email typed for a self-hosted server chosen after Cloud, over Back and Continue', async () => {
    //* Given
    multicaAt('https://multica.example.com');
    await openWelcome();
    await userEvent.press(await screen.findByRole('button', cloud));
    await screen.findByText('Sign in to Multica Cloud');
    await act(async () => navigation.goBack());
    await userEvent.press(await screen.findByRole('button', selfHosted));
    await typeAddress('multica.example.com');
    await userEvent.press(await screen.findByRole('button', { name: 'Check address' }));
    await userEvent.press(await screen.findByRole('button', { name: 'Continue' }));
    await userEvent.type(await screen.findByLabelText('Email'), 'person@example.test');

    //* When
    await act(async () => navigation.goBack());
    await pause(1_000);
    await userEvent.press(await screen.findByRole('button', { name: 'Continue' }));

    //* Then
    expect(await screen.findByText('Sign in to https://multica.example.com')).toBeOnTheScreen();
    await waitFor(() =>
      expect(screen.getByLabelText('Email')).toHaveDisplayValue('person@example.test'),
    );
  });

  test('reopens the sign-in to a self-hosted server chosen after Cloud, after a restart', async () => {
    //* Given
    multicaAt('https://multica.example.com');
    await openWelcome();
    await userEvent.press(await screen.findByRole('button', cloud));
    await screen.findByText('Sign in to Multica Cloud');
    await act(async () => navigation.goBack());
    await userEvent.press(await screen.findByRole('button', selfHosted));
    await typeAddress('multica.example.com');
    await userEvent.press(await screen.findByRole('button', { name: 'Check address' }));
    await userEvent.press(await screen.findByRole('button', { name: 'Continue' }));
    await userEvent.type(await screen.findByLabelText('Email'), 'person@example.test');
    await pause(1_000);

    //* When
    await cleanup();
    await openWelcome();

    //* Then
    await waitFor(() =>
      expect(screen.getByLabelText('Email')).toHaveDisplayValue('person@example.test'),
    );
    expect(routes()).toEqual(['Setup', 'SelfHosted', 'SignInToReplacement']);
  });

  test('reopens the server step after a restart when another address was typed over the one chosen', async () => {
    //* Given
    multicaAt('https://multica.example.com');
    await openWelcome();
    await userEvent.press(await screen.findByRole('button', cloud));
    await screen.findByText('Sign in to Multica Cloud');
    await act(async () => navigation.goBack());
    await userEvent.press(await screen.findByRole('button', selfHosted));
    await typeAddress('multica.example.com');
    await userEvent.press(await screen.findByRole('button', { name: 'Check address' }));
    await userEvent.press(await screen.findByRole('button', { name: 'Continue' }));
    await screen.findByLabelText('Email');
    await act(async () => navigation.goBack());
    const field = await screen.findByLabelText('Server address');
    await userEvent.clear(field);
    await userEvent.type(field, 'other.example.com');
    await pause(100);

    //* When
    await cleanup();
    await openWelcome();

    //* Then
    expect(await screen.findByLabelText('Server address')).toHaveDisplayValue('other.example.com');
    expect(routes()).toEqual(['Setup', 'SelfHosted']);
  });

  test('stays on Welcome and offers to try again when the choice of Cloud cannot be stored', async () => {
    await openWelcome();
    const store = vi.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));

    await userEvent.press(await screen.findByRole('button', cloud));
    expect(await screen.findByText("Couldn't save the server")).toBeOnTheScreen();

    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Sign in to Multica Cloud')).toBeOnTheScreen();
    store.mockRestore();
  });

  test('checks at once on Check address, without waiting for the pause', async () => {
    multicaAt('https://multica.example.com');
    await openServerStep();
    expect(await screen.findByRole('button', { name: 'Check address' })).toBeDisabled();

    await typeAddress('multica.example.com');
    await userEvent.press(screen.getByRole('button', { name: 'Check address' }));

    expect(await screen.findByText('Multica found')).toBeOnTheScreen();
  });

  test('checks a typed address after the pause, shows the final address and version, and keeps it on Continue', async () => {
    multicaAt('https://multica.example.com', 'v0.17.0');
    await openServerStep();

    await typeAddress('multica.example.com/some/page');
    await pause(typingPause - 100);
    expect(stub.asked).toEqual([]);
    await pause(100);

    expect(await screen.findByText('https://multica.example.com')).toBeOnTheScreen();
    expect(screen.getByText('Multica v0.17.0')).toBeOnTheScreen();
    expect(await step(2, 'Connection security', 'Passed. Encrypted with HTTPS')).toBeOnTheScreen();

    await userEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Sign in to https://multica.example.com')).toBeOnTheScreen();

    // Back from sign-in restores the checked address; leaving and returning finds the client on that server.
    await act(async () => navigation.goBack());
    expect(await screen.findByText('Multica v0.17.0')).toBeOnTheScreen();
    expect(stub.asked).toHaveLength(2);
    expect(screen.getByLabelText('Server address')).toHaveDisplayValue(
      'multica.example.com/some/page',
    );
    await act(async () => navigation.navigate('SignIn'));
    expect(await screen.findByText('Sign in to https://multica.example.com')).toBeOnTheScreen();
  });

  test('shows each step of a check once, in the order it runs', async () => {
    multicaAt('https://multica.example.com');
    await openServerStep();

    await typeAddress('multica.example.com');
    await pause(typingPause);
    await screen.findByRole('button', { name: 'Continue' });

    const steps = screen.getAllByTestId(/^step \d+$/);
    expect(steps).toHaveLength(3);
    expect(steps[0]).toHaveTextContent('ReachabilityPassed');
    expect(steps[1]).toHaveTextContent('Connection securityPassed. Encrypted with HTTPS');
    expect(steps[2]).toHaveTextContent('Multica identityPassed. Multica, version not reported');
  });

  test('remembers a checked server only on Continue', async () => {
    multicaAt('https://multica.example.com');
    await openServerStep();
    await typeAddress('multica.example.com');
    await pause(typingPause);
    const continueButton = await screen.findByRole('button', { name: 'Continue' });
    expect(await AsyncStorage.getItem('environments')).toBeNull();

    await userEvent.press(continueButton);

    expect(await screen.findByText('Sign in to https://multica.example.com')).toBeOnTheScreen();
    expect(await AsyncStorage.getItem('environments')).toContain('https://multica.example.com');
  });

  test('follows a redirect to the final address and shows that one', async () => {
    stub.answers.set(
      'https://multica.example.com/api/config',
      () =>
        new Response(null, {
          status: 301,
          headers: { location: 'https://api.example.com/api/config' },
        }),
    );
    multicaAt('https://api.example.com');
    await openServerStep();

    await typeAddress('multica.example.com');
    await pause(typingPause);

    expect(await screen.findByText('https://api.example.com')).toBeOnTheScreen();

    await userEvent.press(await screen.findByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Sign in to https://api.example.com')).toBeOnTheScreen();
  });

  test('warns before sign-in over an allowed unencrypted private connection', async () => {
    multicaAt('http://100.64.0.2:8080');
    await openServerStep();

    await typeAddress('100.64.0.2:8080');
    await pause(typingPause);

    expect(await step(2, 'Connection security', 'Not encrypted. Plain HTTP')).toBeOnTheScreen();
    expect(screen.getByText(/could read what you send, sign-in included/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    await userEvent.press(screen.getByRole('button', { name: 'Continue without encryption' }));
    expect(await screen.findByText('Sign in to http://100.64.0.2:8080')).toBeOnTheScreen();
  });
});

describe('a failed check', () => {
  test('names reachability when the server does not answer in time', async () => {
    stub.answers.set('https://multica.example.com/api/config', () => Effect.never);
    await openServerStep();
    await typeAddress('multica.example.com');
    await pause(typingPause);

    await pause(Duration.toMillis(setupLimit) + 100);

    expect(await step(1, 'Reachability', 'Failed. No answer from the server')).toBeOnTheScreen();
  });

  test('reports not ready when readiness answers late but within the limit', async () => {
    multicaAt('https://multica.example.com');
    stub.answers.set('https://multica.example.com/readyz', () =>
      Effect.as(Effect.sleep('1 second'), json(503, { status: 'unhealthy' })),
    );
    await openServerStep();
    await typeAddress('multica.example.com');
    await pause(typingPause);

    await pause(1500);

    expect(await screen.findByText("Multica isn't ready yet")).toBeOnTheScreen();
  });

  test('names a certificate or plain HTTP when an HTTPS address cannot be reached', async () => {
    await openServerStep();

    await typeAddress('https://100.64.0.2:8080');
    await pause(typingPause);

    expect(
      await screen.findByText(/certificate may not be trusted.*starting with http:\/\//),
    ).toBeOnTheScreen();
  });

  test('offers to save again when storing the server fails', async () => {
    multicaAt('https://multica.example.com');
    await openServerStep();
    await typeAddress('multica.example.com');
    await pause(typingPause);
    const store = vi.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));

    await userEvent.press(await screen.findByRole('button', { name: 'Continue' }));
    expect(await screen.findByText("Couldn't save the server")).toBeOnTheScreen();
    expect(screen.getByLabelText('Server address')).toHaveDisplayValue('multica.example.com');

    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Sign in to https://multica.example.com')).toBeOnTheScreen();
    store.mockRestore();
  });

  // Holds the next write to storage open until the test settles it, as a slow phone would; the write still happens once released.
  const holdNextSave = () => {
    const write = AsyncStorage.setItem.bind(AsyncStorage);
    const held = Promise.withResolvers<void>();
    const store = vi
      .spyOn(AsyncStorage, 'setItem')
      .mockImplementationOnce(async (key, value) => held.promise.then(() => write(key, value)));
    return { held, store };
  };
  const continueOnChecked = async () => {
    multicaAt('https://multica.example.com');
    await openServerStep();
    await typeAddress('multica.example.com');
    await pause(typingPause);
    const save = holdNextSave();
    await userEvent.press(await screen.findByRole('button', { name: 'Continue' }));
    return save;
  };

  test('keeps the address and its draft fixed while a save is pending', async () => {
    const { held, store } = await continueOnChecked();

    const field = screen.getByLabelText('Server address');
    expect(field).toBeDisabled();
    await userEvent.type(field, 'x');
    await act(async () => held.resolve());

    expect(await screen.findByText('Sign in to https://multica.example.com')).toBeOnTheScreen();
    expect(navigation.getCurrentRoute()?.name).toBe('SignIn');
    expect(await AsyncStorage.getItem('environments')).toContain('https://multica.example.com');
    expect(await AsyncStorage.getItem('setup/address')).toBeNull();
    store.mockRestore();
  });

  test('opens no sign-in over Welcome when the person goes back during a save', async () => {
    const { held, store } = await continueOnChecked();

    await act(async () => navigation.goBack());
    await act(async () => held.resolve());
    await pause(1000);

    expect(navigation.getCurrentRoute()?.name).toBe('Home');
    store.mockRestore();
  });

  test('ignores a second Continue while a save is pending', async () => {
    const { held, store } = await continueOnChecked();

    await userEvent.press(screen.getByRole('button', { name: /Continue|Saving server/ }));
    await act(async () => held.resolve());

    expect(await screen.findByText('Sign in to https://multica.example.com')).toBeOnTheScreen();
    // A double save can store the server without making it active.
    const stored = JSON.parse((await AsyncStorage.getItem('environments')) ?? 'null');
    expect(stored?.value.active?.url).toBe('https://multica.example.com');
    store.mockRestore();
  });

  test('clears a failed save on editing the address', async () => {
    multicaAt('https://multica.example.com');
    await openServerStep();
    await typeAddress('multica.example.com');
    await pause(typingPause);
    const store = vi.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    await userEvent.press(await screen.findByRole('button', { name: 'Continue' }));
    expect(await screen.findByText("Couldn't save the server")).toBeOnTheScreen();

    await typeAddress('x');

    expect(screen.queryByText("Couldn't save the server")).toBeNull();
    store.mockRestore();
  });

  test.each<[string, string, () => void, [number, string, string], string]>([
    [
      'reachability',
      'multica.example.com',
      () => {},
      [1, 'Reachability', 'Failed. No answer from the server'],
      "Couldn't reach the server",
    ],
    [
      'connection security, on a downgrade',
      'multica.example.com',
      () =>
        stub.answers.set(
          'https://multica.example.com/api/config',
          () =>
            new Response(null, {
              status: 302,
              headers: { location: 'http://10.0.0.2/api/config' },
            }),
        ),
      [2, 'Connection security', 'Failed'],
      'The server redirected to an unencrypted address',
    ],
    [
      'Multica identity',
      'multica.example.com',
      () => stub.answers.set('https://multica.example.com/api/config', () => json(200, {})),
      [3, 'Multica identity', 'Failed'],
      "This isn't a Multica server",
    ],
    [
      'Multica identity, when not ready',
      'multica.example.com',
      () => {
        multicaAt('https://multica.example.com');
        stub.answers.set('https://multica.example.com/readyz', () =>
          json(503, { status: 'unhealthy', checks: {} }),
        );
      },
      [3, 'Multica identity', 'Failed'],
      "Multica isn't ready yet",
    ],
  ])('names the step that failed: %s', async (_, address, given, failed, title) => {
    given();
    await openServerStep();

    await typeAddress(address);
    await pause(typingPause);

    expect(await step(...failed)).toBeOnTheScreen();
    expect(screen.getByText(title)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
  });

  test('sends nothing to the plain-HTTP target of a downgrade', async () => {
    stub.answers.set(
      'https://multica.example.com/api/config',
      () =>
        new Response(null, { status: 302, headers: { location: 'http://10.0.0.2/api/config' } }),
    );
    await openServerStep();

    await typeAddress('multica.example.com');
    await pause(typingPause);

    expect(
      await screen.findByText('The server redirected to an unencrypted address'),
    ).toBeOnTheScreen();
    expect(stub.asked).toEqual(['https://multica.example.com/api/config']);
  });

  test('retries without retyping', async () => {
    await openServerStep();
    await typeAddress('multica.example.com');
    await pause(typingPause);
    expect(await screen.findByText("Couldn't reach the server")).toBeOnTheScreen();

    multicaAt('https://multica.example.com');
    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('button', { name: 'Continue' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Server address')).toHaveDisplayValue('multica.example.com');
  });

  test('can be cancelled while it runs, then retried', async () => {
    stub.answers.set('https://multica.example.com/api/config', () => Effect.never);
    await openServerStep();
    await typeAddress('multica.example.com');
    await pause(typingPause);

    await userEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Check cancelled')).toBeOnTheScreen();

    multicaAt('https://multica.example.com');
    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Continue' })).toBeOnTheScreen();
  });

  test('keeps a cancelled check cancelled when its answer arrives late', async () => {
    //* Given
    const root = 'https://multica.example.com';
    multicaAt(root);
    stub.answers.set(`${root}/api/config`, () =>
      Effect.as(Effect.sleep(Duration.seconds(3)), json(200, config())),
    );
    await openServerStep();
    await typeAddress('multica.example.com');
    await pause(typingPause);

    //* When
    await userEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    await pause(5000);

    //* Then
    expect(screen.getByText('Check cancelled')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    expect(stub.asked).toEqual([`${root}/api/config`]);
  });

  test('shows only the retried check when the cancelled one is answered late', async () => {
    //* Given
    const root = 'https://multica.example.com';
    multicaAt(root);
    stub.answers.set(`${root}/api/config`, () =>
      Effect.as(Effect.sleep(Duration.seconds(3)), json(200, config('v-cancelled'))),
    );
    await openServerStep();
    await typeAddress('multica.example.com');
    await pause(typingPause);
    await userEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    stub.answers.set(`${root}/api/config`, () =>
      Effect.as(Effect.sleep(Duration.seconds(5)), json(200, config('v-retried'))),
    );

    //* When
    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await pause(4000);

    //* Then
    expect(screen.queryByText('Multica v-cancelled')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    await pause(2000);
    expect(await screen.findByText('Multica v-retried')).toBeOnTheScreen();
  });

  test('names a malformed address under the field and sends nothing', async () => {
    await openServerStep();

    await typeAddress('http://example.com');
    await pause(typingPause);

    expect(
      await screen.findByText(
        'Plain HTTP is allowed only for local, private and tailnet addresses. Use https:// for this server.',
      ),
    ).toBeOnTheScreen();
    expect(stub.asked).toEqual([]);
  });
});

describe('a check that dies with a defect', () => {
  const root = 'https://multica.example.com';
  const secret = 'mul_synthetic_secret';
  const title = 'The check stopped unexpectedly';
  const dies = () => Effect.die(new TypeError(`cannot read ${secret}`));
  const diesLate = () => Effect.andThen(Effect.sleep(Duration.seconds(3)), dies());

  let lines: Array<string> = [];
  let previous: ReturnType<typeof writeTo>;
  beforeEach(() => {
    lines = [];
    previous = writeTo((line) => lines.push(line));
  });
  afterEach(() => {
    writeTo(previous);
  });

  const typeAndCheck = async (address: string) => {
    await typeAddress(address);
    await pause(typingPause);
  };

  test.each<[string, string, [number, string]]>([
    ['the first', '/api/config', [1, 'Reachability']],
    ['a later', '/readyz', [3, 'Multica identity']],
  ])('at %s step says so there, and checks again on Try again', async (_, path, [at, name]) => {
    //* Given
    multicaAt(root);
    stub.answers.set(`${root}${path}`, dies);
    await openServerStep();

    //* When
    await typeAndCheck('multica.example.com');

    //* Then
    expect(await screen.findByText(title)).toBeOnTheScreen();
    expect(
      screen.getByText(
        "Something went wrong in the app, so this server wasn't checked. Nothing was saved. Try again, or close the app and open it again if this keeps happening.",
      ),
    ).toBeOnTheScreen();
    expect(await step(at, name, 'Failed')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();

    const before = stub.asked.length;
    multicaAt(root);
    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Continue' })).toBeOnTheScreen();
    expect(screen.queryByText(title)).toBeNull();
    expect(stub.asked.slice(before)).toEqual([`${root}/api/config`, `${root}/readyz`]);
  });

  test('records the class of the defect, never its words', async () => {
    //* Given
    stub.answers.set(`${root}/api/config`, dies);
    await openServerStep();

    //* When
    await typeAndCheck('multica.example.com');
    await screen.findByText(title);

    //* Then
    const records = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(records.filter((record) => record.name === 'setup.check')).toEqual([
      expect.objectContaining({ type: 'span', outcome: 'defect', failure: 'TypeError' }),
    ]);
    expect(lines.join('\n')).not.toContain(secret);
  });

  test('changes nothing once it was cancelled, nor for the check that follows', async () => {
    //* Given
    stub.answers.set(`${root}/api/config`, diesLate);
    await openServerStep();
    await typeAndCheck('multica.example.com');

    //* When
    await userEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    await pause(5000);

    //* Then
    expect(screen.getByText('Check cancelled')).toBeOnTheScreen();
    stub.answers.set(`${root}/api/config`, () => Effect.never);
    await userEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await step(1, 'Reachability', 'Running')).toBeOnTheScreen();
    expect(screen.queryByText(title)).toBeNull();
  });

  test('leaves no failure on the check of another address', async () => {
    //* Given
    stub.answers.set(`${root}/api/config`, dies);
    stub.answers.set('https://second.example.com/api/config', () => Effect.never);
    await openServerStep();
    await typeAndCheck('multica.example.com');
    expect(await screen.findByText(title)).toBeOnTheScreen();

    //* When
    await userEvent.clear(screen.getByLabelText('Server address'));
    await typeAndCheck('second.example.com');

    //* Then
    expect(await step(1, 'Reachability', 'Running')).toBeOnTheScreen();
    expect(screen.queryByText(title)).toBeNull();
  });
});

describe('editing the address', () => {
  test('editing a checked address withdraws Continue at once', async () => {
    multicaAt('https://multica.example.com');
    await openServerStep();
    await typeAddress('multica.example.com');
    await pause(typingPause);
    expect(await screen.findByRole('button', { name: 'Continue' })).toBeOnTheScreen();

    await typeAddress('x');

    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
  });

  test('clearing a checked address withdraws Continue', async () => {
    //* Given
    multicaAt('https://multica.example.com');
    await openServerStep();
    await typeAddress('multica.example.com');
    await pause(typingPause);
    expect(await screen.findByRole('button', { name: 'Continue' })).toBeOnTheScreen();

    //* When
    await userEvent.clear(screen.getByLabelText('Server address'));
    await pause(typingPause);

    //* Then
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Check address' })).toBeDisabled();
  });

  test('restarts the typing pause on each edit, so a half-typed address is never checked', async () => {
    //* Given
    multicaAt('https://multica.example.com');
    await openServerStep();
    await typeAddress('multica.example.co');
    await pause(500);

    //* When
    await typeAddress('m');
    await pause(300);

    //* Then
    expect(stub.asked).toEqual([]);
    await pause(typingPause);
    expect(await screen.findByRole('button', { name: 'Continue' })).toBeOnTheScreen();
    expect(stub.asked).toEqual([
      'https://multica.example.com/api/config',
      'https://multica.example.com/readyz',
    ]);
  });

  test('ignores the reply to an address that was edited away', async () => {
    multicaAt('https://first.example.com', 'v-first');
    stub.answers.set('https://first.example.com/api/config', () =>
      Effect.as(Effect.sleep(Duration.seconds(3)), json(200, config('v-first'))),
    );
    stub.answers.set('https://second.example.com/api/config', () => json(200, {}));
    await openServerStep();

    await typeAddress('first.example.com');
    await pause(typingPause);
    await userEvent.clear(screen.getByLabelText('Server address'));
    await typeAddress('second.example.com');
    await pause(typingPause);
    await pause(5000);

    expect(await screen.findByText("This isn't a Multica server")).toBeOnTheScreen();
    expect(screen.queryByText('Multica v-first')).toBeNull();
  });

  test('continues with the second server when two passed in turn', async () => {
    //* Given
    multicaAt('https://first.example.com', 'v-first');
    multicaAt('https://second.example.com', 'v-second');
    await openServerStep();
    await typeAddress('first.example.com');
    await pause(typingPause);
    expect(await screen.findByText('Multica v-first')).toBeOnTheScreen();

    //* When
    await userEvent.clear(screen.getByLabelText('Server address'));
    await typeAddress('second.example.com');
    await pause(typingPause);
    await userEvent.press(await screen.findByRole('button', { name: 'Continue' }));

    //* Then
    expect(await screen.findByText('Sign in to https://second.example.com')).toBeOnTheScreen();
  });

  test('restoring the text of a checked address sends nothing', async () => {
    multicaAt('https://multica.example.com');
    await openServerStep();
    await typeAddress('multica.example.com');
    await pause(typingPause);
    expect(await screen.findByRole('button', { name: 'Continue' })).toBeOnTheScreen();
    const before = stub.asked.length;

    await typeAddress('x');
    await userEvent.type(screen.getByLabelText('Server address'), '{Backspace}');
    await pause(typingPause);

    expect(await screen.findByRole('button', { name: 'Continue' })).toBeOnTheScreen();
    expect(stub.asked).toHaveLength(before);
  });

  test('keeps a typed address on the phone as it is typed', async () => {
    await openServerStep();

    await typeAddress('multica.example.com');

    expect(await AsyncStorage.getItem('setup/address')).toContain('multica.example.com');
  });

  test('reopens the server step after a restart, over Welcome, and sends nothing until asked', async () => {
    await keptDraft('multica.example.com');
    await openWelcome();

    expect(await screen.findByLabelText('Server address')).toHaveDisplayValue(
      'multica.example.com',
    );
    expect(routes()).toEqual(['Setup', 'SelfHosted']);
    await pause(Duration.toMillis(setupLimit));
    expect(stub.asked).toEqual([]);

    multicaAt('https://multica.example.com');
    await userEvent.press(screen.getByRole('button', { name: 'Check address' }));
    expect(await screen.findByRole('button', { name: 'Continue' })).toBeOnTheScreen();

    await act(async () => navigation.goBack());
    expect(await screen.findByText('Where is your Multica?')).toBeOnTheScreen();
  });
});

test('About reads the same before the first connection, and Back returns to Welcome', async () => {
  await openWelcome();

  await press('About this app');

  expect(await screen.findByRole('heading', { name: 'About this app' })).toBeOnTheScreen();
  expect(textsInFront()).toEqual(aboutTexts('unknown'));
  expect(stub.asked).toEqual([]);
  await act(async () => navigation.goBack());
  expect(await screen.findByText('Where is your Multica?')).toBeOnTheScreen();
});

test('About in a store build has no way to the design catalogue', async () => {
  vi.stubGlobal('__DEV__', false);
  onTestFinished(() => void vi.unstubAllGlobals());
  await openWelcome();

  await press('About this app');

  expect(await screen.findByRole('heading', { name: 'About this app' })).toBeOnTheScreen();
  expect(textsInFront()).toEqual(aboutTexts('unknown', 'store'));
});

test.each([
  ['Releases of this app', 'https://github.com/LNSD/selectrica/releases'],
  ['Multica on GitHub', 'https://github.com/multica-ai/multica'],
])('About opens %s outside the app', async (name, url) => {
  const opened = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  onTestFinished(() => opened.mockRestore());
  await openWelcome();
  await press('About this app');

  await userEvent.press(await screen.findByRole('link', { name }));

  expect(opened.mock.calls).toEqual([[url]]);
});
