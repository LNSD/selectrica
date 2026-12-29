import { useMemo } from 'react';
import { FlatList, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { withoutTabs } from './markdown';
import { linesInParts, linesOf } from './markdown-blocks';
import { space } from './space';
import { Text, useTextStyles } from './text';

/** How much of the font's size one character of a monospaced face is wide, and a little more. */
const advance = 0.62;
/** Characters most monospaced faces draw at twice that width, as those of Chinese and Japanese and most symbols. */
const wide = /[\u1100-\uFFFF]/g;

const columnsOf = (line: string) => line.length + (line.match(wide)?.length ?? 0);

/**
 * A whole text as written, in the code face with its lines unwrapped, which fills the screen's rest and scrolls both
 * ways as one. Only the lines near the screen are laid out, so the width comes from counting the longest line.
 */
export const CodeLines = ({
  text,
  bottom,
}: {
  readonly text: string;
  /** What covers its end, as the system bar does. */
  readonly bottom: number;
}) => {
  const { width, fontScale } = useWindowDimensions();
  const { code } = useTextStyles();
  const { parts, columns } = useMemo(() => {
    const lines = linesOf(withoutTabs(text));
    const parts = linesInParts(lines);
    let columns = 0;
    for (const part of parts)
      for (const line of part.split('\n')) columns = Math.max(columns, columnsOf(line));
    return { parts, columns };
  }, [text]);
  const needed = columns * advance * code.fontSize * fontScale + 2 * space[4];
  return (
    <ScrollView horizontal contentContainerStyle={styles.fill}>
      <FlatList
        style={{ width: Math.max(width, needed) }}
        contentContainerStyle={{ padding: space[4], paddingBottom: space[4] + bottom }}
        data={parts}
        keyExtractor={(_, index) => String(index)}
        renderItem={({ item }) => <Text variant="code">{item}</Text>}
        initialNumToRender={2}
        windowSize={5}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({ fill: { flexGrow: 1 } });
