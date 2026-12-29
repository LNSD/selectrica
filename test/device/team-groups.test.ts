/** @module-tag e2e */
// Whether Team fits a small phone, and where a list lands when it opens one at a group. The renderer of the screen
// tests measures neither.
import { afterAll, expect, it } from 'vitest';
import { agentsTitle } from '../../src/app/agents/messages';
import { groupTitle } from '../../src/app/agents/work-messages';
import { runtimesTitle } from '../../src/app/computers/messages';
import { teamTitle } from '../../src/app/team/messages';
import { get, post } from '../bounds/server';
import {
  barTopIn,
  boundsOf,
  keep,
  launch,
  readTree,
  shell,
  tap,
  tapTile,
  waitForText,
} from './screen';
import { selfHosted, setupTimeout } from './self-hosted';

const step = selfHosted();
/** A phone of 360 by 800 units, in pixels. */
const phone = { width: 1080, height: 2400, density: 480 };

// Runs before the hook of `selfHosted`, so the emulator is still there.
afterAll(() => {
  shell('wm size reset; wm density reset');
});

const cornersOf = (bounds = '') => (bounds.match(/\d+/g) ?? []).map(Number);
/** How far under the words of the screen's `title` it draws `text`, in the units of the layout. */
const underTheTitle = async (title: string, text: string) => {
  const [, , , titleEnd = 0] = cornersOf(await boundsOf(title));
  const [, top = 0] = cornersOf(await boundsOf(text));
  const density = Number(/(\d+)\s*$/.exec(shell('wm density'))?.[1]);
  return ((top - titleEnd) * 160) / density;
};

it(
  'team-groups: fits the fullest summary on a small phone, and opens each list at the group it does not all show',
  step({ needs: 'workspace' }, async ({ server, signIn }) => {
    shell(`wm size ${phone.width}x${phone.height}; wm density ${phone.density}`);
    const [workspace] = (await get(server.url, '/api/workspaces', signIn)) as Array<{ id: string }>;
    const send = (path: string, body: object = {}) =>
      post(server.url, path, body, signIn, { 'x-workspace-id': workspace?.id ?? '' });
    const register = async (host: string) => {
      const { runtimes } = await send('/api/daemon/register', {
        workspace_id: workspace?.id,
        daemon_id: host,
        device_name: host,
        runtimes: [{ name: `Claude (${host})`, type: 'claude', status: 'online' }],
      });
      return (runtimes as Array<{ id: string }>)[0]?.id ?? '';
    };
    const agent = async (name: string, runtime: string) =>
      (await send('/api/agents', { name, runtime_id: runtime, visibility: 'workspace' })).id;
    const assign = async (name: string, runtime: string) => {
      const id = await agent(name, runtime);
      await send('/api/issues', {
        title: `Work for ${name}`,
        assignee_type: 'agent',
        assignee_id: id,
        status: 'todo',
      });
    };
    // Online and first in the list, so the first that is offline starts below it.
    const online = await register('Alpha');
    const offline: Array<string> = [];
    for (const host of ['Victor', 'Whiskey', 'Yankee', 'Zulu']) offline.push(await register(host));
    for (const name of ['Ann', 'Ben', 'Cas', 'Dee']) await assign(name, offline[0] ?? '');
    for (const name of ['Eve', 'Fay', 'Gus', 'Hal', 'Ida']) {
      await assign(name, online);
      const { task } = await send(`/api/daemon/runtimes/${online}/tasks/claim`);
      await send(`/api/daemon/tasks/${(task as { id: string }).id}/start`);
    }
    // What follows a group lets the list scroll far enough to bring the group up to the title.
    for (const name of ['Joe', 'Kim', 'Lee', 'Max', 'Ned']) await agent(name, online);
    await send('/api/daemon/deregister', { runtime_ids: offline });
    // The new density restarted the screens, which can miss a change made before they are connected again.
    launch();
    await tapTile(teamTitle);

    await waitForText('4 need attention · 4 computers offline');
    await waitForText('Victor');
    keep('team-at-its-fullest');
    // The last words of the fullest summary, before anything scrolled. The bar of the places hides what is under it.
    const tree = await readTree();
    const [, , , wordsEnd = phone.height] = cornersOf(
      /text="[^"]*4 agents cannot start"[^>]* bounds="([^"]*)"/.exec(tree)?.[1],
    );
    expect(wordsEnd).toBeLessThanOrEqual(barTopIn(tree));

    await tap(`All 5, ${groupTitle.working}`);
    await waitForText('Hal');
    keep('agents-at-working');
    await expect.poll(() => underTheTitle(agentsTitle, groupTitle.working)).toBeLessThan(60);

    shell('input keyevent KEYCODE_BACK');
    await tap('All 4, Computers offline');
    await waitForText('Whiskey');
    keep('runtimes-at-offline');
    // The name stands in the padding of its card.
    await expect.poll(() => underTheTitle(runtimesTitle, 'Victor')).toBeLessThan(120);
  }),
  setupTimeout,
);
