import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * `app.json`, with the version the build recipe read from Git (`just app-version`). A build evaluates this file more
 * than once, so it takes the version from the environment and never runs Git itself: every evaluation gets the same one.
 */
export default ({ config }: ConfigContext): Partial<ExpoConfig> => ({
  ...config,
  version: process.env.SELECTRICA_VERSION || 'v0.0.0',
});
