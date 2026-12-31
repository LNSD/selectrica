import { requireNativeView } from 'expo';
import type { ComponentType, ReactNode } from 'react';
import {
  type NativeSyntheticEvent,
  Platform,
  type StyleProp,
  View,
  type ViewProps,
  type ViewStyle,
} from 'react-native';

/** The part of a text that is selected: its characters, and where they stand in what is drawn. */
export interface Selected {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/** An action in the menu over selected text. */
export interface SelectionAction {
  readonly label: string;
  readonly onChoose: (selected: Selected) => void;
}

// `modules/quote-selection`, which exists on Android alone.
const Native: ComponentType<
  ViewProps & {
    readonly label: string;
    readonly onQuote: (event: NativeSyntheticEvent<Selected>) => void;
  }
> | null = Platform.OS === 'android' ? requireNativeView('QuoteSelection') : null;

/**
 * Around one selectable text, which must be its only child: puts `action` in the menu Android shows over a selection,
 * beside its own Copy. Without one the menu is as it is. A selection never reaches into another text.
 */
export const QuotableText = ({
  action,
  style,
  children,
}: {
  readonly action: SelectionAction | undefined;
  readonly style?: StyleProp<ViewStyle>;
  readonly children: ReactNode;
}) =>
  action === undefined || Native === null ? (
    <View style={style}>{children}</View>
  ) : (
    <Native
      style={style}
      label={action.label}
      onQuote={({ nativeEvent: { text, start, end } }) => action.onChoose({ text, start, end })}
    >
      {children}
    </Native>
  );
