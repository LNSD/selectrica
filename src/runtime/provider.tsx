import { RegistryProvider } from '@effect/atom-react';
import type { Layer } from 'effect';
import { createContext, type ReactNode, useContext } from 'react';
import type { AppClient } from '../client/services';
import type { SecretStore } from '../services/environment/secrets';
import * as DeviceImages from './device-images';
import * as DevicePhotos from './device-photos';
import * as DeviceSecrets from './device-secrets';
import * as DeviceStore from './device-store';
import { appRuntime, appServices, liveClient, phoneStores, storesRuntime } from './runtime';

/** The client's services the app's runtime is built from; the live ones unless a provider above says otherwise. */
export const ClientServicesContext = createContext<Layer.Layer<AppClient>>(liveClient);

/** The protected store the app's runtime keeps credentials in; the phone's unless a provider above says otherwise. */
export const SecretStoreContext = createContext<Layer.Layer<SecretStore>>(DeviceSecrets.layer);

/** Holds the screens' atoms, with the app's runtime built from the services in context and app storage. */
export const ClientProvider = ({ children }: { readonly children: ReactNode }) => {
  const services = useContext(ClientServicesContext);
  const secrets = useContext(SecretStoreContext);
  return (
    <RegistryProvider
      initialValues={[
        [
          appRuntime.layer,
          appServices(services, DeviceStore.layer, secrets, DeviceImages.layer, DevicePhotos.layer),
        ],
        [storesRuntime.layer, phoneStores(secrets)],
      ]}
    >
      {children}
    </RegistryProvider>
  );
};
