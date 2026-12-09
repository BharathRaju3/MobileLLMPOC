/**
 * Settings. "Appearance": the app theme and accent (a chat can have its own
 * accent). "Chat defaults": settings for every chat without its own.
 * "Privacy": what the app does with your chats. Personas live in the
 * Characters tab, under "My personas".
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import type React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import ChatSettingsEditor from '@/components/ChatSettingsEditor';
import { AccentPicker, ThemeModePicker } from '@/components/ThemePickers';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAppearance } from '@/state/appearance';
import { useLibrary } from '@/state/library';

const PRIVACY: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string }[] = [
  { icon: 'phone-portrait-outline', text: 'Replies are written on this phone. Your messages are never sent anywhere.' },
  {
    icon: 'lock-closed-outline',
    text: 'Chats, prompts, characters and personas are stored encrypted (AES-256), with a key only this app can use.',
  },
  { icon: 'cloud-offline-outline', text: 'Nothing is copied to cloud backups. Uninstalling the app erases your chats.' },
  {
    icon: 'shield-checkmark-outline',
    text: 'Downloaded models are checked against their published fingerprint (SHA-256) before use.',
  },
];

export default function SettingsScreen() {
  const theme = useTheme();
  const presets = useLibrary((s) => s.presets);
  const defaultSettings = useLibrary((s) => s.defaultSettings);
  const { setDefaultSettings, savePreset, deletePreset } = useLibrary.getState();
  const mode = useAppearance((s) => s.mode);
  const accent = useAppearance((s) => s.accent);
  const { setMode, setAccent } = useAppearance.getState();

  return (
    <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={styles.content}>
      <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
        Appearance
      </ThemedText>
      <View style={[styles.card, styles.padded, { backgroundColor: theme.backgroundElement }]}>
        <ThemeModePicker value={mode} onChange={(m) => void setMode(m)} />
        <ThemedText type="small" style={[styles.label, { color: theme.textSecondary }]}>
          Accent
        </ThemedText>
        <AccentPicker value={accent} onChange={(a) => a && void setAccent(a)} />
      </View>
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        A chat can have its own colour: open the chat, then its settings.
      </ThemedText>

      <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
        Chat defaults
      </ThemedText>
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        Used by every chat that hasn&apos;t got its own settings. A chat can override them from its settings button.
      </ThemedText>
      <View style={[styles.card, styles.padded, { backgroundColor: theme.backgroundElement }]}>
        <ChatSettingsEditor
          value={defaultSettings}
          onChange={setDefaultSettings}
          presets={presets}
          onSavePreset={savePreset}
          onDeletePreset={deletePreset}
        />
      </View>

      <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
        Privacy
      </ThemedText>
      <View style={[styles.card, styles.padded, styles.privacy, { backgroundColor: theme.backgroundElement }]}>
        {PRIVACY.map((p) => (
          <View key={p.icon} style={styles.privacyRow}>
            <Ionicons name={p.icon} size={20} color={theme.accent} />
            <ThemedText type="small" style={{ flex: 1 }}>
              {p.text}
            </ThemedText>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  card: { borderRadius: Spacing.three, marginVertical: Spacing.two },
  padded: { padding: Spacing.three },
  section: { marginTop: Spacing.four },
  label: { marginTop: Spacing.three, marginBottom: Spacing.two },
  privacy: { gap: Spacing.three },
  privacyRow: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
});
