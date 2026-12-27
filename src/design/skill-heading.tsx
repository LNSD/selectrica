import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { BookOpen } from './icons';
import { radius, space } from './space';
import { Text, textStyles } from './text';
import { useTheme } from './theme';

/** What heads the page of one skill: the mark all skills share, its name and a line of facts, read as one heading. */
export const SkillHeading = ({ name, line }: { readonly name: string; readonly line: string }) => {
  const { colors } = useTheme();
  return (
    <View
      accessible
      role="heading"
      accessibilityLabel={`${name}, ${line.replaceAll(' · ', ', ')}`}
      style={styles.heading}
    >
      <View style={[styles.mark, { backgroundColor: colors.pressed }]}>
        <Icon icon={BookOpen} size={24} color="textPrimary" />
      </View>
      <View style={styles.words}>
        <Text variant="headline" style={textStyles.heading}>
          {name}
        </Text>
        <Text variant="subhead" color="textSecondary">
          {line}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  // The mark stays at the top beside a name of several lines.
  heading: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  mark: {
    width: space[12] + space[2],
    height: space[12] + space[2],
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  words: { flex: 1 },
});
