import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type GestureResponderEvent, StyleSheet, View } from 'react-native';
import { EnrichedTextInput, type EnrichedTextInputInstance } from 'react-native-enriched-html';
import type { OpenReference } from './reference-address';
import {
  chipIndicator,
  htmlOf,
  linkOf,
  markdownOf,
  piecesIn,
  piecesOf,
  referenceAt,
} from './reference-markdown';
import { minimumTarget, radius, space } from './space';
import { Text, useTextStyles } from './text';
import { useTheme } from './theme';

/**
 * A field for a message, which shows the references in it as flat chips: an agent, an issue or a pull request, in the
 * size and weight of the text around it. `value` is Multica's Markdown, in and out: a chip is a link there. The label, the
 * outline and the disabled state are those of `TextField`, and the field grows with its lines. Only a link in `value` is
 * a chip: what is typed stays text. Backspace takes one letter of a chip, and the rest then goes out as text.
 */
export const ReferenceField = ({
  label,
  labelHidden = false,
  value,
  onChangeText,
  onPressReference,
  placeholder,
  disabled = false,
  autoFocus = false,
  covered = false,
  mostLines,
  cap,
  bar,
}: {
  /** The field's name, above it and for a screen reader. */
  readonly label: string;
  /** Leaves the name to a screen reader, where the page's heading already says what to enter. */
  readonly labelHidden?: boolean;
  /** The message. Give back what `onChangeText` last gave, or another message to replace it. */
  readonly value: string;
  readonly onChangeText: (markdown: string) => void;
  /**
   * Called on each tap on the chip of an issue or a pull request, which also puts the caret there. A tap on an agent
   * reports nothing, nor does one on the outer half of a chip's first or last letter, which puts the caret beside it.
   */
  readonly onPressReference?: (reference: OpenReference) => void;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly autoFocus?: boolean;
  /** Another screen stands over it, for which it closes its keyboard. React Native's own `Keyboard` cannot. */
  readonly covered?: boolean;
  /** How many lines it grows to before it scrolls; it grows with all of them when absent. */
  readonly mostLines?: number;
  /** Inside the outline: over the text, and under it. */
  readonly cap?: ReactNode;
  readonly bar?: ReactNode;
}) => {
  const { colors } = useTheme();
  const { body } = useTextStyles();
  const [editing, setEditing] = useState(false);
  const input = useRef<EnrichedTextInputInstance>(null);
  const [firstHtml] = useState(() => htmlOf(piecesOf(value)));
  // The native input holds the text. This is the message it was last given or last told of, whichever came later.
  const held = useRef(value);
  // The messages told to the screen that it has not given back yet, the oldest first.
  const told = useRef<ReadonlyArray<string>>([]);
  // The messages put into the native input that it has not told of yet, the oldest first.
  const put = useRef<ReadonlyArray<{ readonly markdown: string }>>([]);
  const links = useRef(new Set<string>());
  const caret = useRef({ start: 0, end: 0 });
  const touch = useRef<{ readonly x: number; readonly y: number }>(undefined);

  useEffect(() => {
    const pieces = piecesOf(value);
    for (const piece of pieces) if (piece.kind !== 'text') links.current.add(linkOf(piece));
    if (value === held.current) {
      told.current = [];
      return;
    }
    // A screen can give one message back after the next letters are typed. Put into the input, it would lose them.
    const at = told.current.indexOf(value);
    told.current = at === -1 ? [] : told.current.slice(at + 1);
    if (at !== -1) return;
    held.current = value;
    const message = { markdown: value };
    put.current = [...put.current, message];
    input.current?.setValue(htmlOf(pieces));
    // It answers after all it had to tell of this message and those before, some of which it may never tell of.
    const settle = () => {
      put.current = put.current.slice(put.current.indexOf(message) + 1);
    };
    input.current?.getHTML().then(settle, settle);
  }, [value]);

  useEffect(() => {
    if (covered) input.current?.blur();
  }, [covered]);

  const piecesHeld = (html: string) => piecesIn(html, links.current);

  const takeHtml = (html: string) => {
    const markdown = markdownOf(piecesHeld(html));
    // The native input can tell of a message put into it once the next one is there: that is no edit. Neither is a key
    // pressed before, after which it still tells of them. An erase in the moment before it tells of the last one is missed.
    const at = put.current.findIndex((message) => message.markdown === markdown);
    put.current = put.current.slice(at + 1);
    const isReplaced = at !== -1 && put.current.length > 0;
    if (markdown === held.current || isReplaced) return;
    held.current = markdown;
    told.current = [...told.current, markdown];
    onChangeText(markdown);
  };

  // The native input tells of no tap, and of no caret that a tap leaves where it was. It answers the request for its
  // text after it has moved the caret for this touch and told of it, so the caret is then where the tap put it. It gives no
  // text once the field is gone, or when it cannot write its own: the tap then opens nothing, and another can be made.
  const endTouch = async ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
    const from = touch.current;
    touch.current = undefined;
    if (onPressReference === undefined || disabled || from === undefined) return;
    if (Math.hypot(pageX - from.x, pageY - from.y) > tapSlop) return;
    const html = await input.current?.getHTML().catch(() => undefined);
    const { start, end } = caret.current;
    if (html === undefined || start !== end) return;
    const reference = referenceAt(piecesHeld(html), start);
    if (reference !== undefined) onPressReference(reference);
  };

  const ink = disabled ? 'textDisabled' : 'textPrimary';
  const outline = editing ? 2 : 1;
  return (
    <View style={styles.field}>
      {labelHidden ? null : (
        <Text variant="subhead" color={ink}>
          {label}
        </Text>
      )}
      {/* The native input draws no outline of its own. */}
      <View
        onTouchStart={({ nativeEvent: { pageX, pageY } }) => {
          touch.current = { x: pageX, y: pageY };
        }}
        onTouchEnd={(event) => void endTouch(event)}
        onTouchCancel={() => {
          touch.current = undefined;
        }}
        style={[
          styles.box,
          {
            backgroundColor: disabled ? undefined : colors.field,
            borderColor: colors.controlOutline,
            borderWidth: outline,
            borderStyle: disabled ? 'dashed' : 'solid',
          },
        ]}
      >
        {cap}
        <EnrichedTextInput
          ref={input}
          accessibilityLabel={label}
          editable={!disabled}
          autoFocus={autoFocus}
          accessibilityState={{ disabled }}
          defaultValue={firstHtml}
          onChangeHtml={(event) => takeHtml(event.nativeEvent.value)}
          onChangeSelection={({ nativeEvent: { start, end } }) => {
            caret.current = { start, end };
          }}
          onFocus={() => setEditing(true)}
          onBlur={() => setEditing(false)}
          placeholder={placeholder}
          placeholderTextColor={colors.textSecondary}
          scrollEnabled={mostLines !== undefined}
          mentionIndicators={indicators}
          // What is typed or pasted stays the text it is: no lists, no links and no formatting from another app.
          textShortcuts={noShortcuts}
          linkRegex={null}
          useHtmlNormalizer={false}
          htmlStyle={{
            mention: {
              color: colors[ink],
              // The native input fades an opaque fill to a third, and leaves one alone that is not quite opaque.
              backgroundColor: `${colors.selected}fe`,
              borderRadius: radius.tile,
              textDecorationLine: 'none',
            },
          }}
          style={{
            ...body,
            color: colors[ink],
            minHeight: minimumTarget - 2 * outline,
            maxHeight:
              mostLines === undefined
                ? undefined
                : mostLines * body.lineHeight + 2 * (space[3] - outline),
            // A thicker outline takes its width from the padding, so the text does not move.
            padding: space[3] - outline,
          }}
        />
        {bar}
      </View>
    </View>
  );
};

/** How far a finger may move and still tap, a little over Android's own 8. */
const tapSlop = 10;
const indicators = [chipIndicator];
const noShortcuts: [] = [];

const styles = StyleSheet.create({
  field: { gap: space[1] },
  // Clips the cap to its corners.
  box: { borderRadius: radius.control, overflow: 'hidden' },
});
