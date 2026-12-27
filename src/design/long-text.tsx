import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Control } from './control';
import { space } from './space';
import { Text } from './text';
import { startOf } from './text-start';
import { useTheme } from './theme';

/** A text in a `Group`: its first lines, and a row that shows the rest in place when there is more. */
export const LongText = ({ text }: { readonly text: string }) => {
  const { colors } = useTheme();
  const [all, setAll] = useState(false);
  const start = all ? undefined : startOf(text);
  return (
    <>
      <View style={styles.text}>
        <Text numberOfLines={start?.lines}>{start?.text ?? text}</Text>
      </View>
      {start === undefined ? null : (
        <>
          <View style={[styles.separator, { backgroundColor: colors.separator }]} />
          <Control
            role="button"
            name={showAll}
            onPress={() => setAll(true)}
            radius={0}
            style={styles.row}
          >
            <Text variant="label">{showAll}</Text>
          </Control>
        </>
      )}
    </>
  );
};

const showAll = 'Show all';

const styles = StyleSheet.create({
  text: { paddingVertical: space[3], paddingHorizontal: space[4] },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: space[4] },
  row: { paddingVertical: space[3], paddingHorizontal: space[4] },
});
