/** Covers the whole app while it is locked (src/state/lock.ts). */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect } from 'react';
import { BackHandler, Modal, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Hint } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLock } from '@/state/lock';

const warn = (e: unknown) => console.warn('[lock]', e instanceof Error ? e.message : e);

function Locked() {
  const theme = useTheme();
  const { unlock } = useLock.getState();
  // Ask once by itself. After a cancel, the button asks again.
  useEffect(() => void unlock().catch(warn), [unlock]);
  return (
    // A window of its own, so it also covers menus and editors that were left open.
    <Modal visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => BackHandler.exitApp()}>
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <Ionicons name="lock-closed" size={48} color={theme.accent} />
        <ThemedText type="smallBold">MobileLLM is locked</ThemedText>
        <Hint text="Use your phone's fingerprint, face or PIN." />
        <Button title="Unlock" icon="lock-open-outline" onPress={() => void unlock().catch(warn)} />
      </View>
    </Modal>
  );
}

export default function LockScreen() {
  const theme = useTheme();
  const status = useLock((s) => s.status);
  if (status === 'open') return null;
  return (
    <>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.background }]} />
      {status === 'locked' && <Locked />}
    </>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.three, padding: Spacing.four },
});
