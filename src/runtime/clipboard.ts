import { Data } from 'effect';
import { setStringAsync } from 'expo-clipboard';
import { Platform } from 'react-native';

/** The phone was asked and did not take the text. */
class CopyRefused extends Data.TaggedError('CopyRefused') {}

/** The clipboard could not be asked. It holds no cause: a native message may quote the text. */
class ClipboardUnavailable extends Data.TaggedError('ClipboardUnavailable') {}

export type CopyFailure = CopyRefused | ClipboardUnavailable;

/** Puts plain text on the phone's clipboard. Answers why it could not, and never rejects. */
export const copyText = async (text: string): Promise<CopyFailure | undefined> => {
  try {
    return (await setStringAsync(text)) ? undefined : new CopyRefused();
  } catch {
    return new ClipboardUnavailable();
  }
};

/** Whether the phone itself says that something was copied, as Android does from 13 (API level 33). */
export const systemConfirmsCopy = () => Platform.OS === 'android' && Platform.Version >= 33;
