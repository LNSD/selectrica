import AsyncStorage from '@react-native-async-storage/async-storage';
import { testServerUrl } from '../../src/client/test-transport';
import { record } from './helpers';
import { secureStore } from './secure-store.setup';

/** A phone that remembered the test server in setup and has not signed in. */
export const remembered = () =>
  AsyncStorage.setItem(
    'environments',
    record({ active: { key: 'e0', url: testServerUrl }, pending: null, retiring: [] }),
  );

/** A phone that an earlier build signed out and left with its server; signing out now removes the server. */
export const leftSignedOut = async () => {
  await remembered();
  await AsyncStorage.setItem('first-connection', record(true));
};

export const testAccount = { id: 'account-1', name: 'Test Person', email: 'person@example.test' };

/**
 * A phone already signed in to `url` as `testAccount`, as a previous run of the app left it: the server, the
 * sign-in's reference, its account and its secret in the protected store.
 */
export const signedIn = async ({
  url = testServerUrl,
  kind = 'token' as 'session' | 'token',
  secret = 'mul_test',
}: {
  url?: string;
  kind?: 'session' | 'token';
  secret?: string;
} = {}) => {
  const environment = 'e0';
  const signIn = 's0';
  await AsyncStorage.setItem(
    'environments',
    record({ active: { key: environment, url }, pending: null, retiring: [] }),
  );
  await AsyncStorage.setItem(
    `environment/${environment}/sign-in`,
    record({ id: signIn, kind, account: testAccount.id }),
  );
  await AsyncStorage.setItem(`environment/${environment}/account`, record(testAccount));
  await AsyncStorage.setItem('first-connection', record(true));
  secureStore.set('secret-ids', JSON.stringify([`${environment}/${signIn}`]));
  secureStore.set(`secret.${environment}.${signIn}`, secret);
};
