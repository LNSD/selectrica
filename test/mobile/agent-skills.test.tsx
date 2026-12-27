/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { dateDelay } from '../../src/app/request-state/list-view';
import { json } from '../../src/client/test-transport';
import { textStyles } from '../../src/design/text';
import { controlledPhone } from './controlled-phone';
import { press, record, textsIn } from './helpers';
import { navigation } from './render-app';
import { signedIn } from './signed-in';

const skills = '/api/skills';
const agents = '/api/agents';
const phone = controlledPhone(new Date(2026, 11, 21, 9, 41));
const at = '/workspace/agent/id-Builder';

/** A skill as the server lists it. Its ID is never its name, so one shown for the other is seen. */
const skill = (name: string, description = `What ${name} is for.`) => ({
  id: `id-${name}`,
  workspace_id: 'a',
  name,
  description,
  config: {},
});
const its = (name: string, over: object = {}) => ({
  id: `id-${name}`,
  name,
  enabled: true,
  ...over,
});
const answer = (path: string, list: ReadonlyArray<unknown>) =>
  phone.answer(path, () => json(200, list));
/** The server's Builder has these skills. */
const has = (...list: ReadonlyArray<unknown>) =>
  answer(agents, [
    {
      id: 'id-Builder',
      workspace_id: 'a',
      name: 'Builder',
      status: 'idle',
      runtime_bound: true,
      created_at: '2026-12-03T10:00:00Z',
      skills: list,
      instructions: 'Build it.',
    },
  ]);

const detail = () => screen.getByTestId('agent-detail');
/** Every text of the Skills section, in order, its title aside. */
const section = () => {
  const texts = textsIn(detail());
  return texts.slice(texts.indexOf('Skills') + 1, texts.indexOf('Instructions'));
};
/** What each button of the page is called. */
const buttons = () =>
  within(detail())
    .queryAllByRole('button')
    .map(({ props }) => props.accessibilityLabel as string);
/** The least height of what stands under a skill's name. */
const roomUnder = (name: string) => {
  const under = within(detail()).getByText(name).parent?.children[1];
  if (under === undefined || typeof under === 'string') throw new Error(`nothing under ${name}`);
  return StyleSheet.flatten(under.props.style)?.minHeight;
};
/** How many drawings the page holds: the marks of the agent and of its status, and the chevrons of its skills. */
const drawings = () => detail().queryAll(({ type }) => /svg/i.test(type)).length;
const open = async () => {
  await phone.start(at);
  await phone.pass('1 second');
};
const back = () => act(async () => navigation.goBack());
const many = (count: number) => Array.from({ length: count }, (_, place) => `skill-${place + 1}`);

const restricted = 'Shared with some members only. You cannot open it.';
const gone = "Not in this workspace's skills any more.";
const off = 'Turned off for this agent';

beforeEach(async () => {
  await signedIn();
  answer('/api/workspaces', [{ id: 'a', name: 'Acme', slug: 'acme' }]);
  answer(skills, [skill('commit', 'Write and validate\ncommit messages.'), skill('plan')]);
  has(its('commit'), its('plan'));
});
afterEach(() => phone.reset());

describe('the skills on an agent’s page', () => {
  test('each say what they are for on two lines and open their own page, and Back returns', async () => {
    await open();
    expect(section()).toEqual([
      '2',
      'commit',
      'Write and validate commit messages.',
      'plan',
      'What plan is for.',
    ]);
    expect(
      within(detail()).getByText('Write and validate commit messages.').props.numberOfLines,
    ).toBe(2);
    // Nothing else is offered, so nothing adds, removes or turns off a skill.
    expect(buttons()).toEqual([
      'commit. Write and validate commit messages',
      'plan. What plan is for',
    ]);

    await press(/^plan/);
    expect(navigation.getCurrentRoute()).toMatchObject({
      name: 'Skill',
      params: { skill: 'id-plan' },
    });
    expect(screen.getByRole('heading', { name: 'plan, Skill, 1 agent' })).toBeOnTheScreen();
    await back();
    expect(navigation.getCurrentRoute()?.name).toBe('Agent');
  });

  test('that cannot be opened give the reason and are no buttons', async () => {
    has(its('keys', { restricted: true }), its('old-flow'), its('plan'));
    await open();
    expect(section()).toEqual([
      '3',
      'keys',
      restricted,
      'old-flow',
      gone,
      'plan',
      'What plan is for.',
    ]);
    expect(buttons()).toEqual(['plan. What plan is for']);
  });

  test('have a chevron only where they open', async () => {
    has();
    await open();
    const without = drawings();
    has(its('plan'), its('keys', { restricted: true }), its('old-flow'));
    await phone.event('agent:status');
    await phone.pass('10 seconds');
    expect(section()).toEqual([
      '3',
      'plan',
      'What plan is for.',
      'keys',
      restricted,
      'old-flow',
      gone,
    ]);
    expect(drawings() - without).toBe(1);
  });

  test('that are turned off come last, are counted apart and still open', async () => {
    has(its('commit', { enabled: false }), its('plan'), its('old-flow'));
    await open();
    expect(section()).toEqual([
      '2 on · 1 off',
      'plan',
      'What plan is for.',
      'old-flow',
      gone,
      'commit',
      'Write and validate commit messages.',
      off,
    ]);
    await press(/^commit/);
    expect(navigation.getCurrentRoute()?.params).toEqual({ skill: 'id-commit' });
  });

  test('show all six, with nothing more to ask for', async () => {
    answer(
      skills,
      many(6).map((name) => skill(name)),
    );
    has(...many(6).map((name) => its(name)));
    await open();
    expect(buttons()).toHaveLength(6);
    expect(screen.queryByRole('button', { name: /^Show all/ })).not.toBeOnTheScreen();
  });

  test('over six show five, and the rest once asked, still there after one was opened', async () => {
    answer(
      skills,
      many(7).map((name) => skill(name)),
    );
    has(...many(7).map((name) => its(name)));
    await open();
    expect(section().filter((text) => /^skill-/.test(text))).toEqual(many(5));

    await press('Show all 7 skills');
    expect(section().filter((text) => /^skill-/.test(text))).toEqual(many(7));
    await press(/^skill-7/);
    await back();
    expect(section().filter((text) => /^skill-/.test(text))).toEqual(many(7));
    expect(screen.queryByRole('button', { name: /^Show all/ })).not.toBeOnTheScreen();
  });

  test('show by name alone until their list arrives, then open', async () => {
    const list = phone.hold(skills);
    await phone.start(at);
    await act(() => list.asked);
    await phone.pass('1 second');
    expect(section()).toEqual(['2', 'commit', 'plan']);
    expect(buttons()).toEqual([]);

    await list.release(() => json(200, [skill('commit'), skill('plan', '')]));
    await phone.pass('1 second');
    expect(section()).toEqual(['2', 'commit', 'What commit is for.', 'plan']);
    expect(buttons()).toEqual(['commit. What commit is for', 'plan']);
  });

  test('hold room for two lines before their list arrives, and keep it after', async () => {
    const list = phone.hold(skills);
    await phone.start(at);
    await act(() => list.asked);
    await phone.pass('1 second');
    const before = ['commit', 'plan'].map(roomUnder);
    for (const height of before)
      expect(height).toBeGreaterThanOrEqual(2 * textStyles.subhead.lineHeight);

    await list.release(() => json(200, [skill('commit', 'Short.'), skill('plan', '')]));
    await phone.pass('1 second');
    expect(section()).toEqual(['2', 'commit', 'Short.', 'plan']);
    expect(['commit', 'plan'].map(roomUnder)).toEqual(before);
  });

  test('one just made and given to the agent is not called gone while the skills catch up', async () => {
    await open();
    await phone.pass('10 minutes');
    has(its('commit'), its('new-one'));
    const reload = phone.hold(skills);
    await phone.event('skill:created');
    await phone.event('agent:status');
    for (let second = 0; second < 8; second += 1) {
      await phone.pass('1 second');
      expect(section()).not.toContain(gone);
    }
    expect(section()).toContain('new-one');
    await reload.release(() => json(200, [skill('commit'), skill('new-one')]));
    await phone.pass('1 second');
    expect(section()).toContain('What new-one is for.');
  });

  test('that failed to load again date the page, though the agent has loaded since', async () => {
    await open();
    await phone.pass('10 minutes');
    phone.answer(skills, () => json(500, {}));
    has(its('plan'));
    await phone.event('skill:updated');
    await phone.event('agent:status');
    await phone.pass('10 seconds');
    // The agent did load again: it has one skill now.
    expect(section()).toEqual(['1', 'plan', 'What plan is for.']);
    expect(within(detail()).getByText(/^Updated 09:41/)).toBeOnTheScreen();
  });
});

describe('the skills on an agent’s page with no network', () => {
  test('show and open from what is saved', async () => {
    await open();
    await phone.disconnect();
    await phone.restart({ at });
    await phone.pass(dateDelay);
    expect(buttons()).toHaveLength(2);
    expect(within(detail()).getByText(/^Updated 09:41/)).toBeOnTheScreen();
    await press(/^plan/);
    expect(screen.getByRole('heading', { name: 'plan, Skill, 1 agent' })).toBeOnTheScreen();
  });

  /** Puts the agents back as a build that kept only the names of their skills stored them, and opens with no network. */
  const upgraded = async (keepsSkills: boolean) => {
    await open();
    await phone.disconnect();
    await phone.stop();
    const key = (await AsyncStorage.getAllKeys()).find((stored) => stored.endsWith('/a/agents'));
    if (key === undefined) throw new Error('no agents are stored');
    const { value } = JSON.parse((await AsyncStorage.getItem(key)) ?? '');
    const older = value.agents.map((kept: { skills: ReadonlyArray<{ name: string }> }) => ({
      ...kept,
      skills: kept.skills.map(({ name }) => name),
    }));
    await AsyncStorage.setItem(key, record({ ...value, agents: older }));
    await phone.restart({ keep: (stored) => keepsSkills || !stored.endsWith('/skills'), at });
    await phone.pass(dateDelay);
  };

  test('show by name from an earlier build, none called gone, and open after the next load', async () => {
    has(its('commit'), its('old-flow'));
    await upgraded(false);
    expect(section()).toEqual(['2', 'commit', 'old-flow']);
    expect(buttons()).toEqual([]);

    phone.reconnect();
    await phone.pass('2 minutes');
    expect(section()).toEqual([
      '2',
      'commit',
      'Write and validate commit messages.',
      'old-flow',
      gone,
    ]);
  });

  test('from an earlier build open those the saved skills name, and call none gone', async () => {
    has(its('commit'), its('old-flow'));
    await upgraded(true);
    expect(section()).toEqual(['2', 'commit', 'Write and validate commit messages.', 'old-flow']);
    expect(buttons()).toEqual(['commit. Write and validate commit messages']);
  });
});
