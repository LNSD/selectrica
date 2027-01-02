import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { Icon } from './icon';
import { Auto, Chat, Menu, SquarePen, Team } from './icons';
import { radius, space } from './space';
import { Text, useLineHeight } from './text';
import { useTheme } from './theme';

// The bar (adr-017 decision 1): the app's places, one of them current, and More, which opens the full menu. It is one
// component in two styles, which differ only in how it is drawn.

/** Floating over the page with round corners, or the standard Android bar, edge to edge. */
export type BarStyle = 'floating' | 'material';

const symbols = { Chats: Chat, Team, Autopilots: Auto, More: Menu } as const satisfies {
  readonly [symbol: string]: LucideIcon;
};

/** The height of the bar's items, at the default text size. */
export const barHeight = 64;
/** The mark around the symbol of a Material bar's item. */
const pillHeight = 32;

/** New chat over the bar: its size, and the gap under it. */
const overBar = { size: 56, gap: space[3] } as const;

/** How high New chat reaches over a bar that has it above, with the gap between them. */
export const newChatRoom = overBar.size + overBar.gap;

/** How far a floating bar stands from the sides of the screen. */
export const barMargin = space[3];
/** Between New chat and a floating bar beside it. */
const besideGap = space[2];
/** Between the items, and around them. */
const itemGap = space[1];

/** The least width of an item, for the longest title in either font at the default text size. */
const leastItem = 60;

/**
 * Whether New chat stands over the bar. A Material bar always has it there. A floating one has it beside it while every
 * title fits its item in what is left of `width`, which the screen has clear of its edges, and else takes the full width itself.
 */
export const isNewChatOver = (
  look: BarStyle,
  { width, textScale }: { readonly width: number; readonly textScale: number },
) => {
  const count = Object.keys(symbols).length;
  const bar = width - 2 * barMargin - barHeight - besideGap;
  const item = (bar - (count + 1) * itemGap) / count;
  return look === 'material' || item < leastItem * textScale;
};

export interface BarItem {
  readonly symbol: keyof typeof symbols;
  readonly title: string;
  readonly current: boolean;
  /** How many of what it holds need a person, and the same in words; undefined with none. */
  readonly count?: { readonly number: number; readonly words: string } | undefined;
  readonly onPress: () => void;
}

const Item = ({
  symbol,
  title,
  current,
  count,
  onPress,
  material,
}: BarItem & { readonly material: boolean }) => {
  const { colors } = useTheme();
  const marked = current ? { backgroundColor: colors.selected } : undefined;
  return (
    <Control
      role="tab"
      name={count === undefined ? title : `${title}, ${count.words}`}
      selected={current}
      onPress={onPress}
      radius={material ? radius.control : radius.bar}
      style={[styles.item, material ? undefined : marked]}
    >
      <View style={styles.content}>
        {/* Kept as a view of its own: Android drew the fill of one it had left out until then with square corners. */}
        <View collapsable={false} style={material ? [styles.pill, marked] : undefined}>
          <View>
            <Icon icon={symbols[symbol]} size={24} color="textPrimary" />
            {count === undefined ? null : (
              <View style={[styles.count, { backgroundColor: colors.primaryFill }]}>
                <Text variant="caption" color="primaryLabel" allowFontScaling={false}>
                  {count.number > 99 ? '99+' : count.number}
                </Text>
              </View>
            )}
          </View>
        </View>
        {/* The bold name is the widest, and shrinks where a floating bar leaves it too little room. */}
        <Text
          variant={current ? 'footnoteStrong' : 'caption'}
          numberOfLines={1}
          adjustsFontSizeToFit={current && !material}
        >
          {title}
        </Text>
      </View>
    </Control>
  );
};

/** How tall the items of a Material bar are: as the current one, whose title is the tallest. */
const useMaterialHeight = () =>
  Math.max(barHeight, pillHeight + useLineHeight()('footnoteStrong') + 2 * space[1]);

/** What floats over a screen stands out by its outline and its shadow. */
export const useFloating = (outline: 'separator' | 'controlOutline' = 'separator') => {
  const { colors } = useTheme();
  return {
    backgroundColor: colors.raised,
    boxShadow: `0px 0px 0px 1px ${colors[outline]}, 0px 2px 12px ${colors.scrim}`,
  };
};

/**
 * Hides the page behind a floating bar, over the whole width of what it is placed in: from nothing at the middle of the
 * bar's items to the page's own background at their lower edge, and that from there down. It takes no touch.
 */
export const BarFade = ({
  height,
  edge,
}: {
  /** The height of the bar's items. */
  readonly height: number;
  /** How far the bar's lower edge is above the bottom. */
  readonly edge: number;
}) => {
  const { background } = useTheme().colors;
  const faded = height / 2;
  return (
    <View
      testID="bar-fade"
      pointerEvents="none"
      style={[
        styles.fade,
        {
          height: faded + edge,
          // From the background with no opacity: from `transparent`, which is black, it would pass through grey.
          backgroundImage: `linear-gradient(to bottom, ${background}00, ${background} ${(100 * faded) / (faded + edge)}%)`,
        },
      ]}
    />
  );
};

/** How far the phone's own bars and camera reach over the edges a Material bar runs to. */
interface Edges {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}
const noEdges: Edges = { bottom: 0, left: 0, right: 0 };

/** New chat, a primary button drawn as one symbol: round with a floating bar, a square with round corners with a Material one. */
const NewChatButton = ({
  name,
  onPress,
  material,
  isOver,
  edge,
}: {
  readonly name: string;
  readonly onPress: () => void;
  readonly material: boolean;
  readonly isOver: boolean;
  /** How far the phone's own bars and camera reach over its side. */
  readonly edge: number;
}) => {
  const { colors } = useTheme();
  const corners = material ? radius.sheet : (isOver ? overBar.size : barHeight) / 2;
  return (
    <Control
      role="button"
      name={name}
      onPress={onPress}
      pressedFill="primaryPressed"
      pressedOutline="primaryLabel"
      radius={corners}
      style={[
        styles.newChat,
        useFloating(),
        { backgroundColor: colors.primaryFill },
        isOver ? styles.over : styles.beside,
        material ? { marginRight: edge + space[4] } : undefined,
      ]}
    >
      <Icon icon={SquarePen} size={24} color="primaryLabel" />
    </Control>
  );
};

/**
 * The bar, with `cap` on it, and New chat, a control of its own. The bar grows upwards, so its items stay where they are.
 * Both styles draw the same views, so a change of style builds nothing again, and a notice in the cap stays as it is.
 */
export const PlacesBar = ({
  look,
  items,
  cap,
  edges = noEdges,
  newChat,
  isNewChatOver: isOver,
  onHeight,
}: {
  readonly look: BarStyle;
  readonly items: ReadonlyArray<BarItem>;
  readonly cap?: ReactNode;
  /** What a Material bar fills beneath and beside its items. A floating one keeps clear of it by where it is placed. */
  readonly edges?: Edges;
  /** Starts a conversation, whatever place is current. */
  readonly newChat: { readonly name: string; readonly onPress: () => void };
  /** Whether New chat stands over the bar and not beside it, as `isNewChatOver` works out. */
  readonly isNewChatOver: boolean;
  /** The height of the items, without the cap and the edges. */
  readonly onHeight?: (height: number) => void;
}) => {
  const { colors, mode } = useTheme();
  // A shadow does not show on a dark page, so the outline alone is the bar's edge there.
  const floating = useFloating(mode === 'D' ? 'controlOutline' : 'separator');
  const material = look === 'material';
  const materialHeight = useMaterialHeight();
  const tab = [
    styles.tab,
    { marginLeft: edges.left + space[3], marginRight: edges.right + space[3] },
  ];
  const surface = {
    backgroundColor: colors.raised,
    boxShadow: `0px -1px 0px 0px ${colors.separator}`,
    paddingBottom: edges.bottom,
    paddingLeft: edges.left,
    paddingRight: edges.right,
  };
  return (
    <View pointerEvents="box-none" style={isOver ? styles.stacked : styles.row}>
      <View
        testID="places-bar"
        pointerEvents="box-none"
        style={material ? undefined : [styles.bar, isOver ? undefined : styles.shared, floating]}
      >
        <View style={material ? tab : undefined}>{cap}</View>
        <View style={material ? surface : undefined}>
          <View
            role="tablist"
            style={[styles.items, material ? { minHeight: materialHeight } : undefined]}
            onLayout={({ nativeEvent }) => onHeight?.(nativeEvent.layout.height)}
          >
            {items.map((item) => (
              <Item key={item.symbol} {...item} material={material} />
            ))}
          </View>
        </View>
      </View>
      <NewChatButton {...newChat} material={material} isOver={isOver} edge={edges.right} />
    </View>
  );
};

/**
 * Takes every touch where More is in a Material bar, at the bottom of what it is placed in, and does nothing with it. It is
 * for what covers that bar as More is tapped: the second tap of a double tap would press whatever arrived there.
 */
export const MoreCover = ({ edges }: { readonly edges: Edges }) => {
  const height = useMaterialHeight();
  return (
    <View
      pointerEvents="box-none"
      style={[styles.cover, { paddingLeft: edges.left, paddingRight: edges.right }]}
    >
      {/* Android leaves out a view that draws nothing, and the touch would pass through. */}
      <View
        collapsable={false}
        testID="more-cover"
        style={{ width: `${100 / Object.keys(symbols).length}%`, height: height + edges.bottom }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  // More is the last item.
  cover: { position: 'absolute', bottom: 0, left: 0, right: 0, alignItems: 'flex-end' },
  fade: { position: 'absolute', bottom: 0, left: 0, right: 0 },
  // Clips the cap to its corners.
  bar: { borderRadius: radius.bar, overflow: 'hidden' },
  shared: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: besideGap },
  stacked: { flexDirection: 'column-reverse' },
  newChat: { alignItems: 'center' },
  beside: { width: barHeight, height: barHeight },
  over: {
    width: overBar.size,
    height: overBar.size,
    alignSelf: 'flex-end',
    marginBottom: overBar.gap,
  },
  tab: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    overflow: 'hidden',
  },
  items: {
    minHeight: barHeight,
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: itemGap,
    padding: itemGap,
  },
  item: { flex: 1 },
  content: { alignItems: 'center' },
  pill: {
    width: 64,
    height: pillHeight,
    borderRadius: pillHeight / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  count: {
    position: 'absolute',
    top: -space[1],
    left: space[4],
    minWidth: space[4],
    paddingHorizontal: space[1],
    borderRadius: space[2],
    alignItems: 'center',
  },
});
