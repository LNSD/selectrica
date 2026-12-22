import { StyleSheet, View } from 'react-native';
import type { LiveState } from '../../client/live';
import { useAnnounce } from '../../design/announce';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { liveStateText, liveStopText, reconnectNowLabel } from './messages';
import { Action } from './request-view';

const textOf = (live: LiveState) =>
  live.state === 'stopped'
    ? `${liveStopText[live.reason].what} ${liveStopText[live.reason].next}`
    : liveStateText[live.state];

/**
 * The live-connection indication of adr-004 decision 26: the state in text, in the flow of the screen so it never
 * covers or blocks it, announced on every change (NFR-003). "Reconnect now" shows only while paused (FR-053).
 * Footnote in text secondary, the design system's quiet line.
 */
export const LiveIndication = ({
  live,
  onReconnectNow,
}: {
  readonly live: LiveState;
  readonly onReconnectNow: () => void;
}) => {
  const text = textOf(live);
  useAnnounce(text);
  return (
    <View style={styles.row}>
      <Text variant="footnote" color="textSecondary">
        {text}
      </Text>
      {live.state === 'paused' ? (
        <Action label={reconnectNowLabel} onPress={onReconnectNow} />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({ row: { gap: space[2] } });
