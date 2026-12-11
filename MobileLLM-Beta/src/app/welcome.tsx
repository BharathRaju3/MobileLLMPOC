/** The first run: what the app does, who you are, and getting a model. Every step can be skipped. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, type Href } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { explain } from '@/components/ChatMenu';
import { ThemedText } from '@/components/themed-text';
import { Button, Field, Hint, type IconName } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import * as repo from '@/db/repo';
import { useTheme } from '@/hooks/use-theme';
import { deviceSummary } from '@/models/manage';
import { useLibrary } from '@/state/library';

const POINTS: { icon: IconName; text: string }[] = [
  { icon: 'phone-portrait-outline', text: 'AI models run on your phone, even without internet. Chats with them never leave it.' },
  { icon: 'people-outline', text: 'Create characters, or import them from other apps, and play in the worlds you build.' },
  { icon: 'cloud-outline', text: 'You can also connect a cloud service or your own computer. The app always shows when a chat goes there.' },
];

export default function WelcomeScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');

  const finish = async (next: Href) => {
    await useLibrary.getState().finishOnboarding();
    router.replace(next);
  };
  const leave = (next: Href) => void finish(next).catch(explain("Couldn't continue"));

  const savePersona = async () => {
    if (name.trim() || about.trim()) {
      const you = { name: name.trim() || 'You', definition: about.trim() };
      await useLibrary.getState().saveCharacter(repo.BUILTIN_USER_ID, 'user', you);
    }
    setStep(2);
  };

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.five, paddingBottom: insets.bottom + Spacing.four }]}
      keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ headerShown: false }} />
      <Hint text={`${step + 1} of 3`} />

      {step === 0 && (
        <>
          <ThemedText type="subtitle" accessibilityRole="header">
            Welcome to MobileLLM
          </ThemedText>
          {POINTS.map((p) => (
            <View key={p.icon} style={styles.point}>
              <Ionicons name={p.icon} size={26} color={theme.accent} />
              <ThemedText style={{ flex: 1 }}>{p.text}</ThemedText>
            </View>
          ))}
          <Button title="Next" onPress={() => setStep(1)} />
          <Button title="Skip the introduction" kind="secondary" onPress={() => leave('/')} />
          <Button title="Restore a backup" kind="secondary" onPress={() => router.push('/backup')} />
        </>
      )}

      {step === 1 && (
        <>
          <ThemedText type="subtitle" accessibilityRole="header">
            Who are you?
          </ThemedText>
          <Hint text="Characters can call you by your name. This is your first persona; you can change it or add others in the Characters tab." />
          <Field label="Your name" value={name} onChangeText={setName} placeholder="Optional" maxLength={40} />
          <Field
            label="About you"
            value={about}
            onChangeText={setAbout}
            placeholder="Optional. What should a character know about you?"
            multiline
            maxLength={1000}
          />
          <Button title="Next" onPress={() => void savePersona().catch(explain("Couldn't save"))} />
          <Button title="Back" kind="secondary" onPress={() => setStep(0)} />
        </>
      )}

      {step === 2 && (
        <>
          <ThemedText type="subtitle" accessibilityRole="header">
            Get a model
          </ThemedText>
          <ThemedText>
            A model is the AI that writes the replies. The Models tab shows which ones suit this phone ({deviceSummary().label}). They
            are big files, so use Wi-Fi.
          </ThemedText>
          <Button title="Choose a model" icon="download-outline" onPress={() => leave('/models')} />
          <Button title="Look around first" kind="secondary" onPress={() => leave('/')} />
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.four, gap: Spacing.three, flexGrow: 1 },
  point: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
});
