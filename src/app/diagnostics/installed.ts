import Constants from 'expo-constants';
import { Platform } from 'react-native';

/** The installed release and the phone's system: "v0.0.1 on iOS 26". */
export const installedText = () => {
  const system =
    Platform.OS === 'android'
      ? `Android ${Platform.constants.Release}`
      : `iOS ${String(Platform.Version)}`;
  return `${Constants.expoConfig?.version ?? 'unknown'} on ${system}`;
};
