import { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * Announces a message to the screen reader once it has stayed for `delay` milliseconds (adr-004 NFR-003). Only for an
 * event with no visible element of its own: a visible message speaks through its live region.
 */
export const useAnnounce = (message: string | undefined, delay = 0) => {
  useEffect(() => {
    if (message === undefined) return;
    const timer = setTimeout(() => AccessibilityInfo.announceForAccessibility(message), delay);
    return () => clearTimeout(timer);
  }, [message, delay]);
};
