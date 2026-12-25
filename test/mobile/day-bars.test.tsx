/** @module-tag integration */
import { act, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { describe, expect, test, vi } from 'vitest';
import { DayBars, DayBarsLoading } from '../../src/design/day-bars';
import { colorsOf } from '../../src/design/palette';
import { renderApp } from './render-app';

// The day bars of adr-016 decision 21. The renderer lays nothing out, so their size on screen is a device check.

const show = (chart: ReactNode) =>
  renderApp({ initialUrl: '/fixtures/bars', routes: { 'fixtures/bars': () => chart } });

type Rendered = ReturnType<typeof screen.getByRole>;

const partOf = (node: Rendered | string | undefined): Rendered => {
  if (node === undefined || typeof node === 'string') throw new TypeError('expected an element');
  return node;
};
const childrenOf = (node: Rendered | string | undefined) => partOf(node).children;
const styleOf = (node: Rendered | string | undefined) =>
  StyleSheet.flatten(partOf(node).props.style);
const plotOf = (name?: string) => partOf(screen.getByRole('img', { name }).children[0]);

describe('the day bars', () => {
  test('are one element with the sentence the screen gave', async () => {
    await show(
      <DayBars
        days={[
          { total: 3, failed: 0 },
          { total: 2, failed: 1 },
        ]}
        caption="last 2 days"
        spoken="5 runs in 2 days, 1 failed"
      />,
    );

    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByRole('img', { name: '5 runs in 2 days, 1 failed' })).toHaveTextContent(
      'last 2 days',
    );
  });

  test('draw each day in the order given, against the highest, with its failed part on top', async () => {
    //* Given
    const { failed, textPrimary, controlOutline } = colorsOf('L');

    //* When
    await show(
      <DayBars
        days={[
          { total: 5, failed: 0 },
          { total: 0, failed: 0 },
          { total: 10, failed: 5 },
        ]}
        caption="last 3 days"
        spoken="15 runs in 3 days, 5 failed"
      />,
    );

    //* Then
    const drawn = childrenOf(plotOf()).map((bar) =>
      childrenOf(bar).map((part) => {
        const { height, backgroundColor } = styleOf(part);
        return { height, backgroundColor };
      }),
    );
    expect(drawn).toEqual([
      [{ height: 24, backgroundColor: textPrimary }],
      [{ height: 2, backgroundColor: controlOutline }],
      [
        { height: 22, backgroundColor: failed },
        { height: 22, backgroundColor: textPrimary },
      ],
    ]);
  });

  test('stand side by side on one baseline, each with a width', async () => {
    await show(
      <DayBars
        days={Array.from({ length: 7 }, (_, day) => ({ total: day, failed: 0 }))}
        caption="last 7 days"
        spoken="21 runs in 7 days"
      />,
    );

    expect(styleOf(plotOf())).toMatchObject({ flexDirection: 'row' });
    const bars = childrenOf(plotOf()).map(styleOf);
    expect(bars).toHaveLength(7);
    for (const bar of bars) expect(bar).toMatchObject({ justifyContent: 'flex-end', width: 8 });
  });

  test('keep a gap between the failed part and the rest', async () => {
    await show(
      <DayBars days={[{ total: 2, failed: 1 }]} caption="last day" spoken="2 runs, 1 failed" />,
    );

    const [bar] = childrenOf(plotOf());
    expect(childrenOf(bar)).toHaveLength(2);
    expect(styleOf(bar)).toMatchObject({ gap: 4 });
  });

  test('are as high while they load as with their numbers', async () => {
    await show(
      <>
        <DayBarsLoading count={7} caption="last 7 days" taskText="Loading days" />
        <DayBars
          days={Array.from({ length: 7 }, () => ({ total: 1, failed: 0 }))}
          caption="last 7 days"
          spoken="7 runs in 7 days"
        />
      </>,
    );

    const heightOf = (name: string) => styleOf(plotOf(name)).height;
    expect(heightOf('Loading days')).toBe(48);
    expect(heightOf('7 runs in 7 days')).toBe(48);
  });

  test('draw nothing, not even the caption, for an empty list', async () => {
    await show(<DayBars days={[]} caption="last 7 days" spoken="No days" />);

    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByText('last 7 days')).toBeNull();
  });

  test('say what they wait for in place of the caption after the short delay', async () => {
    //* Given
    await show(<DayBarsLoading count={7} caption="last 7 days" taskText="Loading days" />);
    expect(screen.getByRole('img', { name: 'Loading days' })).toHaveTextContent('last 7 days');

    //* When
    await act(() => vi.advanceTimersByTimeAsync(1100));

    //* Then
    expect(screen.getByRole('img', { name: 'Loading days' })).toHaveTextContent('Loading days');
  });
});
