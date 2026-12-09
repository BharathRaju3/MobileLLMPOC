import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, useColorScheme, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { getDb } from '@/db';
import { CATALOG } from '@/models/catalog';
import { reconcileModels } from '@/models/manage';
import { useLibrary } from '@/state/library';

SplashScreen.preventAutoHideAsync().catch(() => {});

/**
 * NFR #46: Android 12+ only, failing gracefully with a clear message below it.
 * (The APK's minSdk stays at LiteRT-LM's 26, so the native libraries agree on
 * one API level; the app itself refuses to run below Android 12.)
 */
const MIN_ANDROID_API = 31;
const unsupportedAndroid = Platform.OS === 'android' && Number(Platform.Version) < MIN_ANDROID_API;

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
    if (unsupportedAndroid) {
      SplashScreen.hideAsync().catch(() => {});
      return;
    }
    setState('loading');
    start()
      .then(() => setState('ready'))
      .catch((e) => setState(e instanceof Error ? e : new Error(String(e))))
      .finally(() => SplashScreen.hideAsync().catch(() => {}));
  };
  useEffect(boot, []);

  const navTheme = scheme === 'dark' ? DarkTheme : DefaultTheme;

  if (unsupportedAndroid) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ThemedText type="smallBold">MobileLLM needs Android 12 or newer</ThemedText>
        <ThemedText type="small" style={{ color: colors.textSecondary, textAlign: 'center' }}>
          Running AI models on the phone needs newer system features. If an update to Android 12 or later is
          available for your phone, install it and open MobileLLM again.
        </ThemedText>
      </View>
    );
  }

  return (
    <ThemeProvider
      value={{ ...navTheme, colors: { ...navTheme.colors, background: colors.background, card: colors.background, primary: colors.accent } }}>
      <StatusBar style="auto" />
      {state === 'ready' ? (
        <Stack screenOptions={{ contentStyle: { backgroundColor: colors.background } }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="chat/[id]" options={{ title: '' }} />
          <Stack.Screen name="character/[id]" options={{ title: '' }} />
          <Stack.Screen name="settings" options={{ title: 'Settings' }} />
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
