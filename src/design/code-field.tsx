import * as Haptics from 'expo-haptics';
import { type ComponentRef, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, TextInput, View } from 'react-native';
import { enter } from './code-entry';
import { Icon } from './icon';
import { OctagonX } from './icons';
import { KeepInViewContext, KeepWholeContext } from './keep-in-view';
import { LineBox } from './line-box';
import { radius, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/**
 * The code field (adr-016 decision 6): one box per digit, drawn over a single input that takes the keypresses, the
 * paste and the keyboard's suggestion. The code is a run of digits with no holes, so the active box is always the first
 * empty one, and a selection is the whole number or nothing. The code is complete when `value` holds `length` digits.
 * The field reports it, and its caller decides when to check it. The error is the caller's and clears
 * when the person changes the content; until then a digit typed into a full field starts a new code.
 */
export const CodeField = ({
  label,
  labelHidden = false,
  length,
  value,
  onChangeCode,
  onSubmit,
  error,
  disabled = false,
  autoFocus = false,
}: {
  /** The field's name, above it and for a screen reader. */
  readonly label: string;
  /** Leaves the name to a screen reader, where the page's heading already says what to enter. */
  readonly labelHidden?: boolean;
  readonly length: number;
  readonly value: string;
  /** Called with digits only, at most `length` of them. */
  readonly onChangeCode: (code: string) => void;
  /** Runs on the keyboard's action key or Enter, whether or not the code is complete. */
  readonly onSubmit?: () => void;
  readonly error?: string;
  readonly disabled?: boolean;
  readonly autoFocus?: boolean;
}) => {
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const reported = useRef(value);
  // The code as of the last keypress, which a quick next one builds on before the caller has rendered it.
  const code = useRef(value);
  useLayoutEffect(() => {
    code.current = value;
  });
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState(false);
  // Android drops a selection just before it reports the paste over it, so the one before the last still counts.
  const selections = useRef({ last: false, before: false });
  const [notACode, setNotACode] = useState(false);

  const failed = error !== undefined;
  const message = notACode ? `That isn't a ${length}-digit code.` : error;
  const ink = disabled ? 'textDisabled' : 'textPrimary';
  const active = editing && !selected ? value.length : undefined;

  // The line about a paste goes at the next change, the caller's or the person's.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each is what ends the line, not what the effect reads.
  useEffect(() => setNotACode(false), [value, error, disabled]);

  // One tap in the hand when an error appears, never for one the field opened with.
  const told = useRef(message);
  useEffect(() => {
    if (message !== undefined && message !== told.current)
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    told.current = message;
  }, [message]);

  // The line appears with the keyboard already open, which can cover it. The boxes stay in view with it
  // where they fit.
  const boxesAndProblem = useRef<ComponentRef<typeof View>>(null);
  const problem = useRef<ComponentRef<typeof View>>(null);
  const keepInView = useContext(KeepInViewContext);
  useEffect(() => {
    if (message === undefined) return;
    keepInView(boxesAndProblem.current, problem.current);
    return () => keepInView(null);
  }, [message, keepInView]);

  const boxes = useRef<ComponentRef<typeof View>>(null);
  const keepWhole = useContext(KeepWholeContext);
  useEffect(() => {
    if (!editing || boxes.current === null) return;
    keepWhole({ view: boxes.current, height: boxHeight });
    return () => keepWhole(null);
  }, [editing, keepWhole]);

  const change = (text: string) => {
    const entry = enter({
      code: code.current,
      reported: reported.current,
      text,
      length,
      selected: selections.current.last || selections.current.before,
      refused: failed,
    });
    // A refused paste leaves the input, so nothing after it builds on it.
    reported.current = entry.kind === 'not-a-code' ? code.current : text;
    selections.current = { last: false, before: false };
    setSelected(false);
    if (disabled || entry.kind === 'ignored') return;
    if (entry.kind === 'not-a-code') return setNotACode(true);
    setNotACode(false);
    code.current = entry.code;
    onChangeCode(entry.code);
  };

  // The caret belongs after the last digit, and a selection covers every digit.
  const select = ({ start, end }: { readonly start: number; readonly end: number }) => {
    const range = start !== end;
    selections.current = { last: range, before: selections.current.last };
    setSelected(range);
    if (range && (start > 0 || end < value.length)) input.current?.setSelection(0, value.length);
    if (!range && end < value.length) input.current?.setSelection(value.length, value.length);
  };

  return (
    <View style={styles.field}>
      {labelHidden ? null : (
        <Text variant="subhead" color={ink}>
          {label}
        </Text>
      )}
      <View ref={boxesAndProblem} style={styles.boxesAndProblem}>
        <View ref={boxes} style={styles.row}>
          <TextInput
            ref={input}
            accessibilityLabel={label}
            // Disabled while in use, such as while the code is checked, it keeps focus and the number pad and ignores keys.
            editable={!disabled || editing}
            autoFocus={autoFocus}
            value={value}
            onChangeText={change}
            onSelectionChange={(event) => select(event.nativeEvent.selection)}
            onFocus={() => setEditing(true)}
            onBlur={() => {
              setEditing(false);
              setSelected(false);
              selections.current = { last: false, before: false };
            }}
            onSubmitEditing={() => {
              if (!disabled) onSubmit?.();
            }}
            submitBehavior="submit"
            returnKeyType="go"
            keyboardType="number-pad"
            autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
            textContentType="oneTimeCode"
            // In landscape Android would otherwise cover the boxes with an editor of its own.
            disableFullscreenUI
            // The handles are windows of their own, so the input's opacity does not reach them.
            selectionHandleColor="transparent"
            style={styles.input}
          />
          {Array.from({ length }, (_, index) => {
            const digit = value[index];
            return (
              <Box
                // biome-ignore lint/suspicious/noArrayIndexKey: a box is its position.
                key={index}
                digit={digit}
                gap={index === 0 ? 0 : length === 6 && index === 3 ? betweenGroups : space[2]}
                active={index === active}
                selected={selected && digit !== undefined}
                failed={failed}
                disabled={disabled}
              />
            );
          })}
        </View>
        {message === undefined ? null : (
          <View ref={problem} style={styles.problem}>
            <LineBox variant="subhead">
              <Icon icon={OctagonX} size={20} color="failed" />
            </LineBox>
            <Text variant="subhead" style={styles.message}>
              {message}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
};

/** One digit's box. Where states meet, disabled wins over active and selected, and an error over every outline. */
const Box = ({
  digit,
  gap,
  active,
  selected,
  failed,
  disabled,
}: {
  readonly digit: string | undefined;
  /** The space before the box. */
  readonly gap: number;
  /** The next digit lands here. */
  readonly active: boolean;
  readonly selected: boolean;
  readonly failed: boolean;
  readonly disabled: boolean;
}) => {
  const { colors } = useTheme();
  let fill: string | undefined = colors.field;
  let outline: string = colors.controlOutline;
  let width = 1;
  if (active || selected) {
    outline = colors.textPrimary;
    width = 2;
  }
  if (selected) fill = colors.selected;
  if (disabled) {
    fill = undefined;
    outline = colors.controlOutline;
    width = 1;
  }
  if (failed) {
    outline = colors.failed;
    width = 2;
  }
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[
        styles.box,
        {
          marginLeft: gap,
          backgroundColor: fill,
          borderColor: outline,
          borderWidth: width,
          borderStyle: disabled ? 'dashed' : 'solid',
        },
      ]}
    >
      {digit !== undefined ? (
        <Text
          variant="label"
          color={disabled ? 'textDisabled' : 'textPrimary'}
          style={styles.digit}
        >
          {digit}
        </Text>
      ) : active && !disabled ? (
        <View style={[styles.caret, { backgroundColor: colors.working }]} />
      ) : null}
    </View>
  );
};

/** Between the two groups of three, wider than the step between boxes so the number reads as two halves. */
const betweenGroups = 18;

const boxHeight = 56;

const styles = StyleSheet.create({
  field: { gap: space[1] },
  // The line about a problem is under the boxes, or beside them where there is room, as in landscape, where the keyboard
  // leaves no height below.
  boxesAndProblem: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    rowGap: space[1],
    columnGap: space[3],
  },
  // Digits run left to right in every language.
  row: { flexDirection: 'row', direction: 'ltr', flexShrink: 1 },
  input: {
    position: 'absolute',
    inset: 0,
    // The boxes draw the digits, the caret and the selection. Not 0, or iOS would send it no touch, and not
    // `caretHidden`, or Android would offer no Paste on a long press.
    opacity: 0.02,
    padding: 0,
    paddingLeft: 18,
    fontSize: 24,
    // Spreads the unseen digits under the boxes, so a double tap or long press on a box lands on one. A digit is about
    // 14 wide: `paddingLeft` centres the first in its box, (50 - 14) / 2, and `letterSpacing` is the average step from
    // box to box, 50 + (4 * 8 + 18) / 5, less those 14. Change both with the box's width or the gaps.
    letterSpacing: 46,
    textAlign: 'left',
  },
  // On a phone too narrow for the full row the boxes narrow together, and never wrap.
  box: {
    width: 50,
    height: boxHeight,
    flexShrink: 1,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Not a named style: the box keeps its size, so the digit takes none from the app's text size.
  digit: { fontSize: 24, lineHeight: 28 },
  caret: { width: 2, height: 24 },
  problem: {
    flexDirection: 'row',
    gap: space[1],
    alignItems: 'flex-start',
    // The least width worth standing beside the boxes for.
    flexBasis: 200,
    flexGrow: 1,
    flexShrink: 1,
  },
  message: { flexShrink: 1 },
});
