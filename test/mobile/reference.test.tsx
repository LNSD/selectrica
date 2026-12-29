/** @module-tag integration */
import { act, fireEvent, screen, userEvent, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { resetAllMocks, setDimensions } from 'vitest-native/helpers';
import { colorsOf } from '../../src/design/palette';
import type { ReferenceProps } from '../../src/design/reference';
import { renderApp } from './render-app';

// A reference to an issue, a pull request or an agent, on the catalogue, which shows each in every state. Nothing is laid
// out here, so a test says how wide each text is; where an ellipsis falls and how a sentence wraps are device checks.

const renderReferences = () => renderApp({ initialUrl: '/dev/catalogue' });

const link = (name: string) => screen.getByRole('link', { name });

type Drawn = ReturnType<typeof link>;

/** The pill of a reference that is not a link, by its text. */
const pillOf = (text: string) => {
  const pill = screen.getByText(text).parent?.parent;
  if (!pill) throw new Error(`${text} has no pill`);
  return pill;
};

const drawings = (part: Drawn) => part.queryAll(({ type }) => type === 'Svg').length;
const images = (part: Drawn) => part.queryAll(({ type }) => /image/i.test(type));

/** How many marks a reference draws before its text. */
const marksIn = (name: string) => drawings(link(name));

const hidden = { includeHiddenElements: true };

const layOut = (part: Drawn, width: number) =>
  fireEvent(part, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height: 18 } } });

const longTitle = "SEL-369 Read a workspace's runtimes and show each with its state";

/** Gives a title so much room. Its first four letters and an ellipsis need 40. */
const giveTitle = async (reference: Drawn, room: number) => {
  for (const [part, width] of [
    ['reference title', room],
    ['reference title whole', 330],
    ['reference title shortest', 40],
  ] as const)
    await layOut(within(reference).getByTestId(part, hidden), width);
};

/** A finger on a control 80 by 24 at the top left. `userEvent.press` lifts it at once, where it went down. */
const touch = async (
  part: Drawn,
  event: 'responderGrant' | 'responderMove' | 'responderRelease',
  y: number,
) => {
  await fireEvent(part, event, {
    persist: () => {},
    currentTarget: { measure: (tell: (...at: Array<number>) => void) => tell(0, 0, 80, 24, 0, 0) },
    nativeEvent: { pageX: 5, pageY: y, timestamp: Date.now(), touches: [], changedTouches: [] },
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
};

const outlinesIn = (part: Drawn) =>
  part
    .queryAll(({ props }) => StyleSheet.flatten(props.style)?.borderWidth !== undefined)
    .map(({ props }) => {
      const { borderWidth, borderColor } = StyleSheet.flatten(props.style);
      return { borderWidth, borderColor };
    });

afterEach(() => resetAllMocks());

describe('a reference', () => {
  test.each([
    ['SEL-370', 'an issue'],
    ['#236', 'a pull request'],
  ])('reports one tap on %s, %s with an item', async (name) => {
    //* Given
    await renderReferences();
    expect(screen.getByText('Taps: 0, last on nothing')).toBeOnTheScreen();

    //* When
    await userEvent.press(link(name));

    //* Then
    expect(screen.getByText(`Taps: 1, last on ${name}`)).toBeOnTheScreen();
  });

  test.each([
    ['SEL-3700', 'an issue with no item'],
    ['@Scout', 'an agent'],
  ])('reports no tap on %s, %s', async (text) => {
    //* Given
    await renderReferences();

    //* When
    await userEvent.press(screen.getByText(text));

    //* Then
    expect(screen.queryByRole('link', { name: text })).not.toBeOnTheScreen();
    expect(screen.getByText('Taps: 0, last on nothing')).toBeOnTheScreen();
  });

  test('shows a thin outline under a finger, and reports nothing when the finger slides off', async () => {
    //* Given
    await renderReferences();
    const issue = link('SEL-370');
    expect(outlinesIn(issue)).toEqual([]);

    //* When
    await touch(issue, 'responderGrant', 5);

    //* Then
    expect(outlinesIn(issue)).toEqual([
      { borderWidth: 1, borderColor: colorsOf('selectric', 'L').controlOutline },
    ]);
    expect(screen.getByText('Taps: 0, last on nothing')).toBeOnTheScreen();

    //* When
    await touch(issue, 'responderMove', 400);
    await touch(issue, 'responderRelease', 400);

    //* Then
    expect(outlinesIn(issue)).toEqual([]);
    expect(screen.getByText('Taps: 0, last on nothing')).toBeOnTheScreen();
  });

  test('takes no tap for an agent, and no state without one', () => {
    // @ts-expect-error A mention opens nothing.
    const agent: ReferenceProps = { kind: 'agent', name: 'Sage', onPress: () => {} };
    // @ts-expect-error With no item behind it, a pull request has no state.
    const pull: ReferenceProps = { kind: 'pull', number: 234, state: 'open' };
    expect([agent.kind, pull.kind]).toEqual(['agent', 'pull']);
  });

  test('leaves out a title with room for less than four letters, and keeps one with room for them', async () => {
    //* Given
    await renderReferences();
    const [wide, narrow] = screen.getAllByRole('link', { name: longTitle });
    if (wide === undefined || narrow === undefined) throw new Error('two references with a title');

    //* When
    await giveTitle(wide, 40);
    await giveTitle(narrow, 39);

    //* Then
    expect(within(wide).getByTestId('reference title')).toBeOnTheScreen();
    expect(within(narrow).queryByTestId('reference title')).not.toBeOnTheScreen();
    expect(within(narrow).getByText('SEL-369')).toBeOnTheScreen();
  });

  test('shows a title it left out again when the phone is turned', async () => {
    //* Given
    await renderReferences();
    const reference = () => {
      const [first] = screen.getAllByRole('link', { name: longTitle });
      if (first === undefined) throw new Error('a reference with a title');
      return first;
    };
    await giveTitle(reference(), 39);
    expect(within(reference()).queryByTestId('reference title')).not.toBeOnTheScreen();

    //* When
    await act(async () => setDimensions({ width: 914, height: 411, scale: 2, fontScale: 1 }));

    //* Then
    expect(within(reference()).getByTestId('reference title')).toBeOnTheScreen();
  });

  test('draws the number of a pull request at the end of its cut repository', async () => {
    //* Given
    await renderReferences();
    const pull = within(link('multica-ai/multica#237'));
    const repository = pull.getByText('multica-ai/multica');

    //* When
    await layOut(repository, 90);
    await fireEvent(repository, 'textLayout', { nativeEvent: { lines: [{ width: 70 }] } });
    await layOut(pull.getByText('…', hidden), 12);

    //* Then
    expect(pull.getByText('#237')).toHaveStyle({ transform: [{ translateX: -8 }] });
  });

  test('shows an agent by its emoji, its image, or a robot without either', async () => {
    //* Given
    await renderReferences();
    const [sage, lens, builder] = [pillOf('@Sage'), pillOf('@Lens'), pillOf('@Builder')];

    //* Then
    expect(within(sage).getByText('🌱', hidden)).toBeOnTheScreen();
    expect([images(sage).length, drawings(sage)]).toEqual([0, 0]);
    expect([images(builder).length, drawings(builder)]).toEqual([0, 1]);
    // The robot holds the place of an image until it is drawn.
    const [image] = images(lens);
    if (image === undefined) throw new Error('@Lens has no image');
    expect([images(lens).length, drawings(lens)]).toEqual([1, 1]);

    //* When
    await fireEvent(image, 'load');

    //* Then
    expect([images(lens).length, drawings(lens)]).toEqual([1, 0]);
  });

  test('is shown on the catalogue in every state', async () => {
    //* When
    await renderReferences();

    //* Then
    for (const [reference, title] of [
      ['SEL-361', 'Plan the release'],
      ['SEL-362', 'Name the exports'],
      ['SEL-363', 'Load the runs'],
      ['SEL-364', 'Runtimes'],
      ['SEL-365', 'Keep the drafts'],
      ['SEL-366', 'Sign the build'],
      ['SEL-367', 'Print a report'],
      ['#231', 'Try a new cache'],
      ['#232', 'Retry a lost request'],
      ['#233', 'Show the runtimes'],
      ['#234', 'Drop the old list'],
    ] as const) {
      expect([reference, marksIn(reference)]).toEqual([reference, 1]);
      expect(marksIn(`${reference} ${title}`)).toBe(1);
      expect(within(link(`${reference} ${title}`)).getByText(title)).toBeOnTheScreen();
    }
    expect(marksIn('acme/app#235')).toBe(1);
    for (const unknown of ['SEL-368', '#236']) expect(marksIn(unknown)).toBe(0);
    for (const agent of ['@Sage', '@Lens', '@Builder', '@Coverage Reviewer for the app'])
      expect(screen.getByText(agent)).toBeOnTheScreen();
    // The long title with no limit, and at 200, at 180 in a sentence and at 110.
    expect(screen.getAllByText('SEL-369')).toHaveLength(4);
    expect(within(link('multica-ai/multica#237')).getByText('#237')).toBeOnTheScreen();
    for (const inSentence of ['@Tester', 'SEL-371', '#238'])
      expect(screen.getByText(inSentence)).toBeOnTheScreen();
  });
});
