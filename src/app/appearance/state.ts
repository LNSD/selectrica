import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Cause, Exit } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import type { ThemePair } from '../../design/theme';
import { storesRuntime } from '../../runtime/runtime';
import {
  type Appearance,
  defaultAppearance,
  readAppearance,
  saveAppearance,
} from '../../services/appearance';

// Over the phone's stores alone, so the choice holds while the app's services cannot start.

/** What the phone kept, read once a start, and again after the person started over. */
export const keptAppearance = Atom.keepAlive(storesRuntime.atom(readAppearance));

const chosenAppearance = Atom.keepAlive(Atom.make<Appearance | undefined>(undefined));

/** How the app looks: the choice of this run, else what the phone kept. Undefined until that has been read. */
export const appearanceNow = Atom.make((get): Appearance | undefined => {
  const kept = get(keptAppearance);
  const chosen = get(chosenAppearance);
  if (chosen !== undefined) return chosen;
  return AsyncResult.isInitial(kept)
    ? undefined
    : AsyncResult.getOrElse(kept, () => defaultAppearance);
});

const keepAppearance = Atom.keepAlive(storesRuntime.fn(saveAppearance));

/** Changes how the app looks, at once, and keeps it. `onNotKept` is told when the phone could not store it. */
export const useChooseAppearance = (onNotKept: () => void) => {
  const choose = useAtomSet(chosenAppearance);
  const save = useAtomSet(keepAppearance, { mode: 'promiseExit' });
  return async (next: Appearance) => {
    choose(next);
    const exit = await save(next);
    // A later choice takes the place of one still being stored.
    if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) onNotKept();
  };
};

/** How the app looks, on a screen: `AppearanceProvider` draws none before it is known. */
export const useAppearance = (): Appearance => useAtomValue(appearanceNow) ?? defaultAppearance;

/** The two themes a record holds, as the design system takes them. */
export const themesOf = ({ lightTheme, darkTheme }: Appearance): ThemePair => ({
  light: lightTheme,
  dark: darkTheme,
});
