/** @module-tag integration */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, userEvent, within } from '@testing-library/react-native';
import { Linking, StyleSheet } from 'react-native';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { dateDelay } from '../../src/app/request-state/list-view';
import { json } from '../../src/client/test-transport';
import { defaultAppearance } from '../../src/services/appearance';
import { controlledPhone } from './controlled-phone';
import {
  openFromMenu,
  press,
  record,
  routes,
  scrollerOf,
  scrollsSideways,
  textsInFront,
} from './helpers';
import { navigation } from './render-app';
import { signedIn } from './signed-in';

// The content, files and version of a skill, on its page and on those of its files.

const phone = controlledPhone(new Date(2026, 11, 21, 9, 41));
const path = '/api/skills/id-commit';
const versions = `${path}/versions`;

const listed = {
  id: 'id-commit',
  name: 'commit',
  description: 'Write commit messages.',
  config: { origin: { type: 'github' } },
  updated_at: new Date(2026, 11, 18, 10).toISOString(),
};
const guide = {
  path: 'references/guide.md',
  content: '# The guide\nThen [run it](../scripts/run.sh).',
};
const script = { path: 'scripts/run.sh', content: '#!/bin/sh\n\techo "**not bold**"' };
const content = `---
name: commit
secret-front: matter
---
# How to commit
Say **why**, in *few* words, with \`git commit\`. Read [the guide](references/guide.md) first.

- One change
  - And its test

\`\`\`sh
git commit --message "a line that is far wider than any phone is"
\`\`\`

![a picture](https://tracker.test/pixel.png)
<script>alert(1)</script>
See [the site](https://site.test/) or [a call](tel:123).
`;

const serve = (skill: object) => phone.answer(path, () => json(200, skill));
const back = () => act(async () => navigation.goBack());
const heading = (name: string | RegExp) => screen.queryByRole('heading', { name });
const inOrder = (...texts: ReadonlyArray<string>) => {
  const shown = textsInFront();
  const places = texts.map((text) => shown.indexOf(text));
  expect(places).not.toContain(-1);
  expect(places).toEqual([...places].sort((a, b) => a - b));
};
const notSaved =
  'The content and files of this skill are not saved on this phone. They load when the connection is back.';

const openList = async () => {
  await phone.start('/workspace/team');
  await phone.pass('1 second');
  await openFromMenu(/^Skills/);
};
const opened = async () => {
  await openList();
  await press(/^commit/);
  await phone.pass('1 second');
};

beforeEach(async () => {
  await signedIn();
  phone.answer('/api/workspaces', () => json(200, [{ id: 'a', name: 'Acme', slug: 'acme' }]));
  phone.answer('/api/skills', () => json(200, [listed]));
  phone.answer('/api/agents', () =>
    json(200, [
      {
        id: 'id-Builder',
        name: 'Builder',
        status: 'idle',
        runtime_bound: true,
        skills: [{ id: 'id-commit', name: 'commit', enabled: true }],
      },
    ]),
  );
  serve({ content, files: [guide, script] });
  phone.answer(versions, () => json(200, [{ version: 3 }, { version: 2 }]));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await phone.reset();
});

describe('what a skill says, on its page', () => {
  test('comes last and whole, after its files, with nothing to change', async () => {
    await opened();
    expect(heading('commit, Skill, 1 agent, 2 files')).toBeOnTheScreen();
    inOrder(
      'Skill · 1 agent · 2 files',
      'Imported from GitHub',
      'Version 3',
      'Write commit messages.',
      'Used by',
      'Files',
      guide.path,
      script.path,
      'How to commit',
      'And its test',
    );
    expect(
      screen
        .getAllByRole('button')
        .map(({ props }) => props.accessibilityLabel)
        .filter((name) => !/^Back/.test(name ?? '')),
    ).toEqual([expect.stringMatching(/^Builder/), guide.path, script.path]);
  });

  test('is drawn as Markdown, with its front matter left out and nothing that runs, loads or leaves', async () => {
    const left = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await opened();
    expect(heading('How to commit')).toBeOnTheScreen();
    expect(screen.queryByText(/secret-front/)).not.toBeOnTheScreen();
    expect(screen.queryByText(/\*\*|```/)).not.toBeOnTheScreen();
    expect(screen.getByText('few')).toHaveStyle({ fontStyle: 'italic' });
    const code = screen.getByText(/^git commit --message/);
    expect(scrollsSideways(code)).toBe(true);
    expect(screen.queryAllByRole('image')).toEqual([]);
    for (const written of [/tracker\.test/, /<script>/, /site\.test/, /tel:123/])
      await userEvent.press(screen.getByText(written));
    expect(screen.getAllByRole('link').map(({ props }) => props.children)).toHaveLength(1);
    expect(left).not.toHaveBeenCalled();
  });

  test.each([
    ['inter', { fontFamily: 'Inter-SemiBold' }],
    ['system', { fontWeight: '600' }],
  ] as const)('has bold words heavier than the rest in the %s font', async (font, face) => {
    await AsyncStorage.setItem('settings/appearance', record({ ...defaultAppearance, font }));
    await opened();
    expect(StyleSheet.flatten(screen.getByText('why').props.style)).toMatchObject(face);
  });

  test('has no Files heading without files, and says when nothing is written', async () => {
    serve({ content: '---\nname: commit\n---\n', files: [] });
    await opened();
    expect(heading('commit, Skill, 1 agent')).toBeOnTheScreen();
    expect(screen.queryByText('Files')).not.toBeOnTheScreen();
    expect(screen.getByText('Nothing is written here.')).toBeOnTheScreen();
  });

  test('waits under what the list says, and the version comes by itself', async () => {
    const text = phone.hold(path);
    const version = phone.hold(versions);
    await opened();
    expect(heading('commit, Skill, 1 agent')).toBeOnTheScreen();
    inOrder('Write commit messages.', 'Used by', 'Content', 'Loading…');
    expect(screen.queryByText(/^Version/)).not.toBeOnTheScreen();

    await text.release(() => json(200, { content, files: [] }));
    await phone.pass('1 second');
    expect(screen.queryByText('Loading…')).not.toBeOnTheScreen();
    expect(heading('How to commit')).toBeOnTheScreen();
    expect(screen.queryByText(/^Version/)).not.toBeOnTheScreen();

    // A change made meanwhile does not wait for it.
    serve({ content: '# Another way', files: [] });
    await phone.event('skill:updated');
    await phone.pass('5 seconds');
    expect(heading('Another way')).toBeOnTheScreen();

    await version.release(() => json(200, [{ version: 3 }]));
    await phone.pass('1 second');
    inOrder('Imported from GitHub', 'Version 3', 'Another way');
  });

  test.each([
    ['none', 200, []],
    ['one that cannot be read', 200, [{ version: 'three' }]],
    ['a refusal', 500, {}],
  ])('has no version and no error with %s', async (_, status, reply) => {
    phone.answer(versions, () => json(status, reply));
    await opened();
    expect(screen.queryByText(/^Version/)).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeOnTheScreen();
    expect(heading('How to commit')).toBeOnTheScreen();
  });

  test('follows a change made elsewhere', async () => {
    await opened();
    serve({ content: '# Another way', files: [guide] });
    phone.answer(versions, () => json(200, [{ version: 4 }]));
    await phone.event('skill:updated');
    await phone.pass('1 second');
    expect(heading('commit, Skill, 1 agent, 1 file')).toBeOnTheScreen();
    inOrder('Version 4', 'Another way');
    expect(heading('How to commit')).not.toBeOnTheScreen();
  });

  test('lays out only the start of 1 MiB, in a moment', async () => {
    serve({ content: '# Part\nSome *words* in a line.\n\n'.repeat(2 ** 15), files: [] });
    await openList();
    const start = performance.now();
    await press(/^commit/);
    await phone.pass('1 second');
    expect(performance.now() - start).toBeLessThan(5000);
    expect(screen.getAllByText('Part').length).toBeLessThan(100);
  });
});

describe('a file of a skill', () => {
  test('opens on its own page, drawn by what it is, and Back returns to the skill', async () => {
    await opened();
    await press(guide.path);
    expect(heading(`${guide.path}, In commit`)).toBeOnTheScreen();
    expect(heading('The guide')).toBeOnTheScreen();
    await back();
    expect(routes()).toEqual(['Places:Skills', 'Skill']);

    await press(script.path);
    const code = screen.getByText('#!/bin/sh\n    echo "**not bold**"');
    expect(scrollsSideways(code)).toBe(true);
    await back();
    expect(heading('How to commit')).toBeOnTheScreen();
  });

  test('shows the block of names at its top as it was written', async () => {
    const agent = {
      path: 'agents/a.md',
      content: '---\nname: reviewer\nmodel: fast\n---\n# The agent',
    };
    serve({ content, files: [agent] });
    await opened();
    await press(agent.path);
    const names = screen.getByText('name: reviewer\nmodel: fast');
    expect(names).toBeOnTheScreen();
    // As code. `getByText` reads a line break as a space, so a heading that ran the lines together has this text too.
    expect(scrollsSideways(names)).toBe(true);
  });

  test('leaves the skill under it as it was, so Back returns to the same place', async () => {
    const { default: commands } = await vi.importActual<{
      default: { scrollTo: (...args: ReadonlyArray<unknown>) => void };
    }>('react-native/Libraries/Components/ScrollView/ScrollViewCommands');
    await opened();
    const page = scrollerOf(screen.getByText('How to commit'));
    await fireEvent(page, 'scroll', {
      nativeEvent: {
        contentOffset: { x: 0, y: 300 },
        contentSize: { width: 360, height: 2000 },
        layoutMeasurement: { width: 360, height: 700 },
      },
    });
    const scrollTo = vi.spyOn(commands, 'scrollTo').mockImplementation(() => {});

    await press(guide.path);
    // A page that loses its rows while covered is too short to stay scrolled.
    expect(screen.getByText('How to commit', { includeHiddenElements: true })).toBeTruthy();
    await back();
    await phone.pass('1 second');

    // Not `toBe(page)`, whose message on a failure cannot print a view.
    expect(scrollerOf(screen.getByText('How to commit')) === page).toBe(true);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  test('is as wide as its longest line, so none wraps', async () => {
    serve({ content, files: [{ path: 'wide.sh', content: `short\n${'x'.repeat(300)}` }] });
    await opened();
    await press('wide.sh');
    const { width } = StyleSheet.flatten(scrollerOf(screen.getByText(/^short/)).props.style);
    // A character of the code face takes at least 0.6 of its size, which is 13.
    expect(width).toBeGreaterThan(300 * 0.6 * 13);
  });

  test('opens from a link in the content and in another file, each over the last', async () => {
    await opened();
    const sent = phone.sent().length;
    await userEvent.press(screen.getByRole('link', { name: 'the guide' }));
    expect(navigation.getCurrentRoute()?.params).toEqual({ skill: 'id-commit', file: guide.path });
    await userEvent.press(screen.getByRole('link', { name: 'run it' }));
    expect(navigation.getCurrentRoute()?.params).toEqual({ skill: 'id-commit', file: script.path });
    await back();
    expect(heading('The guide')).toBeOnTheScreen();
    await back();
    expect(heading('How to commit')).toBeOnTheScreen();
    expect(phone.sent()).toHaveLength(sent);
  });

  test('says when the skill no longer has it, with the way back', async () => {
    await opened();
    await press(guide.path);
    serve({ content, files: [script] });
    await phone.event('skill:updated');
    await phone.pass('1 second');
    expect(screen.getByText('This file is no longer in the skill.')).toBeOnTheScreen();
    await press('Back to the skill');
    expect(routes()).toEqual(['Places:Skills', 'Skill']);
    expect(heading('commit, Skill, 1 agent, 1 file')).toBeOnTheScreen();
  });

  test('of 1 MiB lays out only its start', async () => {
    serve({ content, files: [{ path: 'big.txt', content: 'some words\n'.repeat(95_000) }] });
    await opened();
    await press('big.txt');
    const lines = screen
      .getAllByText(/some words/)
      .flatMap(({ children }) => String(children).split('\n'));
    expect(lines.length).toBeLessThan(2000);
  });
});

describe('the part that holds the text of a skill', () => {
  const title = () => screen.queryByRole('heading', { name: 'Content' });
  const divider = () => screen.queryByTestId('content divider');

  test('has a divider in place of a title over a text with a heading of its own', async () => {
    await opened();
    expect(title()).not.toBeOnTheScreen();
    expect(divider()).toBeOnTheScreen();
  });

  test('keeps its title over a text with no heading', async () => {
    serve({ content: 'Only a line.', files: [] });
    await opened();
    expect(title()).toBeOnTheScreen();
    expect(divider()).not.toBeOnTheScreen();
  });
});

describe('a skill read before, with no network', () => {
  test('opens whole after a restart, with its version and files, under its date', async () => {
    await opened();
    await phone.disconnect();
    await phone.restart({ at: '/workspace/skills' });
    await press(/^commit/);
    expect(heading('commit, Skill, 1 agent, 2 files')).toBeOnTheScreen();
    inOrder('Version 3', 'Files', 'How to commit', 'And its test');
    await phone.pass(dateDelay);
    expect(screen.getByText(/^Saved \d\d:/)).toBeOnTheScreen();
    expect(screen.queryByText(notSaved)).not.toBeOnTheScreen();
    await press(guide.path);
    expect(heading('The guide')).toBeOnTheScreen();
  });

  test('dates a file by when it was loaded', async () => {
    await opened();
    await phone.disconnect();
    // An hour on, in one step: its timers have no part in this.
    vi.setSystemTime(Date.now() + 3_600_000);
    await phone.restart({ at: '/workspace/skills' });
    await press(/^commit/);
    await press(guide.path);
    await phone.pass(dateDelay);
    expect(heading(`${guide.path}, In commit`)).toBeOnTheScreen();
    expect(screen.getByText(/^Saved 09:41/)).toBeOnTheScreen();
  });

  test('says when it was never read, works above that, and loads once the connection is back', async () => {
    await openList();
    await phone.disconnect();
    await phone.restart({ at: '/workspace/skills' });
    await press(/^commit/);
    await phone.pass(dateDelay);
    inOrder('Write commit messages.', 'Used by', 'Content', notSaved);
    expect(screen.getByRole('button', { name: /^Builder/ })).toBeOnTheScreen();

    phone.reconnect();
    await phone.pass('2 minutes');
    expect(heading('How to commit')).toBeOnTheScreen();
    expect(screen.queryByText(notSaved)).not.toBeOnTheScreen();
  });

  test('says of a file too long to keep that it is not on the phone, and opens the rest', async () => {
    const long = { path: 'long.txt', content: 'x'.repeat(1.6 * 2 ** 20) };
    serve({ content, files: [long] });
    await opened();
    await phone.disconnect();
    await phone.restart({ at: '/workspace/skills' });
    await press(/^commit/);
    await phone.pass(dateDelay);
    expect(heading('How to commit')).toBeOnTheScreen();
    await press(long.path);
    expect(
      screen.getByText(
        'This file is not saved on this phone. It loads when the connection is back.',
      ),
    ).toBeOnTheScreen();
  });
});

describe('a skill whose content cannot be loaded', () => {
  test('says why in its place, keeps the rest, and loads on Try again', async () => {
    phone.answer(path, () => json(429, {}));
    await opened();
    await phone.pass('10 seconds');
    inOrder('Used by', 'Content', 'The content could not be loaded.', 'Try again');
    expect(screen.getByText(/^The server refused: too many requests/)).toBeOnTheScreen();
    expect(heading('commit, Skill, 1 agent')).toBeOnTheScreen();
    expect(screen.queryByText('Loading…')).not.toBeOnTheScreen();

    serve({ content, files: [] });
    await phone.pass('5 seconds');
    await press('Try again');
    await phone.pass('1 second');
    expect(heading('How to commit')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeOnTheScreen();
  });

  test('keeps what it showed when a later load fails', async () => {
    await opened();
    phone.answer(path, () => json(429, {}));
    await phone.event('skill:updated');
    await phone.pass('1 second');
    expect(heading('How to commit')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  });

  test.each([
    ['gone', 404, { error: 'skill not found' }],
    ['refused', 403, { error: 'not allowed' }],
  ])('is no longer available once the server says it is %s', async (_, status, reply) => {
    await opened();
    phone.answer(path, () => json(status, reply));
    await phone.event('skill:updated');
    await phone.pass('1 second');
    expect(screen.getByText('This skill is no longer available to you.')).toBeOnTheScreen();
    expect(heading('How to commit')).not.toBeOnTheScreen();
    await press('Back to skills');
    expect(within(screen.getByTestId('skill commit')).getByText('commit')).toBeOnTheScreen();
  });
});
