import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { getDb } from '@/db';
import { CATALOG } from '@/models/catalog';
import { reconcileModels } from '@/models/manage';
import { useLibrary } from '@/state/library';

SplashScreen.preventAutoHideAsync().catch(() => {});

async function start(): Promise<void> {
  const started = Date.now();
  await getDb();
  await reconcileModels(CATALOG).catch((e) => console.warn('[startup] model reconcile failed', e));
  await useLibrary.getState().refresh();
  console.log(`[perf] startup_ms=${Date.now() - started}`);
}

export default function RootLayout() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = Colors[scheme];
  const [state, setState] = useState<'loading' | 'ready' | Error>('loading');

  const boot = () => {
    setState('loading');
    start()
      .then(() => setState('ready'))
      .catch((e) => setState(e instanceof Error ? e : new Error(String(e))))
      .finally(() => SplashScreen.hideAsync().catch(() => {}));
  };
  useEffect(boot, []);

  const navTheme = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <ThemeProvider
      value={{ ...navTheme, colors: { ...navTheme.colors, background: colors.background, card: colors.background, primary: colors.accent } }}>
      <StatusBar style="auto" />
      {state === 'ready' ? (
        <Stack screenOptions={{ contentStyle: { backgroundColor: colors.background } }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="chat/[id]" options={{ title: '' }} />
        </Stack>
      ) : state instanceof Error ? (
        <View style={[styles.center, { backgroundColor: colors.background }]}>
          <ThemedText type="smallBold">MobileLLM couldn’t open its storage.</ThemedText>
          <ThemedText type="small" style={{ color: colors.textSecondary, textAlign: 'center' }}>
            {state.message}
          </ThemedText>
          <Button title="Try again" onPress={boot} />
        </View>
      ) : (
        <View style={{ flex: 1, backgroundColor: colors.background }} />
      )}
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.three, padding: Spacing.four },
});
