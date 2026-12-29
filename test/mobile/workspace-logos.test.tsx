/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, cleanup, fireEvent, screen, userEvent, within } from '@testing-library/react-native';
import { Effect } from 'effect';
import { Directory, File, Paths } from 'expo-file-system';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { failureMessage } from '../../src/app/request-state/messages';
import { type Failure, signedOut, unreadable } from '../../src/client/failure';
import { imageReply, redirectTo } from '../../src/client/test-images';
import {
  type Answer,
  appClientLayer,
  json,
  testServerUrl,
  transportFailure,
} from '../../src/client/test-transport';
import { phoneFiles } from './file-system.setup';
import { openAccount, openMenu, press, signOut } from './helpers';
import { navigation, renderApp } from './render-app';
import { signedIn, testAccount } from './signed-in';

// Only the transport and the phone's stores are replaced: the lists, the image store and the screens run as they ship.
const signedPath = '/api/avatars/signature/acme.png';
const named = (id: string, name: string, avatar_url: string | null = null) => ({
  id,
  name,
  slug: id,
  avatar_url,
});
const acme = named('acme', 'Acme', signedPath);
const beta = named('beta', 'Beta');

const stub = {
  offline: false,
  refused: false,
  list: [acme, beta] as ReadonlyArray<unknown>,
  image: (() => imageReply()) as Answer,
  images: [] as Array<{ readonly url: string; readonly headers: Record<string, string> }>,
};
const stubClient = appClientLayer((request) => {
  if (stub.offline) return transportFailure(request);
  const { pathname } = new URL(request.url);
  if (stub.refused && !pathname.endsWith('.png')) return json(401, {});
  if (pathname === '/api/workspaces') return json(200, stub.list);
  if (pathname === '/api/agents')
    return json(200, [
      { id: 'agent', workspace_id: 'acme', name: 'Agent', status: 'idle', runtime_bound: true },
    ]);
  if (!pathname.endsWith('.png')) return json(404, {});
  stub.images.push({ url: request.url, headers: { ...request.headers } });
  return stub.image(request);
});

const start = () => renderApp({ client: stubClient });
const restart = async () => {
  await cleanup();
  await start();
};
const pass = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));
/** Lets the list end, and a logo be asked for, before a held one is asked for again. */
const listed = () => pass(1_000);
/** Lets the list, and a logo with every repeat of a failed load, end. */
const settle = () => pass(10_000);

/** The card of the full menu, whose head has the logo of the workspace. */
const bar = async () => {
  if (screen.queryByTestId('full-menu') === null) await openMenu();
  return screen.getByTestId('full-menu');
};
const openPicker = async () => {
  await userEvent.press(within(await bar()).getByRole('button', { name: /^Workspace: / }));
  await screen.findByRole('button', { name: /, Shown now/ });
};
const row = (name: RegExp) => screen.getByRole('button', { name });
/** Loads the workspace list again, as opening the picker does. */
const reloadList = async () => {
  await openPicker();
  await listed();
  await press('Close');
};

/** The images in part of the screen, which no query reaches by role: they are hidden as decoration. */
const imagesIn = (part: ReturnType<typeof row>) => part.queryAll(({ type }) => /image/i.test(type));
const imageUriIn = (part: ReturnType<typeof row>) => imagesIn(part)[0]?.props.source[0].uri;
/** Tells the app that the image in `part` was drawn, which the renderer never does. */
const draw = (part: ReturnType<typeof row>) => {
  const [image] = imagesIn(part);
  if (image === undefined) throw new Error('no image here');
  return fireEvent(image, 'load');
};
const initialIn = (part: ReturnType<typeof row>, initial: string) =>
  within(part).queryByText(initial, { includeHiddenElements: true });

/** The image files the phone holds for logos. */
const heldImages = () => [...phoneFiles.keys()].filter((uri) => uri.endsWith('/image'));

/** A started app that holds Acme's logo. */
const withLogo = async () => {
  await start();
  await bar();
  await settle();
  expect(heldImages()).toHaveLength(1);
};

beforeEach(async () => {
  stub.offline = false;
  stub.refused = false;
  stub.list = [acme, beta];
  stub.image = () => imageReply();
  stub.images = [];
  await signedIn();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanup();
  await AsyncStorage.clear();
});

/** Signs out from the account screen, and waits for Welcome. */
const signOutFromAccount = async () => {
  await openAccount();
  await signOut();
  await screen.findByText('Multica Cloud');
};

/** What the app would tell of the replies below, were they not a logo's. */
const failures: ReadonlyArray<Failure> = [
  signedOut,
  unreadable,
  { kind: 'not-found', nextStep: 'none' },
  { kind: 'unreachable', nextStep: 'try-again' },
];

describe('a workspace’s logo', () => {
  test('takes the initial’s place in the bar and in its row, and a workspace without one keeps its initial', async () => {
    await withLogo();
    await draw(await bar());
    expect(imageUriIn(await bar())).toBe(heldImages()[0]);
    expect(initialIn(await bar(), 'A')).toBeNull();

    await openPicker();
    await draw(row(/^Acme/));
    expect(imagesIn(row(/^Acme/))).toHaveLength(1);
    expect(initialIn(row(/^Acme/), 'A')).toBeNull();
    expect(imagesIn(row(/^Beta/))).toHaveLength(0);
    expect(initialIn(row(/^Beta/), 'B')).toBeOnTheScreen();
  });

  test('leaves the initial until it is drawn, with nothing that tells of loading', async () => {
    const release = Promise.withResolvers<void>();
    stub.image = () =>
      Effect.as(
        Effect.promise(() => release.promise),
        imageReply(),
      );
    await start();
    await bar();
    await listed();
    expect(stub.images).toHaveLength(1);
    expect(initialIn(await bar(), 'A')).toBeOnTheScreen();
    expect(imagesIn(await bar())).toHaveLength(0);
    expect(screen.queryByText(/^(Loading|Refreshing)/)).not.toBeOnTheScreen();

    await act(async () => release.resolve());
    await settle();
    expect(imagesIn(await bar())).toHaveLength(1);
    expect(initialIn(await bar(), 'A')).toBeOnTheScreen();
    await draw(await bar());
    expect(initialIn(await bar(), 'A')).toBeNull();
  });

  test.each([
    ['is refused as if signed out', () => new Response(null, { status: 401 })],
    ['is gone', () => new Response(null, { status: 404 })],
    ['is not an image', () => new Response('<html>')],
    ['cannot be reached', transportFailure],
    ['redirects to an unencrypted host', () => redirectTo('http://elsewhere.test/a.png')],
  ] satisfies ReadonlyArray<[string, Answer]>)(
    'that %s leaves the initial and says nothing',
    async (_, image) => {
      stub.image = image;
      await start();
      await bar();
      await settle();

      expect(stub.images.length).toBeGreaterThan(0);
      expect(initialIn(await bar(), 'A')).toBeOnTheScreen();
      expect(imagesIn(await bar())).toHaveLength(0);
      expect(heldImages()).toEqual([]);
      // Over content still shown, a notice tells the failure and its next step in one text.
      for (const failure of failures)
        expect(
          screen.queryByText(failureMessage(failure).what, { exact: false }),
        ).not.toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeOnTheScreen();
      expect(screen.queryByText(/Sign in/)).not.toBeOnTheScreen();
    },
  );

  test('still shows in the bar and in the picker after a restart offline', async () => {
    await withLogo();
    const [held] = heldImages();
    stub.offline = true;
    await restart();
    await settle();

    expect(imageUriIn(await bar())).toBe(held);
    await openPicker();
    expect(imageUriIn(row(/^Acme/))).toBe(held);
    expect(stub.images).toHaveLength(1);
  });

  test('still shows when the phone stopped while it saved another workspace’s', async () => {
    await withLogo();
    const [held] = heldImages();
    const cut = new Directory(Paths.document, 'logos-1/e0', testAccount.id, 'beta/new-cut');
    cut.create({ intermediates: true });
    new File(cut, 'image').writeSync(new Uint8Array([1]));
    stub.offline = true;
    await restart();
    await settle();

    expect(imageUriIn(await bar())).toBe(held);
    await openPicker();
    expect(imagesIn(row(/^Beta/))).toHaveLength(0);
  });

  test('stays when its changed address does not load, and is replaced once it does', async () => {
    await withLogo();
    const [first] = heldImages();
    stub.list = [{ ...acme, avatar_url: 'https://cdn.test/new.png' }, beta];
    stub.image = () => new Response(null, { status: 404 });
    await reloadList();
    await settle();
    expect(stub.images).toHaveLength(2);
    expect(imageUriIn(await bar())).toBe(first);

    stub.image = () => imageReply();
    await reloadList();
    await settle();
    expect(heldImages()).toHaveLength(1);
    expect(heldImages()).not.toEqual([first]);
    expect(imageUriIn(await bar())).toBe(heldImages()[0]);
  });

  test('gives way to the initial when its changed image cannot be drawn', async () => {
    await withLogo();
    await draw(await bar());
    expect(initialIn(await bar(), 'A')).toBeNull();
    const [first] = heldImages();

    stub.list = [{ ...acme, avatar_url: 'https://cdn.test/new.png' }, beta];
    await reloadList();
    await settle();
    expect(heldImages()).toHaveLength(1);
    expect(heldImages()).not.toEqual([first]);
    expect(imageUriIn(await bar())).toBe(heldImages()[0]);
    expect(initialIn(await bar(), 'A')).toBeOnTheScreen();
  });

  test('still shows once the server refuses the sign-in', async () => {
    await withLogo();
    const [held] = heldImages();
    stub.refused = true;
    // Opening the picker loads the list, and the refusal opens the prompt over it.
    await userEvent.press(within(await bar()).getByRole('button', { name: /^Workspace: / }));
    await settle();
    await screen.findByText('Sign in again');
    await act(async () => navigation.goBack());
    await press('Close');

    expect(heldImages()).toEqual([held]);
    expect(imageUriIn(await bar())).toBe(held);
  });

  test('is asked for with no sign-in and nothing else of the app, after a redirect too', async () => {
    stub.image = ({ url }) =>
      url.endsWith(signedPath) ? redirectTo('https://store.test/acme.png?key=1') : imageReply();
    await withLogo();

    expect(stub.images).toEqual([
      { url: `${testServerUrl}${signedPath}`, headers: { 'cache-control': 'no-store' } },
      { url: 'https://store.test/acme.png?key=1', headers: { 'cache-control': 'no-store' } },
    ]);
  });

  test('is never read out, no more than the initial is', async () => {
    await withLogo();
    await draw(await bar());
    const inner = (part: ReturnType<typeof row>) =>
      part.queryAll(
        ({ props }) => props.accessible === true || props.accessibilityLabel !== undefined,
      );
    const [logo] = imagesIn(await bar());
    expect(logo?.props.accessible).toBe(false);
    expect(logo?.props.importantForAccessibility).toBe('no');

    await openPicker();
    for (const [name, spoken] of [
      [/^Acme/, 'Acme, Shown now'],
      [/^Beta/, 'Beta, switch to this workspace'],
    ] as const) {
      expect(row(name)).toHaveAccessibleName(spoken);
      expect(inner(row(name))).toEqual([]);
    }
  });
});

describe('the phone holds no logo', () => {
  test('after signing out, nor of a load still running then', async () => {
    await signedIn({ kind: 'session' });
    await withLogo();
    const release = Promise.withResolvers<void>();
    stub.list = [acme, { ...beta, avatar_url: 'https://cdn.test/beta.png' }];
    stub.image = () =>
      Effect.as(
        Effect.promise(() => release.promise),
        imageReply(),
      );
    await reloadList();
    await listed();
    expect(stub.images.map(({ url }) => url)).toEqual([
      `${testServerUrl}${signedPath}`,
      'https://cdn.test/beta.png',
    ]);

    await signOutFromAccount();
    await act(async () => release.resolve());
    await settle();

    expect([...phoneFiles.keys()]).toEqual([]);
  });

  test('of a workspace the account lost', async () => {
    await withLogo();
    stub.list = [beta];
    await reloadList();
    await settle();

    expect(await screen.findByText('“Acme” is no longer available to you.')).toBeOnTheScreen();
    expect([...phoneFiles.keys()]).toEqual([]);
  });
});
