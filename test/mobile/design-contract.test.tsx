/** @module-tag integration */
import { screen, userEvent } from '@testing-library/react-native';
import { describe, expect, test } from 'vitest';
import { colorsOf, shownOn } from '../../src/design/palette';
import { textStyleNames } from '../../src/design/text';
import { renderApp } from './render-app';

// What the catalogue shows of the design system (adr-016), checked over the whole catalogue so a new entry is held to
// it as soon as it is shown there.

const renderCatalogue = () => renderApp({ initialUrl: '/dev/catalogue' });

describe('the catalogue', () => {
  test('shows a disabled control as disabled', async () => {
    await renderCatalogue();

    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  });

  test('says whether a fold is open, and opens and closes it in place', async () => {
    await renderCatalogue();
    const heading = () => screen.getByRole('button', { name: 'Archived, 14' });
    expect(heading()).toBeExpanded();

    await userEvent.press(heading());
    expect(heading()).toBeCollapsed();
    expect(screen.queryByRole('button', { name: 'Show 10 more' })).toBeNull();
  });

  test('moves a choice of three to the one pressed, and leaves the others unchecked', async () => {
    await renderCatalogue();
    const chosen = () =>
      ['All 7', 'Active 5', 'Paused 2'].filter(
        (name) => screen.getByRole('radio', { name }).props.accessibilityState?.checked === true,
      );
    expect(chosen()).toEqual(['All 7']);

    await userEvent.press(screen.getByRole('radio', { name: 'Paused 2' }));
    expect(chosen()).toEqual(['Paused 2']);
  });

  test('moves a choice of agents to the pill pressed, and not to one that is off', async () => {
    await renderCatalogue();
    const chosen = () =>
      ['Atlas', 'Juno', 'Release notes writer', 'Vega'].filter(
        (name) => screen.getByRole('radio', { name }).props.accessibilityState?.checked === true,
      );
    expect(chosen()).toEqual(['Atlas']);

    await userEvent.press(screen.getByRole('radio', { name: 'Juno' }));
    expect(chosen()).toEqual(['Juno']);

    expect(screen.getByRole('radio', { name: 'Vega' })).toBeDisabled();
    await userEvent.press(screen.getByRole('radio', { name: 'Vega' }));
    expect(chosen()).toEqual(['Juno']);
  });

  test('checks one mode card at a time, the one pressed', async () => {
    //* Given
    await renderCatalogue();
    const checked = () =>
      ['System', 'Light', 'Dark'].filter(
        (name) => screen.getByRole('radio', { name }).props.accessibilityState?.checked === true,
      );
    expect(checked()).toEqual(['System']);

    //* When
    await userEvent.press(screen.getByRole('radio', { name: 'Dark' }));

    //* Then
    expect(checked()).toEqual(['Dark']);
  });

  test('checks one key in each column of the themes, and moves only the one pressed', async () => {
    //* Given
    await renderCatalogue();
    const checked = (side: string) =>
      ['Selectric', 'Heather', 'Lagoon', 'Clay'].filter(
        (name) =>
          screen.getByRole('radio', { name: `${name}, ${side}` }).props.accessibilityState
            ?.checked === true,
      );
    expect([checked('light'), checked('dark')]).toEqual([['Selectric'], ['Selectric']]);

    //* When
    await userEvent.press(screen.getByRole('radio', { name: 'Clay, dark' }));

    //* Then
    expect([checked('light'), checked('dark')]).toEqual([['Selectric'], ['Clay']]);
  });

  test('checks one bar card at a time, the one pressed', async () => {
    //* Given
    await renderCatalogue();
    const checked = () =>
      ['Floating', 'Material'].filter(
        (name) => screen.getByRole('radio', { name }).props.accessibilityState?.checked === true,
      );
    expect(checked()).toEqual(['Floating']);

    //* When
    await userEvent.press(screen.getByRole('radio', { name: 'Material' }));

    //* Then
    expect(checked()).toEqual(['Material']);
  });

  test('keeps a code field one control under its label, enabled or not', async () => {
    //* When
    await renderCatalogue();

    //* Then
    expect(screen.getByLabelText('Being checked')).toBeDisabled();
    expect(screen.getByLabelText('Complete')).toHaveDisplayValue('418302');
  });

  test('keeps a reference field one control under its label, enabled or not', async () => {
    //* When
    await renderCatalogue();

    //* Then
    expect(screen.getByLabelText('Empty message')).toBeEnabled();
    expect(screen.getByLabelText('Disabled message')).toBeDisabled();
  });

  test('offers Send in a message field while it can be sent, over why it cannot', async () => {
    await renderCatalogue();
    const sends = screen.getAllByRole('button', { name: 'Send' });
    expect(sends).toHaveLength(11);
    const [
      empty,
      quoting,
      pictured,
      uploading,
      ,
      answered,
      starting,
      refused,
      uncertain,
      marked,
      offline,
    ] = sends;
    expect(quoting).toBeDisabled();
    expect(pictured).toBeEnabled();
    expect(uploading).toBeDisabled();
    expect(answered).toBeDisabled();
    expect(refused).toBeEnabled();
    expect(uncertain).toBeEnabled();
    expect(marked).toBeDisabled();
    expect(offline).toBeDisabled();
    expect(empty).toBeDisabled();
    expect(starting).toBeDisabled();
    expect(screen.getByLabelText('Empty message field')).toBeEnabled();
    expect(screen.getByLabelText('Message starting a chat')).toBeDisabled();
  });

  test('opens and removes a quote by its own buttons, and neither while it is disabled', async () => {
    await renderCatalogue();
    expect(screen.getByRole('button', { name: 'timeoutMs: 8000,, Add a note' })).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'A quote that cannot be changed now, Why?' }),
    ).toBeDisabled();
    expect(screen.getAllByRole('button', { name: 'Remove quote' })).toHaveLength(2);
  });

  test('opens an image that is there, and offers one that failed again only where that can help', async () => {
    await renderCatalogue();
    const open = 'Open image, slowest-tests.png';
    expect(screen.getAllByRole('button', { name: open })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Try again, slowest-tests.png' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeEnabled();
  });

  test('offers Stop in the place of Send while an agent works, until it is on its way', async () => {
    await renderCatalogue();
    const [working, stopping] = screen.getAllByRole('button', { name: 'Stop' });
    expect(working).toBeEnabled();
    expect(stopping).toBeDisabled();
  });

  test('offers Steer or Queue in the place of Send for a message written while an agent works', async () => {
    await renderCatalogue();
    expect(screen.getByRole('button', { name: 'Steer' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Queue' })).toBeEnabled();
  });

  test('checks the one agent chosen for a new chat, and moves the check with a tap', async () => {
    //* Given
    await renderCatalogue();
    const agent = (name: string) => screen.getByRole('radio', { name });
    expect(agent('Atlas')).toBeChecked();
    expect(agent('Vega')).toBeDisabled();

    //* When
    await userEvent.press(agent('Juno'));

    //* Then
    expect(agent('Juno')).toBeChecked();
    expect(agent('Atlas')).not.toBeChecked();
  });

  test('marks the side of a two-way choice that is shown, and moves the mark with a tap', async () => {
    //* Given
    const side = (name: string) => screen.getByRole('radio', { name });
    await renderCatalogue();
    expect(side('Emailed code')).toBeChecked();
    expect(side('Access token')).not.toBeChecked();

    //* When
    await userEvent.press(side('Access token'));

    //* Then
    expect(side('Access token')).toBeChecked();
    expect(side('Emailed code')).not.toBeChecked();
  });

  test('names an action shown as an underlined word as a button', async () => {
    await renderCatalogue();

    expect(screen.getByRole('button', { name: 'Change' })).toBeEnabled();
  });

  test('opens and closes the steps of the work, and a step in place', async () => {
    await renderCatalogue();

    await userEvent.press(screen.getByRole('button', { name: 'Ran just test sign-in' }));
    expect(screen.queryByRole('button', { name: 'Copy output' })).not.toBeOnTheScreen();
    await userEvent.press(screen.getByRole('button', { name: 'Running command, hide steps' }));
    expect(screen.queryByTestId('current step')).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Running command, show steps' })).toBeEnabled();
  });

  test('tells which suggestion was tapped', async () => {
    await renderCatalogue();

    await userEvent.press(screen.getByRole('button', { name: /^Explain why the session/ }));

    expect(screen.getByText('Chosen: suggestion 2')).toBeOnTheScreen();
  });

  test('shows an action that has to wait as a disabled button', async () => {
    await renderCatalogue();

    expect(screen.getByRole('button', { name: 'Send again in 0:42' })).toBeDisabled();
  });

  test('asks with a heading, its words and both answers as buttons, and closes on either', async () => {
    //* Given
    await renderCatalogue();
    const heading = () => screen.queryByRole('heading', { name: 'Sign out?' });
    expect(heading()).not.toBeOnTheScreen();

    for (const answer of ['Sign out of the catalogue', 'Cancel']) {
      //* When
      await userEvent.press(screen.getByRole('button', { name: 'Ask to sign out' }));
      expect(heading()).toBeOnTheScreen();
      expect(screen.getByText('This removes your account from this phone.')).toBeOnTheScreen();
      await userEvent.press(screen.getByRole('button', { name: answer }));

      //* Then
      expect(heading()).not.toBeOnTheScreen();
    }
  });

  test('shows every text style and every member with a contrast target', async () => {
    await renderCatalogue();

    for (const name of textStyleNames) {
      expect(screen.getByText(name)).toBeOnTheScreen();
    }
    for (const { member } of shownOn) {
      expect(screen.getByText(member)).toBeOnTheScreen();
    }
  });

  describe('the state marks', () => {
    const colors = colorsOf('selectric', 'L');
    const isSvg = ({ type }: { readonly type: string }) => type === 'Svg';
    /** The marks beside a state's name: at 14 and 18 on the page, then at 14 and 18 on the selected fill. */
    const marksOf = (name: string) => screen.getByTestId(`mark ${name}`).queryAll(isSvg);
    const inkOf = (part: ReturnType<typeof marksOf>[number]) =>
      part.props.stroke === undefined || part.props.stroke === 'none'
        ? part.props.fill
        : part.props.stroke;

    test.each([
      ['Backlog', 'offline', ['dashed ring']],
      ['Todo', 'offline', ['ring']],
      ['In progress', 'warning', ['ring', 'M7 7V3.5A3.5 3.5 0 0 1 7 10.5Z']],
      ['In review', 'idle', ['ring', 'M7 7V3.5A3.5 3.5 0 1 1 3.5 7Z']],
      ['Done', 'working', ['disc', 'M4.2 7.3L6.1 9.2L9.8 5.3']],
      ['Blocked', 'failed', ['ring', 'M4.6 9.4L9.4 4.6']],
      ['Cancelled', 'offline', ['ring', 'M4.8 4.8L9.2 9.2M9.2 4.8L4.8 9.2']],
    ] as const)(
      'draws the issue status %s in its shape and colour, at both sizes',
      async (name, color, drawing) => {
        //* When
        await renderCatalogue();

        //* Then
        const marks = marksOf(name);
        expect(marks.map(({ props }) => props.width)).toEqual([14, 18, 14, 18]);
        for (const mark of marks) {
          const parts = mark.queryAll(({ type }) => type === 'Circle' || type === 'Path');
          expect(mark.props.viewBox).toBe('0 0 14 14');
          expect(
            parts.map(({ props }) => {
              if (props.d !== undefined) return props.d;
              if (props.strokeDasharray !== undefined) return 'dashed ring';
              return props.fill === 'none' ? 'ring' : 'disc';
            }),
          ).toEqual(drawing);
          // The check is cut out of its disc in the page's colour.
          expect(parts.map(inkOf)).toEqual(
            parts.map((_, at) => (name === 'Done' && at === 1 ? colors.background : colors[color])),
          );
        }
      },
    );

    test.each([
      ['Draft', 'offline', 'git-pull-request-draft'],
      ['Open', 'idle', 'git-pull-request'],
      ['Merged', 'merged', 'git-merge'],
      ['Closed', 'failed', 'git-pull-request-closed'],
    ] as const)(
      'draws the pull request state %s with its icon and colour, at both sizes',
      async (name, color, icon) => {
        //* When
        await renderCatalogue();

        //* Then
        const marks = marksOf(name);
        expect(marks.map(({ props }) => props.width)).toEqual([14, 18, 14, 18]);
        for (const { props } of marks) {
          expect(props.className.split(' ')).toContain(`lucide-${icon}`);
          expect(props.stroke).toBe(colors[color]);
          // 1.5 points at 14, on a grid of 24 that grows with the mark.
          expect((props.strokeWidth * 14) / 24).toBeCloseTo(1.5);
        }
      },
    );
  });
});
