/** @module-tag e2e */
// The app against a disposable self-hosted Multica server, on this worktree's Android emulator: setup and sign-in with
// a pasted token, the sign-in prompt after a refused credential, the workspace list end to end (prd-003 SC-002, the
// self-hosted half), `GET /api/config` from a default build (adr-004 DEF-003), the request states, each read from the
// screen, and the frame timing of a scroll through a long workspace list, report-only. Started by hand with
// `just test-device`. Vitest prepares the debug build. Each check leaves its evidence in a new directory under
// .android-target/run/self-hosted/: the screen, the server's config reply, the scroll's frames.json and
// each scenario's result in scenarios.json. The first step
// that fails also leaves failure-* files there, the steps after it are skipped, and a screen UIAutomator cannot read is
// reported as a device failure, never as text that did not appear.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Effect, Layer, Option } from 'effect';
import { FetchHttpClient } from 'effect/http';
import { describe, expect, it } from 'vitest';
import releases from '../../multica-releases.json' with { type: 'json' };

import { noAgents } from '../../src/app/agents/messages';
import { autopilotsTitle } from '../../src/app/autopilots/messages';
import { chatsTitle, noChats } from '../../src/app/chats/messages';
import { moreTitle } from '../../src/app/places/messages';

import { tryAgainLabel } from '../../src/app/request-state/messages';
import { groupTitles, settingsTitle } from '../../src/app/settings/messages';
import { welcomeQuestion } from '../../src/app/setup/messages';
import {
  confirmSignOutTitle,
  notAToken,
  promptIntro,
  signOutLabel,
} from '../../src/app/sign-in/messages';
import { teamTitle } from '../../src/app/team/messages';
import {
  closeLabel,
  fullName,
  noWorkspace,
  staleListTitle,
  switchText,
  switchToThisText,
} from '../../src/app/workspace/messages';

import { readCapabilities } from '../../src/client/capabilities';
import { Credential } from '../../src/client/credential';
import { clientServices } from '../../src/client/test-transport';
import { get, makeToken, makeWorkspace } from '../bounds/server';
import {
  appId,
  boundsOf,
  evidence,
  inFront,
  keep,
  launch,
  openLink,
  readTree,
  shell,
  showsDate,
  tap,
  tapTile,
  typeText,
  waitForDate,
  waitForNoText,
  waitForText,
} from './screen';
import {
  digests,
  filesHolding,
  loadLogo,
  logoImages,
  openAgents,
  openMenu,
  openSignIn,
  openSwitcher,
  openTeam,
  reloadList,
  selfHosted,
  setupTimeout,
  signInWithToken,
  stepTimeout,
  waitForCurrent,
  workspaceName,
} from './self-hosted';

/** The connection bar's title when the server gives no usable reply. */
const serverProblem = 'Server problem';
/** Its title in airplane mode. */
const phoneOffline = 'Phone offline';

// The checks are the scenarios of one journey on one app session, in file order. The word before the colon is the
// scenario's ID, a literal that `--scenario` selects by. `needs` names where it starts: in the whole journey the
// scenarios before it have got there, and one run alone gets there first, without their assertions.
describe('the app against a self-hosted server', { tags: 'functional' }, () => {
  const release = releases.upper;
  const step = selfHosted();

  it(
    'token-format: connects in setup and refuses a token without its prefix',
    step({ leaves: 'token-form' }, async ({ serverAddress }) => {
      await openSignIn(serverAddress);
      keep('sign-in');
      await tap('Access token');
      await tap('Personal access token');
      await typeText('not-a-token');
      await tap('Sign in');
      await waitForText(notAToken.what);
      keep('token-refused-locally');
    }),
    stepTimeout,
  );

  it(
    'sign-in: signs in with a pasted token',
    { tags: 'smoke', timeout: stepTimeout },
    step({ needs: 'token-form', leaves: 'signed-in' }, async ({ token }) => {
      await signInWithToken(token);
      await waitForText(noWorkspace.title);
      keep('signed-in');
    }),
  );

  it(
    'refused-credential: offers sign-in when the server refuses the credential, and returns to the screen',
    step({ needs: 'signed-in' }, async ({ server, signIn }) => {
      launch();
      await waitForText(noWorkspace.title);
      // The token is withdrawn on the server, as from the web app; the next request is refused.
      const tokens = (await get(server.url, '/api/tokens', signIn)) as Array<{ id: string }>;
      for (const { id } of tokens)
        await fetch(`${server.url}/api/tokens/${id}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${signIn}` },
        });
      await tap(noWorkspace.checkAgain);
      await waitForText(promptIntro);
      keep('prompt');
      const token = await makeToken(server.url, 'device check again', {}, signIn);
      await tap('Use a personal access token instead');
      await signInWithToken(token);
      await waitForText(noWorkspace.title);
      keep('signed-in-again');
    }),
    stepTimeout,
  );

  it(
    'server-config: reads GET /api/config from the default build (DEF-003)',
    step(async ({ server }) => {
      const reply = await fetch(`${server.url}/api/config`);
      const body = await reply.text();
      writeFileSync(
        join(evidence, 'config.json'),
        `${JSON.stringify(JSON.parse(body), null, 2)}\n`,
      );
      expect(reply.status).toBe(200);
      const none = Layer.succeed(Credential, {
        current: Effect.succeedNone,
      });
      const capabilities = await Effect.runPromise(
        Effect.provide(
          readCapabilities,
          clientServices(FetchHttpClient.layer, {
            url: server.url,
            credential: none,
            os: 'android',
          }),
        ),
      );
      writeFileSync(
        join(evidence, 'capabilities.json'),
        `${JSON.stringify({ serverVersion: Option.getOrNull(capabilities.serverVersion), supports: capabilities.supports }, null, 2)}\n`,
      );
      expect(Option.getOrNull(capabilities.serverVersion)).toBe(release.tag);
      // A default build declares every capability the app reads (DEF-003).
      expect(Object.values(capabilities.supports).every(Boolean)).toBe(true);
    }),
  );

  it(
    'reopen-dated: reopens on the dated list while the server has not answered',
    step({ needs: 'signed-in' }, async ({ whilePaused }) => {
      await whilePaused(async () => {
        launch();
        await waitForText(noWorkspace.title);
        keep('reopened-dated');
      });
    }),
    stepTimeout,
  );

  it(
    'no-workspace: tells an account with no workspace how to get access (SC-002)',
    step({ needs: 'signed-in' }, async () => {
      await waitForText(noWorkspace.title);
      keep('empty');
    }),
    stepTimeout,
  );

  it(
    'workspace-list: shows the workspace list end to end (SC-002, SC-007)',
    step({ needs: 'signed-in', leaves: 'workspace' }, async ({ server, signIn }) => {
      await makeWorkspace(server.url, workspaceName, 'device', signIn);
      // The new workspace proves the load completed even on a fast connection.
      await tap(noWorkspace.checkAgain);
      await waitForText(workspaceName);
      keep('list');
    }),
    stepTimeout,
  );

  it(
    "agents-refresh: shows the chosen workspace's agents, here none, live with no date, then the date and the connection bar once the server is silent, until it answers (prd-007)",
    step({ needs: 'workspace' }, async ({ whilePaused }) => {
      await waitForText(noChats.title);
      await openTeam();
      await waitForText(noAgents.title);
      expect(await showsDate()).toBe(false);
      keep('team');
      await openAgents();
      expect(await showsDate()).toBe(false);
      keep('agents-empty');
      await whilePaused(async () => {
        // The app's next ping goes unanswered, and the drop has to last before the date shows.
        await waitForDate(true);
        // The bar tells the silence once a request meets it, as the one of the switcher does.
        shell('input keyevent KEYCODE_BACK');
        await reloadList();
        await waitForText(serverProblem);
        keep('team-saved-copy');
        await openAgents();
        await waitForText(serverProblem);
        keep('agents-saved-copy');
      });
      // Nothing is tapped: the connection comes back by itself, reloads the list and takes the date and the bar away.
      await waitForDate(false);
      await waitForNoText(serverProblem);
      await waitForText(noAgents.title);
    }),
    setupTimeout,
  );

  it(
    "old-replies: removes at a start the replies an earlier build left in Android's HTTP cache, and keeps the session",
    step({ needs: 'workspace' }, async () => {
      // Where React Native's HTTP client kept them.
      const left = 'cache/http-cache/reply.1';
      shell(`run-as ${appId} sh -c 'mkdir -p cache/http-cache && echo old-reply > ${left}'`);
      expect(filesHolding('old-reply')).toEqual([`./${left}`]);
      launch();
      await waitForText(workspaceName);
      await openAgents();
      expect([...digests().keys()].filter((path) => path.includes('http-cache'))).toEqual([]);
    }),
    stepTimeout,
  );

  it(
    'back: returns from a list to the place it was opened on, and from a place tapped on a list to the opening one, also after a time in the background',
    step({ needs: 'workspace' }, async () => {
      const back = () => shell('input keyevent KEYCODE_BACK');
      launch();
      await waitForText(noChats.title);
      await openTeam();
      await openAgents();
      await waitForCurrent(moreTitle);
      keep('agents-over-team');
      back();
      await waitForCurrent(teamTitle);
      for (const isAway of [false, true]) {
        await openAgents();
        if (isAway) {
          shell('input keyevent KEYCODE_HOME');
          await expect.poll(inFront, { timeout: 20_000 }).toBe(false);
          shell(`monkey -p ${appId} -c android.intent.category.LAUNCHER 1`);
          await waitForText(noAgents.body);
          await waitForCurrent(moreTitle);
        }
        await tapTile(autopilotsTitle);
        await waitForCurrent(autopilotsTitle);
        keep(isAway ? 'autopilots-after-background' : 'autopilots');
        await openAgents();
        back();
        await waitForCurrent(autopilotsTitle);
        back();
        await waitForText(noChats.title);
      }
      await openAgents();
      openLink('multica://');
      await waitForText(noChats.title);
      keep('chats-by-link');
      back();
      await expect.poll(inFront, { timeout: 20_000 }).toBe(false);
      launch();
      await waitForText(noChats.title);
    }),
    stepTimeout,
  );

  it(
    "logo: shows a workspace's new logo once the list loads again, moving nothing, and a changed one after the next (adr-019)",
    step({ needs: 'workspace', leaves: 'logo' }, async ({ server, signIn }) => {
      // The menu alone draws the logo beside the name.
      const inMenu = async (name: string) => {
        await openMenu();
        const bounds = await boundsOf(workspaceName);
        keep(name);
        shell('input keyevent KEYCODE_BACK');
        return bounds;
      };
      const before = await inMenu('logo-initial');
      const first = await loadLogo({ server, signIn }, [0, 120, 90]);
      // The drawing itself is not in the tree, on purpose: the screenshots show it.
      expect(await inMenu('logo-menu')).toBe(before);
      await openSwitcher();
      keep('logo-picker');
      await tap(closeLabel);
      const second = await loadLogo({ server, signIn }, [150, 60, 170], first.image);
      expect(await inMenu('logo-changed')).toBe(before);
      expect(filesHolding(first.name)).toEqual([]);
      expect(filesHolding(second.name)).not.toEqual([]);
    }),
    setupTimeout,
  );

  it(
    'logo-offline: reopens offline with the logo it holds (adr-019)',
    step({ needs: 'logo' }, async ({ whilePaused }) => {
      const held = logoImages();
      expect(held).toHaveLength(1);
      // The server is silent too: it is reached through the cable, which airplane mode does not cut.
      await whilePaused(async () => {
        shell('cmd connectivity airplane-mode enable');
        try {
          launch();
          await waitForText(workspaceName);
          await waitForText(phoneOffline);
          expect(logoImages()).toEqual(held);
          await openMenu();
          keep('logo-offline-menu');
          await tap(switchText);
          await waitForText(closeLabel);
          keep('logo-offline-picker');
          await tap(closeLabel);
        } finally {
          shell('cmd connectivity airplane-mode disable');
        }
      });
      // The bar leaves once the app has loaded over the returned network, after its "Connected".
      await waitForNoText(phoneOffline);
      await waitForNoText('Connected');
      await waitForDate(false);
    }),
    setupTimeout,
  );

  it(
    'switch-workspace: names the workspace with its slug when another shares its name, and switches by the picker',
    step({ needs: 'workspace' }, async ({ server, signIn }) => {
      await makeWorkspace(server.url, workspaceName, 'second', signIn);
      const listed = (await get(server.url, '/api/workspaces', signIn)) as Array<{
        name: string;
        slug: string;
      }>;
      const second = listed.find(({ slug }) => slug.startsWith('second-'));
      const first = listed.find((workspace) => workspace !== second);
      if (!first || !second) throw new Error('two workspaces expected');
      await reloadList();
      await waitForText(fullName(workspaceName, first.slug));
      keep('slug');
      await openSwitcher();
      keep('switcher');
      await tap(`${fullName(workspaceName, second.slug)}, ${switchToThisText}`);
      await waitForText(fullName(workspaceName, second.slug));
      keep('switched');
      await openSwitcher();
      await tap(`${fullName(workspaceName, first.slug)}, ${switchToThisText}`);
      await waitForText(fullName(workspaceName, first.slug));
    }),
    setupTimeout,
  );

  it(
    'scroll-frames: reports the frame timing of a scripted scroll through a long workspace list, report-only',
    step({ needs: 'workspace' }, async ({ server, signIn }) => {
      for (let index = 1; index <= 40; index++)
        await makeWorkspace(server.url, `Scroll workspace ${index}`, 'scroll', signIn);
      await reloadList();
      await openSwitcher();
      const [width, height] = (/(\d+)x(\d+)/.exec(shell('wm size')) ?? []).slice(1).map(Number);
      const [top, bottom] = [Math.round(height * 0.3), Math.round(height * 0.8)];
      // Counts only the frames of the scroll: five flings down the list, then five back up.
      shell(`dumpsys gfxinfo ${appId} reset`);
      for (const [from, to] of [...Array(5).fill([bottom, top]), ...Array(5).fill([top, bottom])]) {
        shell(`input swipe ${width / 2} ${from} ${width / 2} ${to} 250`);
        await sleep(700);
      }
      const stats = shell(`dumpsys gfxinfo ${appId}`);
      const count = (label: string) => {
        const match = new RegExp(`${label}: (\\d+)`).exec(stats);
        return match ? Number(match[1]) : null;
      };
      // Frozen as Android vitals counts it: a frame that took 700 ms or more, from the frame-time histogram.
      const frozen = () => {
        const histogram = /^HISTOGRAM: (.*)$/m.exec(stats);
        if (!histogram) return null;
        return [...histogram[1].matchAll(/(\d+)ms=(\d+)/g)]
          .filter(([, ms]) => Number(ms) >= 700)
          .reduce((sum, [, , frames]) => sum + Number(frames), 0);
      };
      // A debug build on the emulator, bundled by Metro: a diagnostic, never a measurement of the app's speed.
      const frames = {
        workload:
          'workspace list in the switcher, 40 more workspaces than earlier steps made, 5 flings down and 5 up (input swipe, 250 ms)',
        kind: 'diagnostic',
        target: 'emulator',
        mode: 'debug',
        totalFrames: count('Total frames rendered'),
        slowFrames: count('Janky frames'),
        frozenFrames: frozen(),
      };
      writeFileSync(join(evidence, 'frames.json'), `${JSON.stringify(frames, null, 2)}\n`);
      writeFileSync(join(evidence, 'frames-gfxinfo.txt'), stats);
      console.log(
        `frames (diagnostic): ${frames.totalFrames} rendered, ${frames.slowFrames} slow, ${frames.frozenFrames} frozen`,
      );
      keep('scrolled');
      await tap(closeLabel);
      await waitForText(chatsTitle);
    }),
    setupTimeout,
  );

  it(
    'failed-refresh: tells a failed load once, in the connection bar, keeping the agents with their date (SC-007)',
    step({ needs: 'workspace' }, async ({ server }) => {
      await server.stopDatabase();
      launch();
      await waitForText(serverProblem);
      // The bar tells the problem. The date alone is on the page, then on the agents.
      await openTeam();
      await waitForDate(true);
      keep('team-stale');
      await openAgents();
      await waitForText(serverProblem);
      await waitForDate(true);
      const tree = await readTree();
      // Its slug follows the name when another workspace shares it.
      expect(tree).toContain(`text="${workspaceName}`);
      // The button carries its name once; its label inside is a text node of the same control.
      expect(tree.match(new RegExp(`content-desc="${tryAgainLabel}"`, 'g'))).toHaveLength(1);
      keep('agents-stale');
      shell('input keyevent KEYCODE_BACK');
      await openSwitcher();
      await waitForText(serverProblem);
      expect(await readTree()).not.toContain(`text="${staleListTitle}"`);
      keep('switcher-failure');
    }),
    stepTimeout,
  );

  // Last, for it ends the session every other scenario shares.
  it(
    'logo-signed-out: leaves no copy of the logo on the phone after signing out, the HTTP cache included (adr-019)',
    step({ needs: 'logo' }, async ({ serverAddress }) => {
      launch();
      await waitForText(teamTitle);
      const [image] = logoImages();
      if (image === undefined) throw new Error('no logo to remove');
      const address = shell(`run-as ${appId} cat ${image.replace(/image$/, 'address')}`).trim();
      const digest = digests().get(image);
      expect(digest).toBeDefined();
      await openMenu();
      await tapTile(settingsTitle);
      await waitForText(groupTitles.connection);
      // The row that opens Account is named by the email. The server cannot tell it: its database is still stopped.
      const [, account] = /content-desc="(Account, [^"]+)"/.exec(await readTree()) ?? [];
      if (account === undefined) throw new Error('no row that opens Account');
      await tap(account);
      await tap(signOutLabel);
      await waitForText(confirmSignOutTitle);
      // The prompt is a window of its own, so this is its button and not the one under it.
      await tap(signOutLabel);
      await waitForText(welcomeQuestion);
      expect(logoImages()).toEqual([]);
      expect([...digests()].filter(([, other]) => other === digest)).toEqual([]);
      // Android's HTTP cache names an entry by the digest of its address.
      const entry = createHash('md5').update(`${serverAddress}${address}`).digest('hex');
      expect([...digests().keys()].filter((path) => path.includes(entry))).toEqual([]);
      keep('logo-signed-out');
    }),
    stepTimeout,
  );
});
