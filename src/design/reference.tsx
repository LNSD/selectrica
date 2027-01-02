import { type ReactNode, useRef, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, useWindowDimensions, View } from 'react-native';
import { AgentMark } from './avatar';
import { Control } from './control';
import { IssueStatusMark } from './issue-status-mark';
import type { Member } from './palette';
import { PullRequestMark } from './pull-request-mark';
import {
  agentText,
  endOfCut,
  issueText,
  pullText,
  type ReferenceText,
  shortestTitle,
  titleIn,
} from './reference-text';
import { radius, space } from './space';
import { type IssueStatusShape, markSize, type PullRequestState } from './state-marks';
import { Text, useTextScale, useTextStyles } from './text';
import { useTheme } from './theme';

interface Issue {
  readonly kind: 'issue';
  /** Such as `SEL-367`. */
  readonly identifier: string;
  readonly title?: string;
}

interface Pull {
  readonly kind: 'pull';
  readonly number: number;
  /** `owner/repo`, for a reader who cannot tell which repository the number is of. */
  readonly repository?: string;
  readonly title?: string;
}

/** What a reference stands for. Without `onPress` there is no item behind it, so it has no state either. */
type Target =
  | (Issue & {
      readonly onPress: () => void;
      /** Its status, when known, such as one of `issueStatusMarks`. */
      readonly status?: { readonly shape: IssueStatusShape; readonly color: Member };
    })
  | (Issue & { readonly onPress?: never; readonly status?: never })
  | (Pull & {
      readonly onPress: () => void;
      /** Its state, when known. */
      readonly state?: PullRequestState;
    })
  | (Pull & { readonly onPress?: never; readonly state?: never })
  | {
      readonly kind: 'agent';
      readonly name: string;
      readonly emoji?: string | undefined;
      readonly image?: string | undefined;
      /** A mention opens nothing. */
      readonly onPress?: never;
    };

export type ReferenceProps = Target & {
  /** The widest it may be, in points. Without it, it is as wide as its line at most. */
  readonly limit?: number;
};

const textOf = (target: Target): ReferenceText => {
  switch (target.kind) {
    case 'issue':
      return issueText(target.identifier);
    case 'pull':
      return pullText(target.number, target.repository);
    case 'agent':
      return agentText(target.name);
  }
};

const markOf = (target: Target): ReactNode => {
  switch (target.kind) {
    case 'issue':
      return target.status && <IssueStatusMark {...target.status} />;
    case 'pull':
      return target.state && <PullRequestMark state={target.state} />;
    case 'agent':
      return <AgentMark emoji={target.emoji} image={target.image} />;
  }
};

/**
 * An issue, a pull request or an agent named in a text or a list, on one line. An issue or a pull request with an item
 * behind it reports a tap. Its title, its repository or an agent's name ends in an ellipsis where there is no room; an
 * identifier and a number never do. It is as wide as its text in a row, such as a line of words that wraps, and a column
 * would stretch it.
 */
export const Reference = ({ limit, ...target }: ReferenceProps) => {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const scale = useTextScale();
  const { fontFamily } = useTextStyles().footnote;
  const [noRoomIn, setNoRoomIn] = useState<string>();

  const { cut, kept } = textOf(target);
  const mark = markOf(target);
  const given = target.kind === 'agent' ? undefined : target.title;
  // A title left out has no width to measure again, so it is tried anew when anything its room depends on changes.
  const setting = JSON.stringify([target, limit, width, scale, fontFamily]);
  const title = noRoomIn === setting ? undefined : given;
  const color = target.kind === 'agent' || target.onPress ? 'textPrimary' : 'textSecondary';
  const start = mark ? besideMark : besideEdge;
  const shrinks = title !== undefined || cut !== undefined;

  const pill = [
    styles.pill,
    { backgroundColor: colors.selected, paddingLeft: start },
    shrinks && styles.shrinks,
  ];
  const content = (
    <View
      // An identifier is never cut, so a limit it does not fit has no say.
      style={[
        styles.line,
        shrinks && limit !== undefined && { maxWidth: limit - start - besideEdge },
      ]}
    >
      {mark ? <View style={styles.mark}>{mark}</View> : null}
      {/* The title gives up its room first. */}
      <Name cut={cut} kept={kept} color={color} shrinks={title === undefined} />
      {title === undefined ? null : (
        <Title key={setting} color={color} onNoRoom={() => setNoRoomIn(setting)}>
          {title}
        </Title>
      )}
    </View>
  );
  if (!target.onPress) return <View style={pill}>{content}</View>;
  return (
    <Control
      role="link"
      name={[`${cut ?? ''}${kept ?? ''}`, given].filter(Boolean).join(' ')}
      onPress={target.onPress}
      radius={radius.tile}
      pressedFill="selected"
      pressedOutline="controlOutline"
      pressedOutlineWidth={1}
      // 28 high, as the line it stands in: 48 would reach into the references on the lines beside it (adr-016 decision 5).
      hitSlop={{ top: 2, bottom: 2 }}
      style={[pill, styles.pressable]}
    >
      {content}
    </Control>
  );
};

/** Holds texts that are there to be measured: unseen, and taking no room. */
const Ruler = ({ children }: { readonly children: ReactNode }) => (
  <View
    pointerEvents="none"
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
    style={styles.ruler}
  >
    {children}
  </View>
);

/**
 * What an item is called: the part that may be cut, then the part that is always whole. A cut text ends a little before
 * or after its room does, so what follows it is drawn at its end, which moves nothing else.
 */
const Name = ({
  cut,
  kept,
  color,
  shrinks,
}: ReferenceText & {
  readonly color: 'textPrimary' | 'textSecondary';
  readonly shrinks: boolean;
}) => {
  const [room, setRoom] = useState(0);
  const [drawn, setDrawn] = useState(0);
  const [ellipsis, setEllipsis] = useState(0);
  return (
    <>
      {cut === undefined ? null : (
        <Text
          variant="footnoteStrong"
          color={color}
          numberOfLines={1}
          style={[shrinks && styles.shrinks, styles.unclipped]}
          onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.width)}
          onTextLayout={({ nativeEvent }) => setDrawn(nativeEvent.lines[0]?.width ?? 0)}
        >
          {cut}
        </Text>
      )}
      {kept === undefined ? null : (
        <Text
          variant="footnoteStrong"
          color={color}
          numberOfLines={1}
          style={{ transform: [{ translateX: endOfCut({ room, drawn, ellipsis }) }] }}
        >
          {kept}
        </Text>
      )}
      {cut === undefined || kept === undefined ? null : (
        <Ruler>
          <Text
            variant="footnoteStrong"
            style={styles.measured}
            onLayout={({ nativeEvent }) => setEllipsis(nativeEvent.layout.width)}
          >
            …
          </Text>
        </Ruler>
      )}
    </>
  );
};

/** A title on one line, which tells when it has no room even for its first letters. */
const Title = ({
  color,
  onNoRoom,
  children,
}: {
  readonly color: 'textPrimary' | 'textSecondary';
  readonly onNoRoom: () => void;
  readonly children: string;
}) => {
  const widths = useRef<{ room?: number; whole?: number; shortest?: number }>({});
  const measure = (part: 'room' | 'whole' | 'shortest') => (event: LayoutChangeEvent) => {
    widths.current[part] = event.nativeEvent.layout.width;
    const { room, whole, shortest } = widths.current;
    if (room === undefined || whole === undefined || shortest === undefined) return;
    if (titleIn({ room, whole, shortest }) === 'left out') onNoRoom();
  };
  return (
    <View testID="reference title" style={styles.title} onLayout={measure('room')}>
      <Text variant="footnote" color={color} numberOfLines={1} style={styles.unclipped}>
        {children}
      </Text>
      <Ruler>
        {(
          [
            ['whole', children],
            ['shortest', shortestTitle(children)],
          ] as const
        ).map(([part, text]) => (
          <Text
            key={part}
            testID={`reference title ${part}`}
            variant="footnote"
            numberOfLines={1}
            style={styles.measured}
            onLayout={measure(part)}
          >
            {text}
          </Text>
        ))}
      </Ruler>
    </View>
  );
};

// The paddings before a mark or picture, and beside text. With 3 above and below, a line of the text makes 24.
const besideMark = 6;
const besideEdge = space[2];

const styles = StyleSheet.create({
  pill: {
    maxWidth: '100%',
    paddingVertical: 3,
    paddingRight: besideEdge,
    borderRadius: radius.tile,
  },
  // The control's own smallest size is for one that stands alone.
  pressable: { minWidth: 0, minHeight: 0 },
  line: { flexDirection: 'row', alignItems: 'center' },
  mark: { width: markSize, marginRight: space[1] },
  title: { flexShrink: 1, marginLeft: 6 },
  shrinks: { flexShrink: 1 },
  // Android gives an ellipsis the width it has in the phone's own font. Inter's is wider, and its end would be cut off.
  unclipped: { overflow: 'visible' },
  // Wider than any title.
  ruler: { position: 'absolute', width: 10_000, opacity: 0 },
  measured: { alignSelf: 'flex-start' },
});

/** What the pill of a reference is drawn with, for a control that looks like one. */
export const pillLook = {
  box: (hasMark: boolean) => [styles.pill, { paddingLeft: hasMark ? besideMark : besideEdge }],
  line: styles.line,
  mark: styles.mark,
  name: [styles.shrinks, styles.unclipped],
};
