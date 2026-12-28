/** @module-tag integration */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { imageReply } from '../../src/client/test-images';
import {
  type Answer,
  appClientLayer,
  json,
  testServerUrl,
  transportFailure,
} from '../../src/client/test-transport';
import { phoneFiles } from './file-system.setup';
import { openFromMenu, press, signOut } from './helpers';
import { closeApp, navigation, renderApp } from './render-app';
import { signedIn, testAccount } from './signed-in';

// Only the transport and the phone's stores are replaced: the read of the account, the image store and the screens run
// as they ship.
const google = 'https://lh3.example.test/a/person.png';
const uploaded = '/api/avatars/signature/person.png';
const logo = '/api/avatars/signature/acme.png';

const stub = {
  offline: false,
  refused: false,
  avatar: uploaded as string | null,
  image: (() => imageReply()) as Answer,
  images: [] as Array<{ readonly url: string; readonly headers: Record<string, string> }>,
};
const stubClient = appClientLayer((request) => {
  if (stub.offline) return transportFailure(request);
  const { pathname } = new URL(request.url);
  if (pathname.endsWith('.png')) {
    stub.images.push({ url: request.url, headers: { ...request.headers } });
    return stub.image(request);
  }
  if (stub.refused) return json(401, { error: 'invalid token' });
  if (pathname === '/api/me') return json(200, { ...testAccount, avatar_url: stub.avatar });
  if (pathname === '/api/workspaces')
    return json(200, [{ id: 'acme', name: 'Acme', slug: 'acme', avatar_url: logo }]);
  return json(200, []);
});

const pass = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));
/** Lets the start's requests, an image with every repeat of a failed load among them, end. */
const settle = async () => {
  for (let second = 0; second < 10; second += 1) await pass(1_000);
};
const start = async () => {
  await renderApp({ client: stubClient });
  await settle();
};
const restart = async () => {
  await closeApp();
  await start();
};

const person = () => screen.getByLabelText(`${testAccount.name}, ${testAccount.email}`);
const accountRow = () => screen.getByRole('button', { name: /^Account, / });
type Part = ReturnType<typeof person>;
const imageIn = (part: Part) => part.queryAll(({ type }) => /image/i.test(type))[0];
const uriIn = (part: Part) => imageIn(part)?.props.source[0].uri;
const initialsIn = (part: Part) => within(part).queryByText('TP', { includeHiddenElements: true });
/** Tells the app that the image in `part` was drawn, which the renderer never does. */
const draw = async (part: Part) => {
  const image = imageIn(part);
  if (image === undefined) throw new Error('no image here');
  await fireEvent(image, 'load');
};

const files = (of: 'person' | 'logo') =>
  [...phoneFiles.keys()].filter(
    (uri) => uri.endsWith('/image') && uri.includes('/_person/') === (of === 'person'),
  );
const openSettings = () => openFromMenu(/^Settings/);
const openAccount = () => press(/^Account, /);

beforeEach(async () => {
  stub.offline = false;
  stub.refused = false;
  stub.avatar = uploaded;
  stub.image = () => imageReply();
  stub.images = [];
  await signedIn({ kind: 'session' });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await closeApp();
  await AsyncStorage.clear();
});

describe('the person’s picture', () => {
  test('takes the initials’ place on Settings and on Account once drawn, from one file', async () => {
    await start();
    await openSettings();
    expect(initialsIn(accountRow())).toBeOnTheScreen();
    await draw(accountRow());
    expect(initialsIn(accountRow())).toBeNull();
    const shown = uriIn(accountRow());

    await openAccount();
    await draw(person());

    expect(initialsIn(person())).toBeNull();
    expect([uriIn(person())]).toEqual(files('person'));
    expect(uriIn(person())).toBe(shown);
  });

  test('is asked for on the server with no sign-in and nothing else of the app', async () => {
    await start();

    expect(stub.images.filter(({ url }) => !url.endsWith(logo))).toEqual([
      { url: `${testServerUrl}${uploaded}`, headers: { 'cache-control': 'no-store' } },
    ]);
  });

  test('on another host is not asked for, and takes the held one away', async () => {
    await start();
    expect(files('person')).toHaveLength(1);

    stub.avatar = google;
    await restart();
    await openSettings();

    expect(initialsIn(accountRow())).toBeOnTheScreen();
    expect(files('person')).toEqual([]);
    expect(stub.images.filter(({ url }) => !url.startsWith(testServerUrl))).toEqual([]);
  });

  test.each([
    ['is not set', null, () => imageReply()],
    ['is an emoji', 'emoji:🦊', () => imageReply()],
    ['is on another host', google, () => imageReply()],
    ['is gone', uploaded, () => new Response(null, { status: 404 })],
    ['is not an image', uploaded, () => new Response('<html>')],
  ] satisfies ReadonlyArray<[string, string | null, Answer]>)(
    'that %s leaves the initials and says nothing',
    async (_, avatar, image) => {
      stub.avatar = avatar;
      stub.image = image;
      await start();
      await openSettings();
      await openAccount();

      expect(initialsIn(person())).toBeOnTheScreen();
      expect(imageIn(person())).toBeUndefined();
      expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
      expect(screen.queryByText(/Loading/)).not.toBeOnTheScreen();
    },
  );

  test('and the workspace’s logo leave each other alone when either is saved again', async () => {
    await start();
    const [firstLogo] = files('logo');
    expect(files('logo')).toHaveLength(1);
    expect(files('person')).toHaveLength(1);

    stub.avatar = '/api/avatars/signature/newer.png';
    await restart();

    expect(files('logo')).toEqual([firstLogo]);
    expect(files('person')).toHaveLength(1);
    expect(stub.images.map(({ url }) => url)).toContain(
      `${testServerUrl}/api/avatars/signature/newer.png`,
    );
  });

  test('still shows after a restart offline, and once the sign-in has ended', async () => {
    await start();
    const [held] = files('person');
    const asked = stub.images.length;
    stub.offline = true;
    await restart();
    await openSettings();
    expect(uriIn(accountRow())).toBe(held);

    stub.offline = false;
    stub.refused = true;
    await restart();
    await act(async () => navigation.goBack());
    await openSettings();
    await openAccount();

    expect(screen.getByLabelText(/^Your sign-in has ended/)).toBeOnTheScreen();
    expect(uriIn(person())).toBe(held);
    expect(stub.images).toHaveLength(asked);
  });

  test('leaves no file after signing out', async () => {
    await start();
    await openSettings();
    await openAccount();
    await signOut();
    await settle();

    expect([...phoneFiles.keys()]).toEqual([]);
  });
});
