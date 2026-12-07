import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { UpdateOnResume } from '@/components/app-updates';
import { ErrorBanner } from '@/components/error-banner';
import { InstallHint } from '@/components/install-hint';
import { LaunchScreen, useLaunchUpdate } from '@/components/launch-screen';
import { NotificationRouter } from '@/components/notification-router';
import { OfflineBanner } from '@/components/offline-banner';
import { AppProvider, useApp } from '@/data/store';
import '@/lib/steps-background';
import { colors } from '@/theme';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.bg, primary: colors.green, text: colors.text, border: colors.border },
};

function Root() {
  const { hydrated } = useApp();
  const launch = useLaunchUpdate();
  if (!hydrated || !launch.ready) return <LaunchScreen phase={launch.phase} />;
  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />
      <ErrorBanner />
      <OfflineBanner />
      <UpdateOnResume />
      <NotificationRouter />
      <InstallHint />
    </>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider value={theme}>
      <AppProvider>
        <StatusBar style="light" />
        <Root />
      </AppProvider>
    </ThemeProvider>
  );
}
