// The app against a disposable self-hosted Multica server, on this worktree's Android emulator: setup and sign-in with
// a pasted token, the sign-in prompt after a refused credential, the workspace list end to end (prd-003 SC-002, the
// self-hosted half), `GET /api/config` from a default build (adr-004 DEF-003), the request states, each read from the
// screen, and the frame timing of a scroll through a long workspace list, report-only. Started by hand with
// `just android-self-hosted`; it needs the Android shell, a debug build of
// this source (`just android-build debug`) and Podman. Each check leaves its evidence in a new directory under
// .android-target/run/self-hosted/: the screen, the server's config reply, the scroll's frames.json and
// each scenario's result in scenarios.json. The first step
// that fails also leaves failure-* files there, the steps after it are skipped, and a screen UIAutomator cannot read is
// reported as a device failure, never as text that did not appear.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Effect, Layer, Option } from 'effect';
import { FetchHttpClient } from 'effect/http';
import { describe, expect, it } from 'vitest';
import releases from '../../multica-releases.json' with { type: 'json' };

import { noAgents, refreshAgentsName, refreshLabel } from '../../src/app/agents/messages';

import { notAToken, promptIntro } from '../../src/app/sign-in/messages';
import {
  barName,
  closeLabel,
  fullName,
  noWorkspace,
  staleListTitle,
  switchText,
  switchToText,
} from '../../src/app/workspace/messages';

import { readCapabilities } from '../../src/client/capabilities';
import { Credential } from '../../src/client/credential';
import { clientServices } from '../../src/client/test-transport';
import { get, makeToken, makeWorkspace } from '../bounds/server';
import {
  appId,
  evidence,
  keep,
  launch,
  placeOf,
  pullToRefresh,
  readTree,
  shell,
  tap,
  typeText,
  waitForNoText,
  waitForText,
} from './screen';
import {
  openSignIn,
  selfHosted,
  setupTimeout,
  signInWithToken,
  stepTimeout,
  workspaceName,
} from './self-hosted';

// The checks are the scenarios of one journey on one app session, in file order. The word before the colon is the
// scenario's ID, a literal that `--scenario` selects by. `needs` names where it starts: in the whole journey the
// scenarios before it have got there, and one run alone gets there first, without their assertions.
describe('the app against a self-hosted server', () => {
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
    step({ needs: 'token-form', leaves: 'signed-in' }, async ({ token }) => {
      await signInWithToken(token);
      await waitForText(noWorkspace.title);
      keep('signed-in');
    }),
    stepTimeout,
  );

  it(
    'refused-credential: offers sign-in when the server refuses the credential, and returns to the screen',
    step({ needs: 'signed-in' }, async ({ server, signIn }) => {
      launch();
      await waitForText(noWorkspace.title);
      // The token is withdrawn on the server, as from the web app; the next refresh is refused.
      const tokens = (await get(server.url, '/api/tokens', signIn)) as Array<{ id: string }>;
      for (const { id } of tokens)
        await fetch(`${server.url}/api/tokens/${id}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${signIn}` },
        });
      pullToRefresh();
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
    'workspace-list: shows the workspace list end to end, with its refresh (SC-002, SC-007)',
    step({ needs: 'signed-in', leaves: 'workspace' }, async ({ server, signIn }) => {
      await makeWorkspace(server.url, workspaceName, 'device', signIn);
      // The new workspace proves the refresh completed even on a fast connection.
      await tap(noWorkspace.checkAgain);
      await waitForText(workspaceName);
      keep('list');
    }),
    stepTimeout,
  );

  it(
    "agents-refresh: shows the chosen workspace's agents, here none, live with no date, and the date with its refresh once the server is silent (prd-007)",
    step({ needs: 'workspace' }, async ({ whilePaused }) => {
      await waitForText(noAgents.title);
      expect(await readTree()).not.toContain(`content-desc="${refreshAgentsName}"`);
      keep('agents-empty');
      await whilePaused(async () => {
        pullToRefresh();
        await waitForText(refreshLabel);
        keep('agents-saved-copy');
      });
      // Nothing is tapped: the connection comes back by itself, reloads the list and takes the date away.
      await waitForNoText(refreshLabel);
      await waitForText(noAgents.title);
    }),
    setupTimeout,
  );

  it(
    'switch-workspace: names the workspace with its slug when another shares its name, and switches by the picker and by a swipe',
    step({ needs: 'workspace' }, async ({ server, signIn }) => {
      await makeWorkspace(server.url, workspaceName, 'second', signIn);
      const listed = (await get(server.url, '/api/workspaces', signIn)) as Array<{
        name: string;
        slug: string;
      }>;
      const second = listed.find(({ slug }) => slug.startsWith('second-'));
      const first = listed.find((workspace) => workspace !== second);
      if (!first || !second) throw new Error('two workspaces expected');
      pullToRefresh();
      await waitForText(first.slug);
      keep('bar');
      await tap(switchText);
      await waitForText(closeLabel);
      keep('switcher');
      // A row only selects; the button below the list switches.
      await tap(fullName(workspaceName, second.slug));
      await tap(switchToText(fullName(workspaceName, second.slug)));
      // A drag down from the bar pulls to refresh and switches nothing; a swipe left on it shows the next workspace.
      const shown = await placeOf(barName(fullName(workspaceName, second.slug)));
      keep('switched');
      shell(`input swipe ${shown.x} ${shown.y} ${shown.x + 20} ${shown.y + 700} 400`);
      const pulled = await placeOf(barName(fullName(workspaceName, second.slug)));
      shell(`input swipe ${pulled.x} ${pulled.y} ${pulled.x - 400} ${pulled.y + 10} 300`);
      await placeOf(barName(fullName(workspaceName, first.slug)));
      keep('swiped');
    }),
    setupTimeout,
  );

  it(
    'scroll-frames: reports the frame timing of a scripted scroll through a long workspace list, report-only',
    step({ needs: 'workspace' }, async ({ server, signIn }) => {
      for (let index = 1; index <= 40; index++)
        await makeWorkspace(server.url, `Scroll workspace ${index}`, 'scroll', signIn);
      pullToRefresh();
      await waitForText(workspaceName);
      await tap(switchText);
      await waitForText(closeLabel);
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
      await waitForText(workspaceName);
    }),
    setupTimeout,
  );

  it(
    'failed-refresh: shows the date with one refresh after a failed refresh, keeping the agents (SC-007)',
    step({ needs: 'workspace' }, async ({ server }) => {
      await server.stopDatabase();
      pullToRefresh();
      // One date and one refresh on the workspace screen; the list's own failure is on the switcher.
      await waitForText(refreshLabel);
      await waitForText(workspaceName);
      const tree = await readTree();
      // The button carries its name once; its label inside is a text node of the same control.
      expect(tree.match(new RegExp(`content-desc="${refreshAgentsName}"`, 'g'))).toHaveLength(1);
      expect(tree).not.toContain('content-desc="Try again"');
      keep('agents-stale');
      await tap(switchText);
      await waitForText(staleListTitle);
      keep('switcher-failure');
    }),
    stepTimeout,
  );
});
