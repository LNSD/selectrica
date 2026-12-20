import { RegistryProvider } from '@effect/atom-react';
import type { Layer } from 'effect';
import { createContext, type ReactNode, useContext } from 'react';
import { appRuntime, type ClientServices, liveClient } from './runtime';

/** The client's services the app's runtime is built from; the live ones unless a provider above says otherwise. */
export const ClientServicesContext = createContext<Layer.Layer<ClientServices>>(liveClient);

/** Holds the screens' atoms, with the app's runtime built from the client's services in context. */
export const ClientProvider = ({ children }: { readonly children: ReactNode }) => {
  const services = useContext(ClientServicesContext);
  return (
    <RegistryProvider initialValues={[[appRuntime.layer, services]]}>{children}</RegistryProvider>
  );
};
