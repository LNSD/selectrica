import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { CloseButton } from './icon-button';
import { useFloating } from './places-bar';
import { minimumTarget, radius, space } from './space';
import { Text } from './text';

/** A sheet from edge to edge over the screen it was opened on, as tall as its place, with its title beside Close. */
export const Sheet = ({
  title,
  edges,
  onClose,
  children,
}: {
  readonly title: string;
  /** The room kept beside what it holds, clear of the phone's own bars and camera. */
  readonly edges: { readonly left: number; readonly right: number };
  readonly onClose: () => void;
  readonly children: ReactNode;
}) => (
  <View style={[styles.sheet, useFloating()]}>
    <View
      style={[
        styles.head,
        { paddingLeft: edges.left + space[1], paddingRight: edges.right + space[1] },
      ]}
    >
      <CloseButton onPress={onClose} />
      <Text variant="headline" role="heading" style={styles.title}>
        {title}
      </Text>
      {/* As wide as Close, so the title stands in the middle. */}
      <View style={styles.balance} />
    </View>
    {children}
  </View>
);

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
    borderTopLeftRadius: radius.menu,
    borderTopRightRadius: radius.menu,
    overflow: 'hidden',
  },
  head: { flexDirection: 'row', alignItems: 'center', paddingTop: space[1] },
  title: { flex: 1, textAlign: 'center' },
  balance: { width: minimumTarget },
});
