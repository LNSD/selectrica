/** @module-tag e2e */
// A link that starts the app, which only a device has: Android starts the process with it and hands it over on request. That
// the app waits for it however long it takes is checked in `test/mobile/links.test.tsx`.
import { describe, expect, it } from 'vitest';
import { appId, keep, openLink, readTree, shell, waitForText } from './screen';
import { selfHosted, setupTimeout } from './self-hosted';
import { talker } from './talker';

const archivedChats = 'multica://workspace/chats/archived';
const archived = 'Put away';
const active = 'Still here';
const stop = () => shell(`am force-stop ${appId}`);

describe('a link that starts the app', { tags: 'functional' }, () => {
  const step = selfHosted();

  it(
    'cold-link: opens what it names, as it does with the app open, and a start without one opens Chats',
    step({ needs: 'workspace' }, async ({ server, signIn }) => {
      const { make, talk, archive } = await talker({ server, signIn });
      const away = await make(archived);
      await talk(away, 'Write them down.', 'They are ready.');
      await archive(away);
      await talk(await make(active), 'Which tests fail at times?', 'Two of them.');

      stop();
      shell(`monkey -p ${appId} -c android.intent.category.LAUNCHER 1`);
      await waitForText(active);
      expect(await readTree()).not.toContain(`text="${archived}"`);
      keep('start-without-link');

      openLink(archivedChats);
      await waitForText(archived);
      keep('link-app-open');

      stop();
      openLink(archivedChats);
      await waitForText(archived);
      keep('link-app-stopped');
    }),
    setupTimeout,
  );
});
