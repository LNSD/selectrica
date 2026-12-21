import { RegistryProvider } from '@effect/atom-react';
import type { Layer } from 'effect';
import { createContext, type ReactNode, useContext } from 'react';
import * as DeviceStore from '../environment/device-store';
import { type AppClient, appRuntime, appServices, liveClient } from './runtime';

/** The client's services the app's runtime is built from; the live ones unless a provider above says otherwise. */
export const ClientServicesContext = createContext<Layer.Layer<AppClient>>(liveClient);

/** Holds the screens' atoms, with the app's runtime built from the client's services in context and app storage. */
export const ClientProvider = ({ children }: { readonly children: ReactNode }) => {
  const services = useContext(ClientServicesContext);
  return (
    <RegistryProvider
      initialValues={[[appRuntime.layer, appServices(services, DeviceStore.layer)]]}
    >
      {children}
    </RegistryProvider>
  );
};
