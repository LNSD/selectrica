import { StyleSheet, View } from 'react-native';
import { Icon } from './icon';
import { Check, ChevronRight } from './icons';
import { space } from './space';
import { Text } from './text';

/**
 * Where the person is in a flow of a few pages (adr-016 decision 8b): the steps by name on one line under the title
 * bar, read out as one item with the active step and its number. A finished step has a small tick before it and the
 * active one is bold. It is text only: nothing in it can be tapped, and Back is the only way back.
 */
export const StepLine = ({
  steps,
  active,
}: {
  readonly steps: ReadonlyArray<string>;
  /** The active step's place in `steps`, from 0. */
  readonly active: number;
}) => (
  <View
    accessible
    accessibilityLabel={`Step ${active + 1} of ${steps.length}, ${steps[active]}`}
    style={styles.steps}
  >
    {steps.map((name, index) => (
      <View key={name} style={styles.step}>
        {index > 0 ? <Icon icon={ChevronRight} size={16} color="textSecondary" /> : null}
        {index < active ? <Icon icon={Check} size={16} color="textSecondary" /> : null}
        <Text
          variant={index === active ? 'footnoteStrong' : 'footnote'}
          color={index === active ? 'textPrimary' : 'textSecondary'}
        >
          {name}
        </Text>
      </View>
    ))}
  </View>
);

const styles = StyleSheet.create({
  steps: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  step: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
});
