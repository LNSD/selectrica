import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** How often a time in minutes is worth counting again. */
const tick = 30_000;

/**
 * The time, for what a screen counts from it, such as "12 min". It moves twice a minute while the screen is drawn, and at
 * once when the app returns to the front, since no timer runs while it is away.
 */
export const useClock = () => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const ticking = setInterval(update, tick);
    const change = AppState.addEventListener('change', (state) => {
      if (state === 'active') update();
    });
    return () => {
      clearInterval(ticking);
      change.remove();
    };
  }, []);
  return now;
};
