import { type ComponentRef, createContext } from 'react';
import type { View } from 'react-native';

/**
 * Asks the page around a control to keep one of its parts in view, such as the line about a problem in a field whose
 * keyboard is open; none lets go of it. A page that does not scroll for its keyboard ignores it.
 */
export const KeepInViewContext = createContext<(part: ComponentRef<typeof View> | null) => void>(
  () => {},
);
