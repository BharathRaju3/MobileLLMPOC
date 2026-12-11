/**
 * Settings. "Appearance": the app theme and accent (a chat can have its own
 * accent). "New chats": who and what they start with. "Chat defaults": settings
 * for every chat without its own. "Chat memory": how much the model sees, and
 * what happens when a chat outgrows it. "Privacy": the app lock, and what the
 * app does with your chats. Personas live in the Characters tab, under "My personas".
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { CONTEXT_SIZES, type ContextChoice } from '@/chat/memory';
import CharacterPicker from '@/components/CharacterPicker';
import ChatSettingsEditor from '@/components/ChatSettingsEditor';
import ModelPicker from '@/components/ModelPicker';
import { TextPicker } from '@/components/RoleplayPickers';
import { AccentPicker, ThemeModePicker } from '@/components/ThemePickers';
import { ThemedText } from '@/components/themed-text';
import { explain } from '@/components/ChatMenu';
import { Hint, LinkRow, Segmented, Toggle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAppearance } from '@/state/appearance';
import { useEngine } from '@/state/engine';
import { LOCK_TIMES, useLock } from '@/state/lock';
import { BUILTIN_SYSTEM_PROMPT_ID, contextSize, useLibrary, type SummaryMode } from '@/state/library';

const PRIVACY: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string }[] = [
  { icon: 'phone-portrait-outline', text: 'With a model on this phone, replies are written here and your messages are never sent anywhere.' },
  {
    icon: 'cloud-outline',
    text: 'With a cloud model or one on your own computer, the chat is sent there, and only there. Those models and their chats show a cloud or Wi-Fi icon.',
  },
  {
    icon: 'lock-closed-outline',
    text: 'Chats, prompts, characters, personas and API keys are stored encrypted (AES-256), with a key only this app can use.',
  },
  { icon: 'cloud-offline-outline', text: 'Nothing is copied to cloud backups. Uninstalling the app erases your chats, so make a backup file first.' },
  {
    icon: 'shield-checkmark-outline',
    text: 'Downloaded models are checked against their published fingerprint (SHA-256) before use.',
  },
];

const sizeLabel = (tokens: number) => `${Math.round(tokens / 1024)}K`;

/** How much of a chat the model can see. */
function MemoryPicker() {
  const theme = useTheme();
  const choice = useLibrary((s) => s.contextChoice);
  const { contextTokens, loadingModelId } = useEngine();
  const wanted = contextSize(choice);
  const options: ContextChoice[] = ['auto', ...CONTEXT_SIZES];
  return (
    <>
      <View style={styles.chips}>
        {options.map((o) => {
          const selected = o === choice;
          return (
            <Pressable
              key={o}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => void useLibrary.getState().setContextChoice(o)}
              style={[
                styles.chip,
                { borderColor: selected ? theme.accent : theme.border },
                selected && { backgroundColor: theme.accent },
              ]}>
              <ThemedText type="small" style={{ color: selected ? theme.onAccent : theme.text }}>
                {o === 'auto' ? `Auto (${sizeLabel(contextSize('auto'))})` : sizeLabel(o)}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        More memory means the model remembers more of a long chat, and leaves room for long characters. It is reserved
        when the model loads, so it uses more RAM even in short chats.
      </ThemedText>
      {!loadingModelId && contextTokens !== null && contextTokens < wanted && (
        <ThemedText type="small" style={{ color: theme.warning }}>
          The loaded model is running with {sizeLabel(contextTokens)}: that is all it supports, or all that fits in free
          memory.
        </ThemedText>
      )}
    </>
  );
}

const SUMMARIES: { value: SummaryMode; label: string; hint: string }[] = [
  { value: 'ask', label: 'Ask me', hint: 'When a chat gets long, the app offers to summarise its older messages.' },
  { value: 'auto', label: 'Automatic', hint: 'When a chat gets long, its older messages are summarised right after a reply.' },
  { value: 'off', label: 'Never', hint: "The model forgets the oldest messages of a long chat. You can still summarise from the chat's settings." },
];

const LOCK_LABELS = { 0: 'At once', 60: '1 min', 300: '5 min', 900: '15 min' } as const;

/** Who can open the app, and what its preview shows. */
function AppLock() {
  const theme = useTheme();
  const after = useLock((s) => s.after);
  const hideInRecents = useLock((s) => s.hideInRecents);
  const { setAfter, setHideInRecents } = useLock.getState();
  const lock = (seconds: typeof after) => void setAfter(seconds).catch(explain("Couldn't change the lock"));
  return (
    <View style={[styles.card, styles.padded, { backgroundColor: theme.backgroundElement }]}>
      <Toggle label="Lock the app" value={after !== null} onChange={(on) => lock(on ? 60 : null)} />
      <Hint text="Opens with your phone's fingerprint, face or PIN. A reply being written goes on while it is locked." />
      {after !== null && (
        <>
          <ThemedText type="small" style={styles.label}>
            Lock after leaving the app for
          </ThemedText>
          <Segmented
            options={LOCK_TIMES.map((t) => ({ value: String(t), label: LOCK_LABELS[t] }))}
            value={String(after)}
            onChange={(v) => lock(LOCK_TIMES.find((t) => String(t) === v)!)}
          />
        </>
      )}
      <Toggle
        label="Hide chats in recent apps"
        value={hideInRecents}
        onChange={(hide) => void setHideInRecents(hide).catch(explain("Couldn't change that"))}
      />
    </View>
  );
}

/** Who and what a new chat starts with. */
function NewChats() {
  const theme = useTheme();
  const { defaultModelId, lastPartnerId, defaultPersonaId, scenarioId, systemPromptId } = useLibrary();
  const { setDefaultModel, setLastPartner, setDefaultPersona, setScenario, setSystemPrompt } = useLibrary.getState();
  const rows: { label: string; picker: React.ReactNode }[] = [
    { label: 'Model', picker: <ModelPicker selectedId={defaultModelId} onSelect={setDefaultModel} /> },
    { label: 'Character', picker: <CharacterPicker selectedId={lastPartnerId} onSelect={setLastPartner} /> },
    { label: 'You are', picker: <CharacterPicker kind="user" selectedId={defaultPersonaId} onSelect={setDefaultPersona} /> },
    {
      label: 'Scenario',
      picker: <TextPicker kind="scenarios" selectedId={scenarioId} onSelect={setScenario} noneLabel="Character's own" />,
    },
    {
      label: 'System prompt',
      picker: (
        <TextPicker
          kind="system_prompts"
          selectedId={systemPromptId}
          onSelect={(id) => void setSystemPrompt(id ?? BUILTIN_SYSTEM_PROMPT_ID)}
        />
      ),
    },
  ];
  return (
    <View style={[styles.card, styles.rows, { backgroundColor: theme.backgroundElement }]}>
      {rows.map((r, i) => (
        <View key={r.label} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border }]}>
          <ThemedText style={{ flex: 1 }}>{r.label}</ThemedText>
          {r.picker}
        </View>
      ))}
      <LinkRow
        divider
        icon="document-text-outline"
        title="Write your own system prompt"
        onPress={() => router.push({ pathname: '/texts/[kind]', params: { kind: 'system_prompts' } })}
      />
    </View>
  );
}

export default function SettingsScreen() {
  const theme = useTheme();
  const presets = useLibrary((s) => s.presets);
  const defaultSettings = useLibrary((s) => s.defaultSettings);
  const { setDefaultSettings, savePreset, deletePreset } = useLibrary.getState();
  const mode = useAppearance((s) => s.mode);
  const accent = useAppearance((s) => s.accent);
  const summaries = useLibrary((s) => s.summaries);
  const resume = useLibrary((s) => s.resume);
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
      <View style={[styles.card, styles.toggleCard, { backgroundColor: theme.backgroundElement }]}>
        <Toggle label="Open the app on my last chat" value={resume} onChange={(on) => void useLibrary.getState().setResume(on)} />
      </View>

      <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
        New chats
      </ThemedText>
      <NewChats />
      <Hint text="The system prompt is used by every character without its own, in old chats too." />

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
        Chat memory
      </ThemedText>
      <View style={[styles.card, styles.padded, styles.memory, { backgroundColor: theme.backgroundElement }]}>
        <MemoryPicker />
        <ThemedText type="smallBold">Summaries</ThemedText>
        <Segmented options={SUMMARIES} value={summaries} onChange={(m) => void useLibrary.getState().setSummaries(m)} />
        <Hint text={SUMMARIES.find((s) => s.value === summaries)!.hint} />
      </View>

      <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
        Backup
      </ThemedText>
      <View style={[styles.card, styles.rows, { backgroundColor: theme.backgroundElement }]}>
        <LinkRow
          icon="archive-outline"
          title="Backup and restore"
          subtitle="Everything in one file, locked with a password"
          onPress={() => router.push('/backup')}
        />
      </View>

      <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
        Privacy
      </ThemedText>
      <AppLock />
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
  toggleCard: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.one },
  rows: { paddingHorizontal: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 56 },
  padded: { padding: Spacing.three },
  section: { marginTop: Spacing.four },
  label: { marginTop: Spacing.three, marginBottom: Spacing.two },
  memory: { gap: Spacing.three },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center' },
  privacy: { gap: Spacing.three },
  privacyRow: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
});
