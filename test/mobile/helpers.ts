import { screen, userEvent } from '@testing-library/react-native';

/** A stored record, in the format the app writes (adr-014 decision 17). */
export const record = (value: unknown) => JSON.stringify({ version: 1, value });

/** Presses the button named `name`, once it shows. */
export const press = async (name: string | RegExp) =>
  userEvent.press(await screen.findByRole('button', { name }));

type Shown = ReturnType<typeof screen.getByText>;

/** The list or page that scrolls `inside`. */
export const scrollerOf = (inside: Shown) => {
  let view: Shown | null = inside;
  while (view !== null && view.type !== 'RCTScrollView') view = view.parent;
  if (view === null) throw new Error('Nothing here scrolls.');
  return view;
};

/** Pulls down the list or page that scrolls `inside`, the refresh gesture, which has no control to press. */
export const pullToRefresh = (inside: Shown) => userEvent.pullToRefresh(scrollerOf(inside));
