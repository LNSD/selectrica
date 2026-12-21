import type { LucideIcon } from 'lucide-react-native';
import { Platform, StyleSheet } from 'react-native';
import { BusyIndicator, busyAnnouncement, useBusyPhase } from './busy';
import { Control } from './control';
import { Icon } from './icon';
import { ArrowLeft, ChevronLeft, RefreshCw, X } from './icons';
import { minimumTarget, space } from './space';

/** A control drawn as one 24 icon with `space-3` round it, at least 48 square (adr-016 decisions 5, 6). */
const IconButton = ({
  icon,
  name,
  onPress,
  busy = false,
  busyAnnouncement,
}: {
  readonly icon: LucideIcon;
  readonly name: string;
  readonly onPress: () => void;
  readonly busy?: boolean;
  readonly busyAnnouncement?: string;
}) => (
  <Control
    role="button"
    name={name}
    onPress={onPress}
    busy={busy}
    busyAnnouncement={busyAnnouncement}
    radius={minimumTarget / 2}
    style={styles.box}
  >
    {busy ? (
      <BusyIndicator size={24} color="textPrimary" />
    ) : (
      <Icon icon={icon} size={24} color="textPrimary" />
    )}
  </Control>
);

/** "Dismiss", the trailing `x` of a dismissable message (adr-016 decision 14). */
export const DismissButton = ({ onPress }: { readonly onPress: () => void }) => (
  <IconButton icon={X} name="Dismiss" onPress={onPress} />
);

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
  taskText,
}: {
  readonly name: string;
  readonly onPress: () => void;
  readonly busy?: boolean;
  readonly taskText?: string;
}) => {
  // The task text is spoken only once the dated line shows it, from the short delay.
  const late = useBusyPhase(busy) === 'late';
  return (
    <IconButton
      icon={RefreshCw}
      name={name}
      onPress={onPress}
      busy={busy}
      busyAnnouncement={busyAnnouncement(name, late ? taskText : undefined)}
    />
  );
};

const styles = StyleSheet.create({
  box: { padding: space[3], alignItems: 'center', alignSelf: 'flex-start' },
});
