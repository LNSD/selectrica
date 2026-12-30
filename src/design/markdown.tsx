import { memo, type ReactNode, useMemo } from 'react';
import { ScrollView, StyleSheet, type TextStyle, View } from 'react-native';
import { type Block, type LinkReading, type Span, spansOf } from './markdown-blocks';
import { Panel } from './panel';
import type { Reference } from './reference-address';
import { piecesOf } from './reference-markdown';
import { space } from './space';
import { Text, type TextStyleName, useTextStyles } from './text';
import { useTheme } from './theme';

/** What a link in a text may do: only one that `isLink` accepts can be pressed. */
export interface Links extends Omit<LinkReading, 'readsReferences'> {
  /** Told what was tapped: where it leads, and its words. */
  readonly onPress: (address: string, words: string) => void;
  /** Draws a reference as its chip. Without it, a reference is a link as any other. */
  readonly chip?: ((reference: Reference) => ReactNode) | undefined;
}

const headingStyle = { 1: 'heading', 2: 'labelLarge', 3: 'headline' } as const satisfies Record<
  number,
  TextStyleName
>;

/** The face of a style alone, for words that keep the size of those around them. */
const faceOf = ({ fontFamily, fontWeight }: TextStyle) => ({ fontFamily, fontWeight });

/** A chip among words. It keeps its own height, which is more than the room it takes in the line. */
const InLine = ({ children }: { readonly children: ReactNode }) => (
  <View style={styles.chip}>
    <View style={styles.whole}>{children}</View>
  </View>
);

const Words = ({ text, links }: { readonly text: string; readonly links: Links }) => {
  const { colors } = useTheme();
  const { label, code: codeStyle } = useTextStyles();
  const { isLink, isName, onPress, chip } = links;
  const readsReferences = chip !== undefined;
  const spans = useMemo(
    () => spansOf(text, { isLink, ...(isName && { isName }), readsReferences }),
    [text, isLink, isName, readsReferences],
  );
  const look = ({ strong, emphasis, code, link }: Span) => [
    strong ? faceOf(label) : undefined,
    emphasis ? styles.emphasis : undefined,
    code ? { ...faceOf(codeStyle), backgroundColor: colors.pressed } : undefined,
    link === undefined ? undefined : styles.link,
  ];
  return spans.map((span, index) => {
    const { link, reference } = span;
    if (chip !== undefined && reference !== undefined)
      return (
        // biome-ignore lint/suspicious/noArrayIndexKey: the spans of one text never move
        <InLine key={index}>{chip(reference)}</InLine>
      );
    // Words of one look inherit the block's style, so a heading's stay a heading's.
    return (
      <Text
        // biome-ignore lint/suspicious/noArrayIndexKey: the spans of one text never move
        key={index}
        inherits
        style={look(span)}
        {...(link === undefined
          ? {}
          : { role: 'link' as const, onPress: () => onPress(link, span.text) })}
      >
        {span.text}
      </Text>
    );
  });
};

/** What a person wrote, as they wrote it, but for its references, which are the chips they were in the message field. */
export const WrittenText = ({
  text,
  chip,
}: {
  readonly text: string;
  readonly chip: (reference: Reference) => ReactNode;
}) => {
  const pieces = useMemo(() => piecesOf(text), [text]);
  return (
    <Text>
      {pieces.map((piece, index) =>
        piece.kind === 'text' ? (
          piece.text
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one text never move
          <InLine key={index}>{chip(piece)}</InLine>
        ),
      )}
    </Text>
  );
};

/** Text as written, in the code face on a panel of its own: a long line is reached by scrolling sideways. */
const CodeBlock = ({ text }: { readonly text: string }) => (
  <Panel style={styles.code}>
    <ScrollView horizontal contentContainerStyle={styles.codeText}>
      <Text variant="code">{withoutTabs(text)}</Text>
    </ScrollView>
  </Panel>
);

/** A tab as spaces: the phone draws one too narrow to show an indent. */
export const withoutTabs = (text: string) => text.replaceAll('\t', '    ');

/** How far lists indent before deeper ones stand under each other: a phone has no room for more. */
const deepest = 4;

/**
 * One block of a Markdown text, with the space over it. A screen draws each block as a row of its list, so only those
 * near the screen are laid out. Nothing in a text runs, loads or opens by itself.
 */
export const MarkdownBlock = memo(
  ({ block, links }: { readonly block: Block; readonly links: Links }) => {
    const { colors } = useTheme();
    switch (block.kind) {
      case 'heading':
        return (
          <Text variant={headingStyle[block.level]} role="heading" style={styles.heading}>
            <Words text={block.text} links={links} />
          </Text>
        );
      case 'paragraph':
        return (
          <Text style={styles.paragraph}>
            <Words text={block.text} links={links} />
          </Text>
        );
      case 'item':
        return (
          <View style={[styles.item, { marginLeft: Math.min(block.depth, deepest) * space[6] }]}>
            <Text style={styles.marker}>{block.marker}</Text>
            <Text style={styles.itemText}>
              <Words text={block.text} links={links} />
            </Text>
          </View>
        );
      case 'code':
        return (
          <View
            style={{ paddingTop: space[3], marginLeft: Math.min(block.depth, deepest) * space[6] }}
          >
            <CodeBlock text={block.text} />
          </View>
        );
      case 'plain':
        return <Text style={styles.paragraph}>{block.text}</Text>;
      case 'rule':
        return <View style={[styles.rule, { backgroundColor: colors.separator }]} />;
    }
  },
);

const styles = StyleSheet.create({
  heading: { paddingTop: space[6] },
  paragraph: { paddingTop: space[3] },
  item: { flexDirection: 'row', gap: space[2], paddingTop: space[2] },
  marker: { minWidth: space[4] },
  itemText: { flex: 1 },
  emphasis: { fontStyle: 'italic' },
  link: { textDecorationLine: 'underline' },
  // A view in a text stands on its baseline, and one as tall as the line leaves no room under it, which cuts the tails of
  // the letters beside it. So a chip takes less than the line has over its baseline, and reaches past that on both sides.
  chip: { transform: [{ translateY: 2 }] },
  whole: { marginVertical: -space[1] },
  code: { padding: 0, overflow: 'hidden' },
  codeText: { padding: space[3] },
  rule: { height: StyleSheet.hairlineWidth, marginTop: space[6] },
});
