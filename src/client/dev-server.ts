import { cloudUrl } from './server';

/**
 * Development only: the server in `EXPO_PUBLIC_MULTICA_DEV_SERVER_URL` when the app is built, such as the disposable
 * self-hosted server `just android-self-hosted` starts, and Multica Cloud without it. Choosing a server (FR-001)
 * replaces it. In a release build `__DEV__` is false, so the app always starts on Cloud.
 */
export const devServerUrl =
  (__DEV__ ? process.env.EXPO_PUBLIC_MULTICA_DEV_SERVER_URL : undefined) || cloudUrl;
