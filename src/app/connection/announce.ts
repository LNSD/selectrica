import { useEffect, useRef } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * Speaks the bar's words once when they appear or change, whichever screen shows them, and again when a try the person
 * asked for ends with the same ones. The app's own tries change no words, so they stay silent.
 */
export const useAnnounceBar = (
  bar: { readonly words: string | undefined; readonly busy: boolean } | undefined,
) => {
  const last = useRef<{ words?: string; busy: boolean }>({ busy: false });
  const shown = bar !== undefined;
  const words = bar?.words;
  const busy = bar?.busy === true;
  useEffect(() => {
    // A screen without the bar, such as the sign-in prompt, leaves what was last said as it is.
    if (!shown) return;
    const before = last.current;
    last.current = { words, busy };
    const tried = before.busy && !busy;
    if (words !== undefined && (words !== before.words || tried))
      AccessibilityInfo.announceForAccessibility(words);
  }, [shown, words, busy]);
};
