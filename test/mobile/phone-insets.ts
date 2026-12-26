import { initialWindowMetrics } from 'react-native-safe-area-context';
import { onTestFinished } from 'vitest';

/** The phone's system bar and camera, as Android reports them, until the test ends. */
export const phoneInsets = (insets: {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}) => {
  if (initialWindowMetrics === null) throw new Error('The test phone reports no metrics.');
  const metrics = initialWindowMetrics;
  const { insets: before } = metrics;
  metrics.insets = { ...before, ...insets };
  onTestFinished(() => {
    metrics.insets = before;
  });
};
