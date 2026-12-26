/** @module-tag e2e */
// Where Android draws an agent's status, effort and chips, which the renderer of the screen tests does not lay out:
// beside a name and a model too long for the row, and on the agent's page. What each says is checked on the host, in
// `test/mobile/agent-detail.test.tsx`.
import { describe, expect, it } from 'vitest';
import { agentsTitle } from '../../src/app/agents/messages';
import { teamTitle } from '../../src/app/team/messages';
import { noWorkspace } from '../../src/app/workspace/messages';
import { makeWorkspace, post } from '../bounds/server';
import { boundsOf, keep, readTree, shell, tap, tapTile, waitForText } from './screen';
import { selfHosted, setupTimeout } from './self-hosted';

const name = 'Release notes and changelog coordinator for mobile';
const model = 'claude-opus-5-6-with-a-very-long-deployment-name-for-truncation';
const tool = 'Claude';
const skills = [
  'Code review',
  'Database migrations and rollbacks',
  'Release notes',
  'Accessibility checks',
];

/** The left and right edges of `text` on the screen, in pixels. */
const edgesOf = async (text: string) => {
  const [left = 0, , right = 0] = (await boundsOf(text)).match(/\d+/g)?.map(Number) ?? [];
  return { left, right };
};
/** The edges of the last `text` on the screen: a row's status, as the heading of its group can say the same. */
const lastEdgesOf = async (text: string) => {
  const bounds = [...(await readTree()).matchAll(/ text="([^"]*)"[^>]* bounds="([^"]*)"/g)]
    .filter(([, shown]) => shown === text)
    .at(-1)?.[2];
  const [left = 0, , right = 0] = bounds?.match(/\d+/g)?.map(Number) ?? [];
  return { left, right };
};
const widthOf = ({ left, right }: { left: number; right: number }) => right - left;
const screenWidth = () => Number(/(\d+)x\d+/.exec(shell('wm size'))?.[1]);

describe('the layout of an agent', { tags: 'functional' }, () => {
  const step = selfHosted();
  let toolWidth = 0;

  it(
    'agent-row-layout: keeps the status and the effort whole beside a long name and a long model',
    step({ needs: 'signed-in' }, async ({ server, signIn }) => {
      const workspace = await makeWorkspace(server.url, 'Acme Mobile', 'device', signIn);
      const send = (path: string, body: object) =>
        post(server.url, path, body, signIn, { 'x-workspace-id': workspace });
      const { runtimes } = await send('/api/daemon/register', {
        workspace_id: workspace,
        daemon_id: 'layout',
        device_name: 'layout',
        runtimes: [{ name: `${tool} (layout)`, type: 'claude', status: 'online' }],
      });
      const [runtime] = runtimes as Array<{ id: string }>;
      const skillIds: Array<unknown> = [];
      for (const skill of skills)
        skillIds.push(
          (await send('/api/skills', { name: skill, description: skill, content: skill })).id,
        );
      await send('/api/agents', {
        name,
        model,
        thinking_level: 'medium',
        visibility: 'workspace',
        runtime_id: runtime?.id,
        skill_ids: skillIds,
      });
      await tap(noWorkspace.checkAgain);
      await waitForText('Acme Mobile');
      await tap(teamTitle);
      await tapTile(agentsTitle);
      await waitForText(name);
      keep('agent-row');

      const status = await lastEdgesOf('Idle');
      expect(status.left).toBeGreaterThanOrEqual((await edgesOf(name)).right);
      expect(status.right).toBeLessThan(screenWidth());
      const effort = await edgesOf('Medium');
      expect(effort.left).toBeGreaterThanOrEqual((await edgesOf(model)).right);
      expect(effort.right).toBeLessThan(screenWidth());
      // The tool's name is short, so the long model leaves it whole: as wide as on the agent's page.
      toolWidth = widthOf(await edgesOf(tool));
    }),
    setupTimeout,
  );

  it(
    'agent-chips-layout: keeps every chip of the page inside the screen',
    step(async () => {
      await tap(name);
      await waitForText('Medium effort');
      keep('agent-chips');
      expect(toolWidth).toBeCloseTo(widthOf(await edgesOf(tool)), -1);
      for (const text of [tool, model, 'Medium effort'])
        expect((await edgesOf(text)).right, text).toBeLessThan(screenWidth());
      // The skills are below what the agent did and About.
      shell('input swipe 540 1600 540 600 500');
      await waitForText(skills.at(-1) ?? '');
      keep('agent-skills');
      for (const text of skills)
        expect((await edgesOf(text)).right, text).toBeLessThan(screenWidth());
    }),
    setupTimeout,
  );
});
