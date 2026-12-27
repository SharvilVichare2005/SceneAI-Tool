import { DarkTheme, DefaultTheme, ThemeProvider as NavigationThemeProvider } from 'expo-router';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';

import { ThemeProvider, useTheme } from '@/context/ThemeContext';
import { LanguageProvider } from '@/context/LanguageContext';
import { ApiKeyProvider } from '@/context/ApiKeyContext';

export const unstable_settings = {
  anchor: '(tabs)',
};

function RootLayoutContent() {
  const { colorScheme, isDark } = useTheme();

  return (
    <NavigationThemeProvider value={isDark ? DarkTheme : DefaultTheme}>
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="editor" options={{ headerShown: false }} />
        <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
      </Stack>
      <StatusBar style={'light'} />
    </NavigationThemeProvider>
  );
}

import {Account} from "../components/Account";
export default function RootLayout() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <ApiKeyProvider>
          <Account><RootLayoutContent /></Account>
        </ApiKeyProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}

