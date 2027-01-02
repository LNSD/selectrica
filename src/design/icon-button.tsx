import type { LucideIcon } from 'lucide-react-native';
import { Platform, StyleSheet, View } from 'react-native';
import { BusyIndicator } from './busy';
import { Control, type ControlProps } from './control';
import { Icon } from './icon';
import {
  ArrowLeft,
  ArrowUp,
  ChevronLeft,
  Copy,
  Ellipsis,
  ImagePlus,
  ListEnd,
  ListFilter,
  RefreshCw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from './icons';
import { minimumTarget, space } from './space';
import { Text } from './text';
import { useTheme } from './theme';

/** A control drawn as one 24 icon with `space-3` round it, at least 48 square (adr-016 decisions 5, 6). */
const IconButton = ({
  icon,
  name,
  onPress,
  busy = false,
  disabled = false,
  filled = false,
}: {
  readonly icon: LucideIcon;
  readonly name: string;
  readonly onPress: () => void;
  readonly busy?: boolean;
  readonly disabled?: boolean;
  /** On the primary fill, for one whose effect lasts. */
  readonly filled?: boolean;
}) => {
  const { colors } = useTheme();
  return (
    <Control
      role="button"
      name={name}
      onPress={onPress}
      busy={busy}
      disabled={disabled}
      pressedFill={filled ? 'primaryPressed' : undefined}
      pressedOutline={filled ? 'primaryLabel' : undefined}
      radius={minimumTarget / 2}
      style={[styles.box, filled && { backgroundColor: colors.primaryFill }]}
    >
      {busy ? (
        <BusyIndicator size={24} color="textPrimary" />
      ) : (
        <Icon
          icon={icon}
          size={24}
          color={disabled ? 'textDisabled' : filled ? 'primaryLabel' : 'textPrimary'}
        />
      )}
    </Control>
  );
};

/** "Dismiss", the trailing `x` of a dismissable message (adr-016 decision 14). */
export const DismissButton = ({ onPress }: { readonly onPress: () => void }) => (
  <IconButton icon={X} name="Dismiss" onPress={onPress} />
);

/** "Close", at the start of a sheet. */
export const CloseButton = ({ onPress }: { readonly onPress: () => void }) => (
  <IconButton icon={X} name="Close" onPress={onPress} />
);

/** Takes one thing out of what is being written, named after what it removes. */
export const RemoveButton = ({
  name,
  onPress,
}: {
  readonly name: string;
  readonly onPress: () => void;
}) => <IconButton icon={X} name={name} onPress={onPress} />;

/** "Back": `chevron-left` on iOS, `arrow-left` on Android. */
export const BackButton = ({ onPress }: { readonly onPress: () => void }) => (
  <IconButton
    icon={Platform.OS === 'ios' ? ChevronLeft : ArrowLeft}
    name="Back"
    onPress={onPress}
  />
);

/**
 * The refresh control, named after what it refreshes. Busy, its indicator replaces the icon; it keeps its name, and
 * its task text is the dated line's (adr-016 decision 13).
 */
export const RefreshButton = ({
  name,
  onPress,
  busy = false,
}: {
  readonly name: string;
  readonly onPress: () => void;
  readonly busy?: boolean;
}) => <IconButton icon={RefreshCw} name={name} onPress={onPress} busy={busy} />;

/** Copies one value, named after what it copies. */
export const CopyButton = ({
  name,
  onPress,
}: {
  readonly name: string;
  readonly onPress: () => void;
}) => <IconButton icon={Copy} name={name} onPress={onPress} />;

/** Opens what can be done to one thing, named after it. */
export const MoreButton = ({
  name,
  onPress,
}: {
  readonly name: string;
  readonly onPress: () => void;
}) => <IconButton icon={Ellipsis} name={name} onPress={onPress} />;

/** "Search", beside the title of a list. */
export const SearchButton = ({ onPress }: { readonly onPress: () => void }) => (
  <IconButton icon={Search} name="Search" onPress={onPress} />
);

/** "Filter", beside the title of a list. It is filled while the list is narrowed, which its name says too. */
export const FilterButton = ({
  isOn,
  onPress,
}: {
  readonly isOn: boolean;
  readonly onPress: () => void;
}) => (
  <IconButton
    icon={ListFilter}
    name={isOn ? 'Filter, on' : 'Filter'}
    filled={isOn}
    onPress={onPress}
  />
);

/** "Add image", at the start of the bar of a message field. */
export const AddImageButton = ({
  onPress,
  disabled,
}: {
  readonly onPress: () => void;
  readonly disabled: boolean;
}) => <IconButton icon={ImagePlus} name="Add image" onPress={onPress} disabled={disabled} />;

interface ZoomProps {
  readonly onPress: () => void;
  readonly disabled: boolean;
}
/** Makes the image on the screen larger, then smaller again. */
export const ZoomInButton = (props: ZoomProps) => (
  <IconButton icon={ZoomIn} name="Zoom in" {...props} />
);
export const ZoomOutButton = (props: ZoomProps) => (
  <IconButton icon={ZoomOut} name="Zoom out" {...props} />
);

/** "Send", a primary button drawn as one symbol on a round fill. Disabled, it loses its fill for a dashed outline. */
export const SendButton = ({
  onPress,
  disabled = false,
}: {
  readonly onPress: () => void;
  readonly disabled?: boolean;
}) => {
  const { colors } = useTheme();
  return (
    <Control
      role="button"
      name="Send"
      onPress={onPress}
      disabled={disabled}
      radius={minimumTarget / 2}
      style={styles.send}
    >
      <View
        style={[
          styles.disc,
          {
            backgroundColor: disabled ? undefined : colors.primaryFill,
            borderColor: colors.controlOutline,
            borderStyle: disabled ? 'dashed' : 'solid',
            borderWidth: disabled ? 1 : 0,
          },
        ]}
      >
        <Icon icon={ArrowUp} size={20} color={disabled ? 'textDisabled' : 'primaryLabel'} />
      </View>
    </Control>
  );
};

/** What the button of a message sent during a reply does, and its symbol. */
const during = {
  steer: { label: 'Steer', icon: ArrowUp },
  queue: { label: 'Queue', icon: ListEnd },
} as const;

/**
 * "Steer" or "Queue", in the place of Send while an agent works: its word beside its symbol, as a message does not start a
 * reply of its own then. Touch and hold can offer something else.
 */
export const SendDuringButton = ({
  kind,
  onPress,
  hold,
  disabled = false,
}: {
  readonly kind: keyof typeof during;
  readonly onPress: () => void;
  readonly hold?: ControlProps['hold'];
  readonly disabled?: boolean;
}) => {
  const { colors } = useTheme();
  const { label, icon } = during[kind];
  const ink = disabled ? 'textDisabled' : 'primaryLabel';
  return (
    <Control
      role="button"
      name={label}
      onPress={onPress}
      hold={hold}
      disabled={disabled}
      radius={minimumTarget / 2}
      style={styles.send}
    >
      <View
        style={[
          styles.pill,
          {
            backgroundColor: disabled ? undefined : colors.primaryFill,
            borderColor: colors.controlOutline,
            borderStyle: disabled ? 'dashed' : 'solid',
            borderWidth: disabled ? 1 : 0,
          },
        ]}
      >
        <Icon icon={icon} size={20} color={ink} />
        <Text variant="label" color={ink}>
          {label}
        </Text>
      </View>
    </Control>
  );
};

/** "Stop", in the place of Send: a square on an outlined round. Busy, its indicator replaces the square. */
export const StopButton = ({
  onPress,
  disabled = false,
  busy = false,
}: {
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly busy?: boolean;
}) => {
  const { colors } = useTheme();
  return (
    <Control
      role="button"
      name="Stop"
      onPress={onPress}
      disabled={disabled}
      busy={busy}
      radius={minimumTarget / 2}
      style={styles.send}
    >
      <View
        style={[
          styles.disc,
          {
            borderColor: colors.controlOutline,
            borderStyle: disabled ? 'dashed' : 'solid',
            borderWidth: 1,
          },
        ]}
      >
        {busy ? (
          <BusyIndicator size={20} color="textPrimary" />
        ) : (
          <View
            style={[
              styles.square,
              { backgroundColor: disabled ? colors.textDisabled : colors.textPrimary },
            ]}
          />
        )}
      </View>
    </Control>
  );
};

const styles = StyleSheet.create({
  square: { width: space[3], height: space[3], borderRadius: 2 },
  send: { padding: space[1] },
  disc: {
    width: minimumTarget - 2 * space[1],
    height: minimumTarget - 2 * space[1],
    borderRadius: minimumTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    minHeight: minimumTarget - 2 * space[1],
    borderRadius: minimumTarget / 2,
    paddingHorizontal: space[3],
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
  },
  box: { padding: space[3], alignItems: 'center', alignSelf: 'flex-start' },
});
