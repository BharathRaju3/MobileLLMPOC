import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';

import LockScreen from '@/components/LockScreen';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { eraseDatabase, getDb, LockedDatabaseError } from '@/db';
import { CATALOG } from '@/models/catalog';
import { reconcileModels } from '@/models/manage';
import * as repo from '@/db/repo';
import { useResolvedTheme } from '@/hooks/use-theme';
import { useAppearance } from '@/state/appearance';
import { useLibrary } from '@/state/library';
import { useLock, watchLock } from '@/state/lock';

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
  const db = await getDb();
  await useLock.getState().load(); // before anything is shown
  await useAppearance.getState().load().catch((e) => console.warn('[startup] theme load failed', e));
  await reconcileModels(CATALOG).catch((e) => console.warn('[startup] model reconcile failed', e));
  // Chats opened and left without a message (e.g. the app was killed first).
  await repo.deleteEmptyChats(db).catch((e) => console.warn('[startup] empty-chat sweep failed', e));
  await useLibrary.getState().refresh();
  console.log(`[perf] startup_ms=${Date.now() - started}`);
}

export default function RootLayout() {
  const { dark, colors } = useResolvedTheme();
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
  useEffect(watchLock, []);

  const navTheme = dark ? DarkTheme : DefaultTheme;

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
      value={{
        ...navTheme,
        colors: {
          ...navTheme.colors,
          background: colors.background,
          card: colors.background,
          primary: colors.accent,
          text: colors.text,
          border: colors.border,
        },
      }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {state === 'ready' ? (
        <Stack screenOptions={{ contentStyle: { backgroundColor: colors.background } }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="chat/[id]" options={{ title: '' }} />
          <Stack.Screen name="character/[id]" options={{ title: '' }} />
          <Stack.Screen name="settings" options={{ title: 'Settings' }} />
          <Stack.Screen name="personas" options={{ title: 'My personas' }} />
          <Stack.Screen name="chat-settings/[id]" options={{ title: 'Chat settings' }} />
          <Stack.Screen name="start/[id]" options={{ title: 'New chat' }} />
          <Stack.Screen name="texts/[kind]" options={{ title: '' }} />
          <Stack.Screen name="text/[kind]/[id]" options={{ title: '' }} />
          <Stack.Screen name="lorebooks" options={{ title: 'Lorebooks' }} />
          <Stack.Screen name="lorebook/[id]" options={{ title: '' }} />
          <Stack.Screen name="api-model/[id]" options={{ title: '' }} />
          <Stack.Screen name="server" options={{ title: 'Share a model' }} />
          <Stack.Screen name="backup" options={{ title: 'Backup and restore' }} />
          <Stack.Screen name="welcome" options={{ headerShown: false }} />
        </Stack>
      ) : state instanceof Error ? (
        <View style={[styles.center, { backgroundColor: colors.background }]}>
          <ThemedText type="smallBold">MobileLLM couldn’t open its storage.</ThemedText>
          <ThemedText type="small" style={{ color: colors.textSecondary, textAlign: 'center' }}>
            {state.message}
          </ThemedText>
          <Button title="Try again" onPress={boot} />
          {state instanceof LockedDatabaseError && (
            <Button
              title="Erase and start over"
              kind="secondary"
              onPress={() =>
                Alert.alert(
                  'Erase all chats?',
                  'Every chat, character, persona and setting is deleted. Downloaded models are kept.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Erase', style: 'destructive', onPress: () => void eraseDatabase().then(boot) },
                  ],
                )
              }
            />
          )}
        </View>
      ) : (
        <View style={{ flex: 1, backgroundColor: colors.background }} />
      )}
      <LockScreen />
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.three, padding: Spacing.four },
});
