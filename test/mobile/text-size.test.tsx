/** @module-tag integration */
import { screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { expect, test } from 'vitest';
import { AnswerPanel } from '../../src/design/answer-panel';
import { AutopilotRow } from '../../src/design/autopilot-row';
import { MarkedRow } from '../../src/design/card-rows';
import { ChatRow } from '../../src/design/chat-row';
import { History } from '../../src/design/history';
import { Message } from '../../src/design/message';
import { NoteLine } from '../../src/design/note-line';
import { SkillCard } from '../../src/design/skill-card';
import { MemberRow } from '../../src/design/squad';
import { Checks } from '../../src/design/status';
import { SummaryNote } from '../../src/design/summary';
import { TextProvider } from '../../src/design/text';
import { TextField } from '../../src/design/text-field';
import { TimelineRow } from '../../src/design/timeline';
import { ToastStrip } from '../../src/design/toast';
import { OutcomeCard } from '../../src/design/tries';
import { WorkCard } from '../../src/design/work-card';
import { renderApp } from './render-app';

// Symbols beside a line of text at another text size. No host test lays anything out, so this reads the height of the box
// each symbol is centred in, which has to be the line's. What the phone draws is a device check.

type Drawn = ReturnType<typeof screen.getByText>;

const partsOf = ({ children }: Drawn) => children.filter((child) => typeof child !== 'string');
const hasSymbol = (part: Drawn): boolean =>
  part.props.stroke !== undefined || partsOf(part).some(hasSymbol);
const holds = (part: Drawn, words: Drawn): boolean =>
  part === words || partsOf(part).some((child) => holds(child, words));

/** The heights of the boxes that hold a symbol, in the smallest part that has both the words and a symbol. */
const boxesBeside = (words: Drawn): ReadonlyArray<number> => {
  let row = words;
  while (!hasSymbol(row)) {
    if (row.parent === null) throw new Error('No symbol stands beside these words.');
    row = row.parent;
  }
  const boxesIn = (part: Drawn): ReadonlyArray<number> => {
    if (!hasSymbol(part) || holds(part, words)) return [];
    const { height } = StyleSheet.flatten(part.props.style) ?? {};
    return typeof height === 'number' ? [height] : partsOf(part).flatMap(boxesIn);
  };
  return partsOf(row).flatMap(boxesIn);
};

const nothing = () => {};
const steps = [
  { name: 'Words', state: 'passed' },
  { name: 'Next', state: 'waiting' },
] as const;

const beside: ReadonlyArray<readonly [string, ReactNode, number]> = [
  [
    'a toast',
    <ToastStrip key="1" words="Words" options={{ closeMark: true }} onClose={nothing} />,
    20,
  ],
  [
    'a compact toast',
    <ToastStrip key="1" words="Words" options={{ size: 'compact' }} onClose={nothing} />,
    18,
  ],
  ['a history', <History key="1" entries={[{ id: '1', kind: 'done', short: 'Words' }]} />, 20],
  [
    'a timeline',
    <TimelineRow
      key="1"
      name="Row"
      time="9:41"
      title="Words"
      run={{ outcome: 'answered', share: 0.5, took: '1 s' }}
      leadsOn
      onPress={nothing}
    />,
    24,
  ],
  ['the steps of a check', <Checks key="1" title="Checks" steps={steps} />, 24],
  ['a message', <Message key="1" kind="error" title="Words" body="More" />, 24],
  ['a message of one line', <Message key="1" kind="notice" body="Words" />, 20],
  [
    'an autopilot',
    <AutopilotRow
      key="1"
      mark="ran"
      title="Words"
      sentence="It ran"
      who="Ada"
      isNew={false}
      last
      onPress={nothing}
    />,
    24,
  ],
  [
    'an answer',
    <AnswerPanel key="1" answers={[{ label: 'State', mark: 'ran', title: 'Words' }]} />,
    24,
  ],
  ['a marked row, on two lines', <MarkedRow key="1" mark="ran" when="Words" words="More" />, 36],
  [
    'a member',
    <MemberRow key="1" name="Row" title="Words" lead={null} last onPress={nothing} />,
    24,
  ],
  ['a skill', <SkillCard key="1" name="Words" usedBy="No agent" onPress={nothing} />, 24],
  ['a note', <SummaryNote key="1" kind="clear" title="Words" />, 24],
  ['a note on a row', <NoteLine key="1" kind="working" text="Words" />, 18],
  ['an outcome', <OutcomeCard key="1" outcome="failed" words="Words" when="9:41" />, 24],
  [
    'a piece of work',
    <WorkCard key="1" kind="running" items={[{ id: '1', title: 'Words', detail: 'More' }]} />,
    20,
  ],
  [
    'an error under a field',
    <TextField key="1" label="Email" value="" onChangeText={nothing} error="Words" />,
    20,
  ],
];

test.each(beside.map(([place, part, line]) => ({ place, part, line })))(
  'the symbol of $place has a box as tall as its line, at the default size and at 130 percent',
  async ({ part, line }) => {
    for (const size of [100, 130]) {
      const { unmount } = await renderApp({
        initialUrl: '/fixtures/part',
        routes: { 'fixtures/part': () => <TextProvider size={size}>{part}</TextProvider> },
      });

      const boxes = boxesBeside(screen.getByText('Words'));
      expect(boxes.length).toBeGreaterThan(0);
      for (const box of boxes) expect(box).toBeCloseTo((line * size) / 100);
      await unmount();
    }
  },
);

test.each([
  [100, ['Builder', ' · Working', '09:38']],
  [130, ['Builder · Working · 09:38']],
] as const)(
  'a conversation at %s percent has its time where there is room for it',
  async (size, words) => {
    await renderApp({
      initialUrl: '/fixtures/row',
      routes: {
        'fixtures/row': () => (
          <TextProvider size={size}>
            <ChatRow
              picture={null}
              title="Words"
              who="Builder"
              state={{ mark: 'working', words: 'Working' }}
              when="09:38"
              unread={undefined}
              onPress={nothing}
            />
          </TextProvider>
        ),
      },
    });
    for (const its of words) expect(screen.getByText(its)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Words/ })).toHaveAccessibleName(
      'Words, Builder, Working, 09:38',
    );
  },
);
