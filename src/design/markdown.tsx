import { memo, useMemo } from 'react';
import { ScrollView, StyleSheet, type TextStyle, View } from 'react-native';
import { type Block, type LinkReading, type Span, spansOf } from './markdown-blocks';
import { Panel } from './panel';
import { QuotableText, type Selected } from './quotable-text';
import type { Reference } from './reference-address';
import { piecesOf } from './reference-markdown';
import { space } from './space';
import { Text, type TextStyleName, useTextStyles } from './text';
import { useTheme } from './theme';

/** What a link in a text may do: only one that `isLink` accepts can be pressed. */
export interface Links extends Omit<LinkReading, 'readsReferences'> {
  /** Told what was tapped: where it leads, and its words. */
  readonly onPress: (address: string, words: string) => void;
  /** What a reference is called, and what a tap on it does. Without it, a reference is a link as any other. */
  readonly nameOf?: NameOf | undefined;
}

/** A reference as words: selectable text cannot hold a chip, which is a view (React Native ends the app over one). */
export interface Named {
  readonly name: string;
  /** Undefined for one that opens nothing. */
  readonly onPress?: (() => void) | undefined;
}
export type NameOf = (reference: Reference) => Named;

/** A passage that was selected in a block. */
export interface Passage {
  readonly text: string;
  /** Whether its lines and spaces matter, as those of code do. */
  readonly isCode: boolean;
}

/** What the menu over selected words offers beside Copy. */
export interface Quoting {
  readonly label: string;
  readonly onQuote: (passage: Passage) => void;
}

const headingStyle = { 1: 'heading', 2: 'labelLarge', 3: 'headline' } as const satisfies Record<
  number,
  TextStyleName
>;

/** The face of a style alone, for words that keep the size of those around them. */
const faceOf = ({ fontFamily, fontWeight }: TextStyle) => ({ fontFamily, fontWeight });

/** A reference among words. */
const NamedWords = ({ name, onPress }: Named) => {
  const { colors } = useTheme();
  const { label } = useTextStyles();
  return (
    <Text
      inherits
      style={[faceOf(label), { backgroundColor: colors.selected }]}
      {...(onPress && { role: 'link' as const, onPress })}
    >
      {name}
    </Text>
  );
};

const Words = ({ text, links }: { readonly text: string; readonly links: Links }) => {
  const { colors } = useTheme();
  const { label, code: codeStyle } = useTextStyles();
  const { isLink, isName, onPress, nameOf } = links;
  const readsReferences = nameOf !== undefined;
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
    if (nameOf !== undefined && reference !== undefined)
      return (
        // biome-ignore lint/suspicious/noArrayIndexKey: the spans of one text never move
        <NamedWords key={index} {...nameOf(reference)} />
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

/** What a person wrote, as they wrote it, but for its references, which are called by their names. It can be selected. */
export const WrittenText = ({
  text,
  nameOf,
}: {
  readonly text: string;
  readonly nameOf: NameOf;
}) => {
  const pieces = useMemo(() => piecesOf(text), [text]);
  return (
    <Text selectable>
      {pieces.map((piece, index) =>
        piece.kind === 'text' ? (
          piece.text
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one text never move
          <NamedWords key={index} {...nameOf(piece)} />
        ),
      )}
    </Text>
  );
};

/** Text as written, in the code face on a panel of its own: a long line is reached by scrolling sideways. */
const CodeBlock = ({
  text,
  selects,
  quoting,
}: {
  readonly text: string;
  readonly selects: boolean;
  readonly quoting: Quoting | undefined;
}) => (
  <Panel style={styles.code}>
    <ScrollView horizontal contentContainerStyle={styles.codeText}>
      <QuotableText
        action={actionOf(quoting, {
          isCode: true,
          read: ({ start, end }) => writtenIn(text, start, end),
        })}
      >
        <Text variant="code" selectable={selects}>
          {withoutTabs(text)}
        </Text>
      </QuotableText>
    </ScrollView>
  </Panel>
);

/** `quoting` for a block, whose passage is what `read` makes of the selection. */
const actionOf = (
  quoting: Quoting | undefined,
  {
    isCode,
    read = ({ text }) => text,
  }: { readonly isCode: boolean; readonly read?: (selected: Selected) => string },
) =>
  quoting && {
    label: quoting.label,
    onChoose: (selected: Selected) => quoting.onQuote({ text: read(selected), isCode }),
  };

const drawnTab = '    ';
/** The part of `text` that is drawn from `start` to `end`, with its tabs. One drawn in part is all there. */
export const writtenIn = (text: string, start: number, end: number) => {
  let drawn = 0;
  let written = '';
  for (let at = 0; at < text.length && drawn < end; at += 1) {
    const character = text.charAt(at);
    drawn += character === '\t' ? drawnTab.length : 1;
    if (drawn > start) written += character;
  }
  return written;
};

/** A tab as spaces: the phone draws one too narrow to show an indent. */
export const withoutTabs = (text: string) => text.replaceAll('\t', drawnTab);

/** How far lists indent before deeper ones stand under each other: a phone has no room for more. */
const deepest = 4;

/**
 * One block of a Markdown text, with the space over it. A screen draws each block as a row of its list, so only those
 * near the screen are laid out. Nothing in a text runs, loads or opens by itself. With `selects` its words can be selected
 * and copied, and with `quoting` a selection can be quoted too.
 */
export const MarkdownBlock = memo(
  ({
    block,
    links,
    selects = false,
    quoting,
  }: {
    readonly block: Block;
    readonly links: Links;
    readonly selects?: boolean;
    readonly quoting?: Quoting | undefined;
  }) => {
    const { colors } = useTheme();
    const prose = actionOf(quoting, { isCode: false });
    switch (block.kind) {
      case 'heading':
        return (
          <QuotableText action={prose} style={styles.heading}>
            <Text variant={headingStyle[block.level]} role="heading" selectable={selects}>
              <Words text={block.text} links={links} />
            </Text>
          </QuotableText>
        );
      case 'paragraph':
        return (
          <QuotableText action={prose} style={styles.paragraph}>
            <Text selectable={selects}>
              <Words text={block.text} links={links} />
            </Text>
          </QuotableText>
        );
      case 'item':
        return (
          <View style={[styles.item, { marginLeft: Math.min(block.depth, deepest) * space[6] }]}>
            <Text style={styles.marker}>{block.marker}</Text>
            <QuotableText action={prose} style={styles.itemText}>
              <Text selectable={selects}>
                <Words text={block.text} links={links} />
              </Text>
            </QuotableText>
          </View>
        );
      case 'code':
        return (
          <View
            style={{ paddingTop: space[3], marginLeft: Math.min(block.depth, deepest) * space[6] }}
          >
            <CodeBlock text={block.text} selects={selects} quoting={quoting} />
          </View>
        );
      case 'plain':
        // Shown as written, such as HTML or a table, so its lines and spaces matter as those of code do.
        return (
          <QuotableText action={actionOf(quoting, { isCode: true })} style={styles.paragraph}>
            <Text selectable={selects}>{block.text}</Text>
          </QuotableText>
        );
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
  code: { padding: 0, overflow: 'hidden' },
  codeText: { padding: space[3] },
  rule: { height: StyleSheet.hairlineWidth, marginTop: space[6] },
});
