import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

/**
 * Words that change while what is under them has to stay where it is. They take the height of the taller of `spare`, the
 * words they may change to, and `children`, the ones shown. `spare` is never seen or read out.
 */
export const RoomFor = ({
  spare,
  children,
}: {
  /** Undefined while the words cannot change. */
  readonly spare: ReactNode | undefined;
  readonly children: ReactNode;
}) => (
  <View style={styles.both}>
    <View style={styles.one}>{children}</View>
    {spare === undefined ? null : (
      <View
        testID="spare-words"
        aria-hidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={[styles.one, styles.spare]}
      >
        {spare}
      </View>
    )}
  </View>
);

const styles = StyleSheet.create({
  // Side by side, so the row is as tall as the taller one, with the spare one drawn back over the other.
  both: { flexDirection: 'row', alignItems: 'flex-start' },
  one: { width: '100%' },
  spare: { marginLeft: '-100%', opacity: 0 },
});
