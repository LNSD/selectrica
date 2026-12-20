import { Stack } from 'expo-router';
import { ClientProvider } from '../client/provider';

export default function RootLayout() {
  return (
    <ClientProvider>
      <Stack />
    </ClientProvider>
  );
}
