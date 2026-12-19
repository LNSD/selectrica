import { Layer } from 'effect';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { ClientIdentity } from './transport';

/** The client's identity read from the device: the app's version and its operating system (adr-004 decision 3). */
export const identityLayer = Layer.succeed(ClientIdentity, {
  version: Constants.expoConfig?.version ?? '0.0.0',
  os: Platform.OS === 'ios' ? 'ios' : 'android',
});
