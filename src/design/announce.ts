import { Duration } from 'effect';
import { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Announces a message to the screen reader once it has stayed for `delay` (adr-004 NFR-003). */
export const useAnnounce = (
  message: string | undefined,
  delay: Duration.Duration = Duration.zero,
) => {
  useEffect(() => {
    if (message === undefined) return;
    const timer = setTimeout(
      () => AccessibilityInfo.announceForAccessibility(message),
      Duration.toMillis(delay),
    );
    return () => clearTimeout(timer);
  }, [message, delay]);
};
