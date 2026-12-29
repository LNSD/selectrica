import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, type TextStyle, View } from 'react-native';
import { Icon } from './icon';
import { BookOpen, FileText } from './icons';
import { radius, space } from './space';
import { Text, type TextStyleName, useTextStyles } from './text';
import { useTheme } from './theme';

interface HeadingProps {
  readonly name: string;
  readonly line: string;
}

/** What heads the page of one skill: the mark all skills share, its name and a line of facts, read as one heading. */
export const SkillHeading = (props: HeadingProps) => (
  <Heading {...props} icon={BookOpen} variant="headline" style={useTextStyles().heading} />
);

/** What heads one file of a skill, in the same form: its path in the code face, and the skill it is in. */
export const SkillFileHeading = (props: HeadingProps) => (
  <Heading {...props} icon={FileText} variant="code" />
);

const Heading = ({
  name,
  line,
  icon,
  ...words
}: HeadingProps & {
  readonly icon: LucideIcon;
  readonly variant: TextStyleName;
  readonly style?: TextStyle;
}) => {
  const { colors } = useTheme();
  return (
    <View
      accessible
      role="heading"
      accessibilityLabel={`${name}, ${line.replaceAll(' · ', ', ')}`}
      style={styles.heading}
    >
      <View style={[styles.mark, { backgroundColor: colors.pressed }]}>
        <Icon icon={icon} size={24} color="textPrimary" />
      </View>
      <View style={styles.words}>
        <Text {...words}>{name}</Text>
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
