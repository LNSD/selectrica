import type { ComponentRef, Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import { RowCard } from '../../design/card-rows';
import { Segmented } from '../../design/segmented';
import { SizeStepper } from '../../design/size-stepper';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { type Appearance, textSizes } from '../../services/appearance';
import {
  fontLabel,
  fontNames,
  fontSpokenName,
  largerTextName,
  sampleLine,
  sampleText,
  smallerTextName,
  textSizeLabel,
  textSizeWords,
} from './messages';

type TextChoice = Pick<Appearance, 'textSize' | 'font'>;

/** How large the app's text is and in which font, under a sample that is drawn in both as every other text is. */
export const TextChoices = ({
  value,
  onChange,
  controls,
}: {
  readonly value: TextChoice;
  readonly onChange: (value: TextChoice) => void;
  /** The size's control, which a change of size moves. */
  readonly controls: Ref<ComponentRef<typeof View>>;
}) => (
  <RowCard>
    <View style={styles.sample}>
      <Text>{sampleText}</Text>
      <Text variant="footnote" color="textSecondary">
        {sampleLine}
      </Text>
    </View>
    <View ref={controls} style={styles.part}>
      <SizeStepper
        label={textSizeLabel}
        words={textSizeWords(value.textSize)}
        smallerName={smallerTextName}
        largerName={largerTextName}
        steps={textSizes}
        value={value.textSize}
        onChange={(textSize) => onChange({ ...value, textSize })}
      />
    </View>
    <View style={[styles.part, styles.font]}>
      <Text variant="headline">{fontLabel}</Text>
      <View style={styles.fonts}>
        <Segmented
          options={[fontOption('inter'), fontOption('system')]}
          value={value.font}
          onChange={(font) => onChange({ ...value, font })}
        />
      </View>
    </View>
  </RowCard>
);

const fontOption = (font: Appearance['font']) => ({
  value: font,
  label: fontNames[font],
  name: fontSpokenName(font),
  font,
});

const styles = StyleSheet.create({
  part: { paddingVertical: space[3], paddingHorizontal: space[4] },
  sample: { paddingVertical: space[3], paddingHorizontal: space[4], gap: space[2] },
  // The fonts go under their label where both do not fit on one line.
  font: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space[4],
    rowGap: space[2],
  },
  fonts: { flexGrow: 1, flexBasis: 200 },
});
