/** @module-tag integration */
import { act, screen, userEvent, within } from '@testing-library/react-native';
import { useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Waiting } from '../../src/design/busy';
import { Button } from '../../src/design/button';
import { History, type HistoryEntry } from '../../src/design/history';
import { Icon } from '../../src/design/icon';
import { CircleMinus } from '../../src/design/icons';
import { MenuSection, MenuTile } from '../../src/design/menu-tile';
import { colorsOf } from '../../src/design/palette';
import { messageKind } from '../../src/design/status';
import { Text } from '../../src/design/text';
import { renderApp } from './render-app';

// The busy button of adr-016 decisions 6 and 13, which every action of the journey uses.

const SendCode = ({ onSend }: { readonly onSend: () => void }) => {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      kind="primary"
      label="Send code"
      taskText="Sending code"
      busy={busy}
      onPress={() => {
        onSend();
        setBusy(true);
      }}
    />
  );
};

const renderSendCode = (onSend: () => void) =>
  renderApp({
    initialUrl: '/fixtures/send',
    routes: { 'fixtures/send': () => <SendCode onSend={onSend} /> },
  });

describe('a busy button', () => {
  test('keeps its label until the short delay, then shows its task text', async () => {
    //* Given
    await renderSendCode(() => {});
    await userEvent.press(screen.getByRole('button', { name: 'Send code' }));

    //* When
    await act(() => vi.advanceTimersByTimeAsync(900));
    const early = screen.getByRole('button', { name: 'Send code' });
    await act(() => vi.advanceTimersByTimeAsync(200));

    //* Then
    expect(early).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sending code' })).toBeOnTheScreen();
  });

  test('ignores a second tap', async () => {
    //* Given
    const onSend = vi.fn();
    await renderSendCode(onSend);
    await userEvent.press(screen.getByRole('button', { name: 'Send code' }));

    //* When
    await userEvent.press(screen.getByRole('button', { name: 'Send code' }));

    //* Then
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});

describe('the busy ring', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const renderWaiting = () =>
    renderApp({
      initialUrl: '/fixtures/waiting',
      routes: { 'fixtures/waiting': () => <Waiting mode="area" text="Loading agents" /> },
    });

  test('turns while a person waits', async () => {
    //* Given
    const loop = vi.spyOn(Animated, 'loop');

    //* When
    await renderWaiting();

    //* Then
    expect(loop).toHaveBeenCalledTimes(1);
  });

  test('stands still when the device journey asks for it', async () => {
    //* Given
    vi.stubEnv('EXPO_PUBLIC_STILL_BUSY_RING', '1');
    const loop = vi.spyOn(Animated, 'loop');

    //* When
    await renderWaiting();

    //* Then
    expect(loop).not.toHaveBeenCalled();
  });

  test('turns in a release build whatever the flag', async () => {
    //* Given
    vi.stubGlobal('__DEV__', false);
    vi.stubEnv('EXPO_PUBLIC_STILL_BUSY_RING', '1');
    const loop = vi.spyOn(Animated, 'loop');

    //* When
    await renderWaiting();

    //* Then
    expect(loop).toHaveBeenCalledTimes(1);
  });
});

describe('the history', () => {
  const entry = (id: string): HistoryEntry => ({
    id,
    kind: 'done',
    short: 'Completed',
    title: `Entry ${id}`,
  });
  const renderHistory = (entries: ReadonlyArray<HistoryEntry>, onMore = () => {}) =>
    renderApp({
      initialUrl: '/fixtures/history',
      routes: {
        'fixtures/history': () => (
          <History entries={entries} action={{ label: 'Show more', onPress: onMore }} />
        ),
      },
    });

  type Drawn = ReturnType<typeof screen.getByTestId>;

  /** Every outline drawn inside `drawn`, as its shape and its colour. */
  const outlines = (drawn: Drawn): ReadonlyArray<string> => [
    ...(drawn.props.stroke === undefined
      ? []
      : [`${drawn.type} ${drawn.props.d ?? ''} ${drawn.props.stroke}`]),
    ...drawn.children.flatMap((child) => (typeof child === 'string' ? [] : outlines(child))),
  ];

  /** The titles in the smallest part of the screen that holds both `drawn` and a title: those of its own row. */
  const titlesBeside = (drawn: Drawn): ReadonlyArray<string> => {
    const titles = within(drawn).queryAllByText(/^Entry/);
    if (titles.length > 0) return titles.map((title) => String(title.props.children));
    return drawn.parent === null ? [] : titlesBeside(drawn.parent);
  };

  test.each([
    { kind: 'done', mark: messageKind.success },
    { kind: 'notice', mark: messageKind.notice },
    { kind: 'warning', mark: messageKind.warning },
    { kind: 'error', mark: messageKind.error },
    { kind: 'neutral', mark: { icon: CircleMinus, color: 'offline' } },
  ] as const)(
    'marks an entry that is $kind with its own symbol and colour',
    async ({ kind, mark }) => {
      //* When
      await renderApp({
        initialUrl: '/fixtures/marks',
        routes: {
          'fixtures/marks': () => (
            <>
              <View testID="expected">
                <Icon size={20} {...mark} />
              </View>
              <View testID="drawn">
                <History entries={[{ ...entry('1'), kind }]} />
              </View>
            </>
          ),
        },
      });

      //* Then
      const expected = outlines(screen.getByTestId('expected'));
      expect(expected).not.toEqual([]);
      expect(outlines(screen.getByTestId('drawn'))).toEqual(expected);
    },
  );

  test.each([
    { ids: ['1'], from: [] },
    { ids: ['1', '2', '3'], from: [['Entry 1'], ['Entry 2']] },
  ])('leads a line on from every mark of $ids but the last', async ({ ids, from }) => {
    await renderHistory(ids.map(entry));

    expect(screen.getByText(`Entry ${ids.at(-1)}`)).toBeOnTheScreen();
    expect(screen.queryAllByTestId('history line').map(titlesBeside)).toEqual(from);
  });

  test('draws the line in a colour that is measured on every surface', async () => {
    await renderHistory([entry('1'), entry('2')]);

    expect(StyleSheet.flatten(screen.getByTestId('history line').props.style)).toMatchObject({
      backgroundColor: colorsOf('L').controlOutline,
    });
  });

  // No host test lays out text, so this reads the styles that let the line grow with its row.
  test('draws the line from its mark to the next one, however tall the row is', async () => {
    const title = 'Entry with a title that is far too long to fit on one line of a phone';
    await renderHistory([{ ...entry('1'), title, detail: 'Why' }, entry('2'), entry('3')]);

    const lines = screen.getAllByTestId('history line');
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      const column = line.parent;
      const row = column?.parent;
      const rowStyle = StyleSheet.flatten(row?.props.style);
      expect(StyleSheet.flatten(column?.props.style).alignSelf ?? 'stretch').toBe('stretch');
      expect(rowStyle.alignItems ?? 'stretch').toBe('stretch');

      const { top, bottom } = StyleSheet.flatten(line.props.style);
      const listStyle = StyleSheet.flatten(row?.parent?.props.style);
      const between =
        (rowStyle.marginBottom ?? 0) + (rowStyle.paddingBottom ?? 0) + (listStyle?.gap ?? 0);
      expect(top).toBeLessThanOrEqual(20);
      expect(-bottom).toBeGreaterThanOrEqual(between);
    }
  });

  test('shows the short line, and the title with no limit to its lines', async () => {
    const title = 'Entry with a title that is far too long to fit on one line of a phone';
    await renderHistory([{ ...entry('1'), short: 'APP-26 · Failed', title }]);

    expect(screen.getByText('APP-26 · Failed')).toBeOnTheScreen();
    expect(screen.getByText(title).props.numberOfLines ?? 0).toBe(0);
  });

  test('shows the words at the right and the detail of an entry that has them', async () => {
    await renderHistory([{ ...entry('1'), aside: '2 h ago', detail: 'The runtime went offline' }]);

    expect(screen.getByText('2 h ago')).toBeOnTheScreen();
    expect(screen.getByText('The runtime went offline')).toBeOnTheScreen();
  });

  test('runs its action', async () => {
    //* Given
    const onMore = vi.fn();
    await renderHistory([entry('1')], onMore);

    //* When
    await userEvent.press(screen.getByRole('button', { name: 'Show more' }));

    //* Then
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  test('draws nothing for an empty list, not even its action', async () => {
    await renderHistory([]);

    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeOnTheScreen();
  });
});

const tile = (title: string) => (
  <MenuTile symbol="agents" title={title} state={{ parts: ['5 agents'] }} onPress={() => {}} />
);
const PairedSection = () => (
  <MenuSection title="Resources" width={328}>
    {tile('First')}
    {tile('Second')}
  </MenuSection>
);

describe('a menu section', () => {
  test('pairs two tiles under its heading, each with room for two lines of state', async () => {
    await renderApp({
      initialUrl: '/fixtures/section',
      routes: { 'fixtures/section': PairedSection },
    });

    expect(screen.getByRole('heading', { name: 'Resources' })).toBeOnTheScreen();
    for (const title of ['First', 'Second']) {
      const button = screen.getByRole('button', { name: `${title}, 5 agents` });
      expect(StyleSheet.flatten(button.props.style).width).toBe('40%');
      const state = within(button).getByText('5 agents').parent?.parent;
      expect(StyleSheet.flatten(state?.props.style).minHeight).toBe(40);
    }
  });

  test('takes at least one tile', () => {
    // @ts-expect-error A title never stands over nothing (adr-016 decision 8b).
    expect(<MenuSection title="Squads" width={328} />).toBeDefined();
  });
});

describe('Text', () => {
  test('draws only in a colour held to a text target', () => {
    // @ts-expect-error A status colour is held only to the non-text target, so it is never text (adr-016 decision 3).
    expect(<Text color="failed">Failed</Text>).toBeDefined();
  });
});
