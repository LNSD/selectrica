import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ClientProvider } from '../client/provider';
import { Text } from '../design/text';
import { ThemeProvider, useTheme } from '../design/theme';

/** Every screen on the theme's background, with the app bar in its colours and Inter (adr-016). */
const Screens = () => {
  const { colors, mode, reduceMotion } = useTheme();
  return (
    <>
      <StatusBar style={mode === 'D' || mode === 'DH' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.textPrimary,
          // The title is the design system's Headline, so it grows with the phone's text size (adr-016 decision 5); the
          // native header would draw it at a fixed size.
          headerTitle: ({ children }) => (
            <Text variant="headline" role="heading">
              {children}
            </Text>
          ),
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
          // Under reduced motion, moving between screens is a cross-fade (adr-016 decision 12).
          animation: reduceMotion ? 'fade' : 'default',
        }}
      />
    </>
  );
};

export default function RootLayout() {
  return (
    <ThemeProvider>
      <ClientProvider>
        <Screens />
      </ClientProvider>
    </ThemeProvider>
  );
}
