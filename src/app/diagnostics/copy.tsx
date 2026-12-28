import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Cause, Effect, Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { Button } from '../../design/button';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { useToast } from '../../design/toast';
import { type CopyFailure, copyText, systemConfirmsCopy } from '../../runtime/clipboard';
import { appRuntime } from '../../runtime/runtime';
import type { Status } from '../../services/connection-status';
import type { SignInState } from '../connection/shown';
import { installedText } from './installed';
import { copiedText, copyHint, copyLabel, notCopiedText } from './messages';
import { diagnosticsText } from './text';
import { liveRecord } from './view';

/** Records why a copy failed, by the failure's name alone. */
const recordFailure = appRuntime.fn(
  (failure: CopyFailure) =>
    Effect.logError('copy failed', Cause.fail(failure)).pipe(
      Effect.annotateLogs('operation', 'clipboard.copy'),
    ),
  { concurrent: true },
);

/** Copies text and says so in `notice`, shown and spoken, unless the phone itself confirms every copy. */
export const useCopy = () => {
  const toast = useToast();
  const record = useAtomSet(recordFailure);
  return async (text: string, notice: string) => {
    const failure = await copyText(text);
    if (failure !== undefined) {
      record(failure);
      toast(notCopiedText, { kind: 'error', tone: 'surface' });
      AccessibilityInfo.announceForAccessibility(notCopiedText);
      return;
    }
    if (systemConfirmsCopy()) return;
    toast(notice);
    AccessibilityInfo.announceForAccessibility(notice);
  };
};

/**
 * "Copy diagnostics", the same on every screen that offers it. It copies the record as it is when tapped. It waits while a
 * check runs, whose result the text would lack.
 */
export const CopyDiagnostics = ({
  url,
  signIn,
  status,
}: {
  readonly url: string;
  readonly signIn: SignInState;
  readonly status: Status;
}) => {
  const copy = useCopy();
  const record = useAtomValue(liveRecord);
  return (
    <View style={styles.copy}>
      <Button
        kind="secondary"
        label={copyLabel}
        disabled={Option.isSome(status.checking) || !AsyncResult.isSuccess(record)}
        onPress={() => {
          if (!AsyncResult.isSuccess(record)) return;
          const text = diagnosticsText({
            at: Date.now(),
            url,
            signIn,
            status,
            installed: installedText(),
            record: record.value,
          });
          void copy(text, copiedText);
        }}
      />
      <Text variant="footnote" color="textSecondary">
        {copyHint}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({ copy: { gap: space[2] } });
