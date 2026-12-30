/** @module-tag integration */
import { act, fireEvent, screen, userEvent } from '@testing-library/react-native';
import { useImperativeHandle, useRef, useState } from 'react';
import type { EnrichedTextInputInstance, EnrichedTextInputProps } from 'react-native-enriched-html';
import { beforeEach, expect, test, vi } from 'vitest';
import { Button } from '../../src/design/button';
import { ReferenceField } from '../../src/design/reference-field';
import { Text } from '../../src/design/text';
import { renderApp } from './render-app';

// The message the field gives its screen. The renderer has no native input, so each test says what that input holds, in the
// HTML the library writes. What typing, the caret and a chip look like on a phone is a device check.

/** What the field has put into the native input, which takes the place of all that is typed in it. */
const put = vi.hoisted((): Array<string> => []);
/** How often the field has given up the caret, and with it the keyboard. */
const blurred = vi.hoisted(() => vi.fn());
vi.mock('react-native-enriched-html', async (load) => {
  const library = await load<typeof import('react-native-enriched-html')>();
  const EnrichedTextInput = ({ ref, ...props }: EnrichedTextInputProps) => {
    const input = useRef<EnrichedTextInputInstance>(null);
    useImperativeHandle(ref, () => ({
      ...(input.current as EnrichedTextInputInstance),
      setValue: (value) => put.push(value),
      blur: blurred,
    }));
    return <library.EnrichedTextInput {...props} ref={input} />;
  };
  return { ...library, EnrichedTextInput };
});
beforeEach(() => {
  put.length = 0;
  blurred.mockClear();
});

const issue = '[ACM-367](mention://issue/a1)';

const Fixture = () => {
  const [message, setMessage] = useState(`See ${issue}`);
  const [opened, setOpened] = useState<ReadonlyArray<string>>([]);
  return (
    <>
      <ReferenceField
        label="Message"
        value={message}
        onChangeText={setMessage}
        onPressReference={({ address }) => setOpened((all) => [...all, address])}
      />
      <Text>{`Sends: ${message}`}</Text>
      <Text>{`Opened: ${opened.join(' ')}`}</Text>
      <Button kind="secondary" label="Clear" onPress={() => setMessage('')} />
    </>
  );
};

const open = () =>
  renderApp({ initialUrl: '/fixtures/message', routes: { 'fixtures/message': Fixture } });
const html = (shown: string, after: string) =>
  `<html>\n<p>See <mention text="ACM-367" indicator="@" address="mention://issue/a1">${shown}</mention>${after}</p>\n</html>`;
const hold = (shown: string, after: string) =>
  fireEvent(screen.getByLabelText('Message'), 'changeHtml', {
    nativeEvent: { value: html(shown, after) },
  });

/** Touches the field from `from` to `to`, and answers its request `requestId`, counted from 1, for its text. */
const touch = async (requestId: number, shown: string, { from = 60, to = 60 } = {}) => {
  const input = screen.getByLabelText('Message');
  await fireEvent(input, 'touchStart', { nativeEvent: { pageX: from, pageY: 20 } });
  await fireEvent(input, 'touchEnd', { nativeEvent: { pageX: to, pageY: 20 } });
  await fireEvent(input, 'requestHtmlResult', {
    nativeEvent: { requestId, html: html(shown, '') },
  });
};
const putCaret = (at: number) =>
  fireEvent(screen.getByLabelText('Message'), 'changeSelection', {
    nativeEvent: { start: at, end: at, text: '' },
  });

test('A message keeps its link while text is typed after the chip', async () => {
  await open();

  await hold('ACM-367', ' first');

  expect(screen.getByText(`Sends: See ${issue} first`)).toBeOnTheScreen();
});

test('A message loses the link of a chip as soon as one letter of it is removed', async () => {
  await open();

  await hold('ACM-36', '');

  expect(screen.getByText('Sends: See ACM-36')).toBeOnTheScreen();
});

test('A message emptied by its screen stays empty when the input answers', async () => {
  await open();

  await userEvent.press(screen.getByRole('button', { name: 'Clear' }));
  await fireEvent(screen.getByLabelText('Message'), 'changeHtml', {
    nativeEvent: { value: '<html>\n</html>' },
  });

  expect(screen.getByText('Sends:')).toBeOnTheScreen();
});

test('A tap on a chip opens its reference each time, though the caret stays where the first tap put it', async () => {
  await open();
  await putCaret(6);

  await touch(1, 'ACM-367');
  await touch(2, 'ACM-367');

  expect(screen.getByText('Opened: mention://issue/a1 mention://issue/a1')).toBeOnTheScreen();
});

test('A caret moved into a chip, a drag and a tap on an edited chip open nothing', async () => {
  await open();

  await putCaret(6);
  await touch(1, 'ACM-367', { to: 120 });
  await touch(1, 'ACM-36');

  expect(screen.getByText('Opened:')).toBeOnTheScreen();
});

const Covered = () => {
  const [covered, setCovered] = useState(false);
  return (
    <>
      <ReferenceField label="Message" value="" onChangeText={() => {}} covered={covered} />
      <Button kind="secondary" label="Cover" onPress={() => setCovered(true)} />
    </>
  );
};

test('A field closes its keyboard once another screen stands over it', async () => {
  await renderApp({ initialUrl: '/fixtures/covered', routes: { 'fixtures/covered': Covered } });
  expect(blurred).not.toHaveBeenCalled();

  await userEvent.press(screen.getByRole('button', { name: 'Cover' }));

  expect(blurred).toHaveBeenCalledTimes(1);
});

test('References typed by hand stay the text they are', async () => {
  await open();

  await hold('ACM-367', ' ACM-9 @Sage acme/app#99');

  expect(screen.getByText(`Sends: See ${issue} ACM-9 @Sage acme/app#99`)).toBeOnTheScreen();
});

/** A screen that gives a message back only when the test says so. */
let give = (_message: string) => {};
const Late = () => {
  const [message, setMessage] = useState(`See ${issue}`);
  give = setMessage;
  return <ReferenceField label="Message" value={message} onChangeText={() => {}} />;
};
const openLate = () =>
  renderApp({ initialUrl: '/fixtures/late', routes: { 'fixtures/late': Late } });

test('Fast typing keeps every letter when its screen gives earlier messages back late', async () => {
  await openLate();
  await hold('ACM-367', ' f');
  await hold('ACM-367', ' fi');
  await hold('ACM-367', ' fir');

  await act(() => give(`See ${issue} f`));
  await act(() => give(`See ${issue} fi`));
  await act(() => give(`See ${issue} fir`));

  expect(put).toEqual([]);
});

test('A message its screen sets takes the place of what was typed, also one that was typed before', async () => {
  await openLate();
  await hold('ACM-367', ' f');
  await hold('ACM-367', ' fi');

  await act(() => give(''));
  await act(() => give(`See ${issue} f`));

  expect(put).toEqual(['<html><br></html>', expect.stringContaining('</mention> f</p>')]);
});

const agent = '[@Sage](mention://agent/b2)';

/** A screen that opens empty and then puts a message back, as with a draft. */
const Restored = () => {
  const [message, setMessage] = useState('');
  return (
    <>
      <ReferenceField label="Message" value={message} onChangeText={setMessage} />
      <Text>{`Sends: ${message}`}</Text>
      <Button kind="secondary" label="Restore" onPress={() => setMessage(`Ask ${agent}`)} />
    </>
  );
};

test('A link its screen sets into an empty field is still sent after more is typed', async () => {
  await renderApp({ initialUrl: '/fixtures/restored', routes: { 'fixtures/restored': Restored } });

  await userEvent.press(screen.getByRole('button', { name: 'Restore' }));
  await fireEvent(screen.getByLabelText('Message'), 'changeHtml', {
    nativeEvent: {
      value:
        '<html>\n<p>Ask <mention text="@Sage" indicator="@" address="mention://agent/b2">@Sage</mention> now</p>\n</html>',
    },
  });

  expect(screen.getByText(`Sends: Ask ${agent} now`)).toBeOnTheScreen();
});

test('A dash or a number typed at the start of a line is not made a list, which would drop it', async () => {
  await open();

  expect(screen.getByLabelText('Message')).toHaveProp('textShortcuts', []);
});
