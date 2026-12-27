import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { space } from '../../design/space';
import { Text } from '../../design/text';

/** A part of an agent's page under its heading, with a few words, if given, at the end of the line. */
export const Section = ({
  title,
  aside,
  children,
}: {
  readonly title: string;
  readonly aside?: string | number | undefined;
  readonly children: ReactNode;
}) => (
  <View style={styles.section}>
    <SectionTitle title={title} aside={aside} />
    {children}
  </View>
);

/** The heading alone, for a part whose rows a list draws one by one. */
export const SectionTitle = ({
  title,
  aside,
}: {
  readonly title: string;
  readonly aside?: string | number | undefined;
}) => (
  <View style={styles.title}>
    <Text variant="headline" role="heading" style={styles.text}>
      {title}
    </Text>
    {aside === undefined ? null : (
      <Text variant="subhead" color="textSecondary">
        {aside}
      </Text>
    )}
  </View>
);

const styles = StyleSheet.create({
  section: { gap: space[2], marginTop: space[2] },
  title: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  text: { flex: 1 },
});
