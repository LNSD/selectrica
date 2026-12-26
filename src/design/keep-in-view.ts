import { type ComponentRef, createContext } from 'react';
import type { View } from 'react-native';

/**
 * Asks the page around a control to keep one of its parts in view, such as the line about a problem in a field whose
 * keyboard is open; none lets go of it. Where the part is taller than what shows, the page keeps `least` in view
 * instead. A page that does not scroll for its keyboard ignores it.
 */
export const KeepInViewContext = createContext<
  (part: ComponentRef<typeof View> | null, least?: ComponentRef<typeof View> | null) => void
>(() => {});

/** The part of a field that is drawn whole while the person types in it, and how tall it is. */
export type WholePart = { readonly view: ComponentRef<typeof View>; readonly height: number };

/**
 * Tells the page around a control which part has to show whole above the keyboard, so the page can make room for it; none
 * lets go of it. A page that has nothing to give way ignores it.
 */
export const KeepWholeContext = createContext<(part: WholePart | null) => void>(() => {});
