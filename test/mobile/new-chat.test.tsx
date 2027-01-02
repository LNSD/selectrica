/** @module-tag integration */
import { act, fireEvent, screen, userEvent } from '@testing-library/react-native';
import { Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { goBackLabel, sendAgainLabel } from '../../src/app/actions/messages';
import {
  agentStandingText,
  chooseAgentText,
  imageProblemText,
  messageLabel,
  messageToLabel,
  newChatTitle,
  notSentText,
  notStartedText,
  offlineText,
  openChatsLabel,
  startingText,
  undoLabel,
  wasStartedLabel,
  withAgentText,
} from '../../src/app/chats/messages';
import { type Answer, json, transportFailure } from '../../src/client/test-transport';
import { startName } from '../../src/services/new-chat';
import { controlledPhone } from './controlled-phone';
import { goTo, openMenu, press, routes } from './helpers';
import { picks } from './image-picker.setup';
import { navigation } from './render-app';
import { signedIn } from './signed-in';

// Starting a conversation from the bar, over the app's own services. That the keyboard opens with the sheet and leaves its
// field in sight are device checks.

const now = new Date(2026, 11, 21, 12, 0);
const phone = controlledPhone(now);
const at = new Date(now.getTime() - 60_000).toISOString();

type Row = Readonly<Record<string, unknown>>;
const sessions = '/api/chat/sessions';
const agent = (id: string, over: Row = {}) => ({
  id: id.toLowerCase(),
  name: id,
  status: 'idle',
  runtime_bound: true,
  runtime_availability: 'online',
  ...over,
});
const earlier = {
  id: 'old',
  title: 'About the past',
  agent_id: 'juno',
  status: 'active',
  unread_count: 0,
  last_message: { created_at: at },
  updated_at: at,
};
const made = { ...earlier, id: 'made', title: '', agent_id: 'atlas', last_message: null };

/** The creations asked for: a list and a creation share their path. */
let creations: Array<unknown> = [];
let listed: Array<Row> = [];
const onCreate = (answer: Answer) =>
  phone.answer(sessions, (request) => {
    if (request.method !== 'POST') return json(200, listed);
    const { body } = request;
    creations.push(
      body._tag === 'Uint8Array' ? JSON.parse(new TextDecoder().decode(body.body)) : undefined,
    );
    return answer(request);
  });
const create: Answer = () => {
  listed = [{ ...made, title: 'Run it' }, ...listed];
  return json(201, made);
};
const messagesPath = `${sessions}/made/messages`;
const count = (path: string) => phone.sent().filter((sent) => sent === path).length;

const agents = (...all: ReadonlyArray<Row>) => phone.answer('/api/agents', () => json(200, all));
const start = async () => {
  await phone.start();
  await phone.pass('3 seconds');
};
const openSheet = async () => {
  await press(newChatTitle);
  await screen.findByRole('button', { name: 'Send' });
};
const field = (name: string) => screen.getByLabelText(name);
const typeIn = async (name: string, text: string) => {
  await fireEvent(field(name), 'changeHtml', {
    nativeEvent: { value: `<html><p>${text}</p></html>` },
  });
};
const send = () => screen.getByRole('button', { name: 'Send' });
const choose = (name: string) => userEvent.press(screen.getByRole('radio', { name }));
const back = () => act(async () => navigation.goBack());

beforeEach(async () => {
  await signedIn();
  creations = [];
  listed = [earlier];
  phone.answer('/api/workspaces', () => json(200, [{ id: 'a', name: 'Acme', slug: 'acme' }]));
  agents(agent('Atlas'), agent('Juno'));
  onCreate(create);
  phone.answer(messagesPath, () =>
    json(201, { message_id: 'm1', task_id: 't1', message_created_at: at }),
  );
});
afterEach(() => phone.reset());

describe('a new chat', () => {
  test.each(['Chats', 'Team', 'Autopilots'])(
    'opened on %s and closed returns there, and asks the server to make nothing',
    async (place) => {
      await start();
      await goTo(new RegExp(`^${place}`));
      await openSheet();
      expect(routes()).toEqual([`Places:${place}`, 'NewChat']);
      await choose('Atlas');
      await typeIn(messageToLabel('Atlas'), 'Run it');
      await userEvent.press(screen.getAllByRole('button', { name: 'Close' }).slice(-1)[0]);
      expect(routes()).toEqual([`Places:${place}`]);

      await openSheet();
      await back();
      expect(routes()).toEqual([`Places:${place}`]);
      expect(creations).toEqual([]);
    },
  );

  test.each(['Team', 'Autopilots'])(
    'sent twice from %s starts one conversation, listed by itself, and Back leads there',
    async (place) => {
      //* Given
      await start();
      await goTo(new RegExp(`^${place}`));
      await openSheet();
      await choose('Atlas');
      await typeIn(messageToLabel('Atlas'), 'Run it');

      //* When
      const button = send();
      await act(async () => {
        await Promise.all([fireEvent.press(button), fireEvent.press(button)]);
      });
      await phone.pass('2 seconds');

      //* Then
      expect(creations).toEqual([{ agent_id: 'atlas' }]);
      expect(count(messagesPath)).toBe(1);
      expect(routes()).toEqual([`Places:${place}`, 'Conversation']);
      expect(screen.getByText('Run it')).toBeOnTheScreen();
      await back();
      expect(routes()).toEqual([`Places:${place}`]);
      await goTo(/^Chats/);
      expect(await screen.findByRole('button', { name: /^Run it\b/ })).toBeOnTheScreen();

      // Nothing of it is left for the next one.
      await openSheet();
      expect(routes()).toEqual(['Places:Chats', 'NewChat']);
      expect(send()).toBeDisabled();
    },
  );

  test('is listed also when a list asked for before it was made comes after, and no other loads', async () => {
    //* Given
    await start();
    const late = Promise.withResolvers<void>();
    let lists = 0;
    phone.answer(sessions, (request) => {
      if (request.method === 'POST') return json(201, made);
      lists += 1;
      return lists === 1
        ? Effect.as(
            Effect.promise(() => late.promise),
            json(200, [earlier]),
          )
        : json(503, {});
    });
    await phone.event('chat:message', { chat_session_id: 'old' });
    await phone.pass('1 second');
    expect(lists).toBe(1);

    //* When
    await openSheet();
    await choose('Atlas');
    await typeIn(messageToLabel('Atlas'), 'Run it');
    await userEvent.press(send());
    await phone.pass('1 second');
    expect(routes()).toEqual(['Places:Chats', 'Conversation']);
    await act(async () => late.resolve());
    await phone.pass('2 seconds');
    await back();

    //* Then
    expect(await screen.findByRole('button', { name: /^Conversation\b/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^About the past/ })).toBeOnTheScreen();
  });

  test('opens from the full menu in its place', async () => {
    await start();
    await goTo(/^Team/);
    await openMenu();
    await openSheet();
    expect(routes()).toEqual(['Places:Team', 'NewChat']);
  });

  test('is with the agent last talked to until another is chosen, also when a newer reply comes', async () => {
    listed = [earlier, { ...earlier, id: 'older', agent_id: 'atlas', last_message: null }];
    await start();
    await openSheet();
    expect(screen.getByRole('radio', { name: 'Juno' })).toBeChecked();
    listed = [{ ...earlier, id: 'newer', agent_id: 'atlas' }];
    await phone.event('chat:message', { chat_session_id: 'newer' });
    await phone.pass('3 seconds');
    expect(screen.getByRole('radio', { name: 'Juno' })).toBeChecked();
    await choose('Atlas');
    expect(screen.getByRole('radio', { name: 'Juno' })).not.toBeChecked();
    expect(field(messageToLabel('Atlas'))).toBeOnTheScreen();
  });

  test('sent without choosing goes to the agent last talked to', async () => {
    await start();
    await openSheet();
    expect(screen.getByRole('radio', { name: 'Juno' })).toBeChecked();
    await typeIn(messageToLabel('Juno'), 'Run it');
    await userEvent.press(send());
    await phone.pass('2 seconds');
    expect(creations).toEqual([{ agent_id: 'juno' }]);
    expect(count(messagesPath)).toBe(1);
    expect(routes()).toEqual(['Places:Chats', 'Conversation']);
  });

  test('goes to the one agent shown as chosen of many, whichever was chosen before it', async () => {
    agents(...['Atlas', 'Juno', 'Nova', 'Sage', 'Vega'].map((name) => agent(name)));
    await start();
    await openSheet();
    for (const name of ['Vega', 'Atlas', 'Nova']) await choose(name);

    const chosen = screen
      .getAllByRole('radio')
      .filter(({ props }) => props.accessibilityState?.checked === true)
      .map(({ props }) => props.accessibilityLabel);
    expect(chosen).toEqual(['Nova']);
    await typeIn(messageToLabel('Nova'), 'Run it');
    await userEvent.press(send());
    await phone.pass('2 seconds');
    expect(creations).toEqual([{ agent_id: 'nova' }]);
  });

  test('asks who it is with when nobody was talked to, with Send off until then', async () => {
    listed = [];
    await start();
    await openSheet();
    await typeIn(messageLabel, 'Run it');
    expect(screen.getByText(chooseAgentText)).toBeOnTheScreen();
    expect(send()).toBeDisabled();
    await choose('Atlas');
    expect(send()).toBeEnabled();
  });

  test('says when the agent is offline, and sends nothing to one with no computer', async () => {
    const away = agent('Atlas', { runtime_availability: 'offline' });
    const alone = agent('Vega', { runtime_bound: false, runtime_availability: undefined });
    agents(away, alone);
    await start();
    await openSheet();
    const standing = (name: string, bound: boolean, availability?: string) =>
      agentStandingText({ name, bound, availability, status: 'idle' } as Parameters<
        typeof agentStandingText
      >[0]);
    await choose('Atlas');
    await typeIn(messageToLabel('Atlas'), 'Run it');
    expect(screen.getByText(standing('Atlas', true, 'offline'))).toBeOnTheScreen();
    expect(send()).toBeEnabled();
    await choose('Vega');
    expect(screen.getByText(standing('Vega', false))).toBeOnTheScreen();
    expect(send()).toBeDisabled();
  });
});

/** No answer came. */
const lost = {
  is: 'unknown',
  failure: { kind: 'unreachable', nextStep: 'try-again' },
  isLastRefused: false,
  mustCheck: false,
} as const;

describe('a new chat that does not start', () => {
  test('has its field empty and off once the server ends the session', async () => {
    await start();
    await openSheet();
    await choose('Atlas');
    await typeIn(messageToLabel('Atlas'), 'Run it');
    expect(field(messageToLabel('Atlas'))).toBeEnabled();

    onCreate(() => json(401, { error: 'invalid token' }));
    await userEvent.press(send());
    await phone.pass('1 second');
    // The prompt to sign in again is over it.
    await back();
    expect(routes()).toContain('NewChat');
    const emptied = screen.getByLabelText(/^Message/);
    expect(emptied.props.defaultValue).not.toContain('Run it');
    expect(emptied).toBeDisabled();
  });

  const sendTo = async (name: string) => {
    await start();
    await goTo(/^Team/);
    await openSheet();
    await choose(name);
    await typeIn(messageToLabel(name), 'Run it');
    await userEvent.press(send());
    await phone.pass('1 second');
  };
  /** The text the field gives back to a sheet that opens again. */
  const keptText = async (name: string) => {
    await back();
    await openSheet();
    return field(name).props.defaultValue as string;
  };

  test('offline keeps the text and says that sending needs a connection', async () => {
    await start();
    await openSheet();
    await choose('Atlas');
    await typeIn(messageToLabel('Atlas'), 'Run it');
    await phone.network('none');
    await phone.disconnect();
    await phone.pass('10 seconds');
    expect(screen.getByText(offlineText)).toBeOnTheScreen();
    expect(send()).toBeDisabled();
    expect(await keptText(messageToLabel('Atlas'))).toContain('Run it');
    expect(creations).toEqual([]);
  });

  test('because the agent is refused says so, and goes to another one', async () => {
    onCreate(() => json(403, { error: 'no' }));
    await sendTo('Atlas');
    expect(screen.getByText(/^Not sent\. .*Choose another agent\.$/)).toBeOnTheScreen();
    // The field gives the reason, so no notice does.
    expect(screen.queryByText(new RegExp(`^${startName}:`))).toBeNull();
    expect(routes()).toEqual(['Places:Team', 'NewChat']);
    onCreate(create);
    await choose('Juno');
    expect(screen.queryByText(/^Not sent\./)).toBeNull();
    await userEvent.press(send());
    await phone.pass('2 seconds');
    expect(creations).toEqual([{ agent_id: 'atlas' }, { agent_id: 'juno' }]);
    expect(routes()).toEqual(['Places:Team', 'Conversation']);
  });

  test('as far as known warns to check Chats, leads there, and keeps the text', async () => {
    onCreate(transportFailure);
    await sendTo('Atlas');
    const warning = notStartedText(lost) ?? '';
    expect(screen.getByText(warning)).toBeOnTheScreen();
    expect(creations).toHaveLength(1);
    await press(openChatsLabel);
    expect(routes()).toEqual(['Places:Chats']);
    await openSheet();
    expect(field(messageToLabel('Atlas')).props.defaultValue).toContain('Run it');
    expect(creations).toHaveLength(1);
    await press(wasStartedLabel);
    expect(screen.queryByText(warning)).toBeNull();
    expect(send()).toBeDisabled();
    await press(undoLabel);
    expect(await keptText(messageToLabel('Atlas'))).toContain('Run it');
    expect(screen.getByText(warning)).toBeOnTheScreen();
    await userEvent.press(send());
    await phone.pass('1 second');
    expect(screen.getByText(/^Look in Chats first\./)).toBeOnTheScreen();
    expect(creations).toHaveLength(1);
    onCreate(create);
    await press(sendAgainLabel);
    await phone.pass('2 seconds');
    expect(creations).toHaveLength(2);
    expect(routes()).toEqual(['Places:Chats', 'Conversation']);
  });

  test('that may have been made after the sheet was closed is told with the agent it is for', async () => {
    const lose = Promise.withResolvers<void>();
    onCreate((request) =>
      Effect.andThen(
        Effect.promise(() => lose.promise),
        transportFailure(request),
      ),
    );
    await sendTo('Juno');
    await back();
    await act(async () => lose.resolve());
    await phone.pass('2 seconds');
    expect(screen.getByText(`${startName}: may not have been started`)).toBeOnTheScreen();
    expect(screen.getByText(withAgentText('Juno'))).toBeOnTheScreen();
  });

  test('whose first message is lost opens with the text and a warning, in the one conversation', async () => {
    phone.answer(messagesPath, transportFailure);
    await sendTo('Atlas');
    await phone.pass('2 seconds');
    expect(routes()).toEqual(['Places:Team', 'Conversation']);
    const warning = notSentText(lost) ?? '';
    expect(screen.getByText(warning)).toBeOnTheScreen();
    expect(creations).toHaveLength(1);
  });

  test('whose first message is lost after the sheet was closed tells of it, and leads to its text', async () => {
    onCreate(() => {
      listed = [made, ...listed];
      return json(201, made);
    });
    const held = phone.hold(messagesPath);
    await sendTo('Atlas');
    await held.asked;
    await back();
    await held.release(transportFailure);
    await phone.pass('2 seconds');
    expect(routes()).toEqual(['Places:Team']);
    expect(screen.getByText(withAgentText('Atlas'))).toBeOnTheScreen();
    await press(goBackLabel);
    expect(routes()).toEqual(['Places:Team', 'Conversation']);
    expect(screen.getByText(notSentText(lost) ?? '')).toBeOnTheScreen();
    expect(field(messageLabel).props.defaultValue).toContain('Run it');
  });

  test('before the sheet is closed opens nothing over what the person went on to', async () => {
    //* Given
    const held = phone.hold(messagesPath);
    await sendTo('Atlas');
    await held.asked;
    expect(screen.getByText(startingText)).toBeOnTheScreen();
    expect(field(messageToLabel('Atlas'))).toBeDisabled();

    //* When
    await back();
    await held.release(() =>
      json(201, { message_id: 'm1', task_id: 't1', message_created_at: at }),
    );
    await phone.pass('2 seconds');

    //* Then
    expect(routes()).toEqual(['Places:Team']);
    await openSheet();
    await phone.pass('1 second');
    expect(routes()).toEqual(['Places:Team', 'NewChat']);
    await back();
    await goTo(/^Chats/);
    expect(await screen.findByRole('button', { name: /^Run it\b/ })).toBeOnTheScreen();
  });
});

test('a chat whose image does not upload is not started, and starts with both on the next try', async () => {
  //* Given
  const upload = '/api/upload-file';
  picks.push({ name: 'plan.png', type: 'image/png', content: new Uint8Array([1]) });
  phone.answer(upload, () => json(413, {}));
  await start();
  await openSheet();
  await choose('Atlas');
  await typeIn(messageToLabel('Atlas'), 'Run it');
  await press('Add image');
  await phone.pass('100 millis');

  //* When
  await press('Send');
  await phone.pass('1 second');

  //* Then
  const failed = imageProblemText({
    is: 'failed',
    failure: { kind: 'not-accepted', nextStep: 'none' },
  });
  expect(screen.getByText(failed ?? '')).toBeOnTheScreen();
  expect(creations).toEqual([]);

  //* When
  phone.answer(upload, () =>
    json(200, {
      id: '00000000-0000-4000-8000-0000000000f1',
      filename: 'plan.png',
      content_type: 'image/png',
    }),
  );
  await press('Send');
  await phone.pass('2 seconds');

  //* Then
  expect(creations).toHaveLength(1);
  expect(count(messagesPath)).toBe(1);
  expect(routes()).toContain('Conversation');
});
