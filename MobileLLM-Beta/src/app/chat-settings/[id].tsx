/**
 * One chat's options ("Chat Options" in Project_Docs/Beta/UI_UX/SiteMap.jpg):
 * who you chat with and as, its own instructions, and its settings (or the
 * app defaults), and its own accent colour. Changes apply from the next reply.
 */
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';

import CharacterPicker from '@/components/CharacterPicker';
import ChatSettingsEditor from '@/components/ChatSettingsEditor';
import { AccentPicker } from '@/components/ThemePickers';
import { ThemedText } from '@/components/themed-text';
import type { ChatSettings } from '@/chat/settings';
import { Spacing, type AccentId } from '@/constants/theme';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { useTheme } from '@/hooks/use-theme';
import { useChat } from '@/state/chat';
import { useLibrary } from '@/state/library';
import { isAccent } from '@/theme/appearance';
import type { Chat, ChatMembers, MemberRole } from '@/types/ChatTypes';

export default function ChatSettingsScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const presets = useLibrary((s) => s.presets);
  const defaultSettings = useLibrary((s) => s.defaultSettings);
  const { savePreset, deletePreset, refresh } = useLibrary.getState();

  const [chat, setChat] = useState<Chat | null>(null);
  const [members, setMembers] = useState<ChatMembers | null>(null);
  const [instructions, setInstructions] = useState('');

  const load = useCallback(async () => {
    const db = await getDb();
    const c = await repo.getChat(db, id);
    setChat(c);
    setInstructions(c?.systemPrompt ?? '');
    setMembers(await repo.getChatMembers(db, id));
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  // Keep the open chat screen in step (header, next reply).
  const changed = async () => {
    await load();
    await refresh();
    await useChat.getState().reload();
  };

  const setMember = async (role: MemberRole, characterId: string) => {
    await repo.setChatMember(await getDb(), id, role, characterId);
    await changed();
  };
  const setSettings = async (settings: ChatSettings | null) => {
    await repo.setChatSettings(await getDb(), id, settings);
    await changed();
  };
  const setAccent = async (accent: AccentId | null) => {
    await repo.setChatAccent(await getDb(), id, accent);
    await changed();
  };
  const saveInstructions = async () => {
    if ((chat?.systemPrompt ?? '') === instructions.trim()) return;
    await repo.setChatSystemPrompt(await getDb(), id, instructions);
    await changed();
  };

  if (!chat || !members) return <View style={{ flex: 1, backgroundColor: theme.background }} />;
  const ownSettings = chat.settings !== null;

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'Chat settings' }} />

      <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
        In this chat
      </ThemedText>
      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        <View style={styles.row}>
          <ThemedText style={{ flex: 1 }}>Chatting with</ThemedText>
          <CharacterPicker selectedId={members.partner.id} onSelect={(c) => setMember('partner', c)} />
        </View>
        <View style={[styles.row, styles.divider, { borderColor: theme.border }]}>
          <ThemedText style={{ flex: 1 }}>You are</ThemedText>
          <CharacterPicker kind="user" selectedId={members.user.id} onSelect={(c) => setMember('user', c)} />
        </View>
      </View>
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        Earlier messages keep who wrote them; new ones use your choice.
      </ThemedText>

      <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
        Colour
      </ThemedText>
      <AccentPicker value={isAccent(chat.accent) ? chat.accent : null} onChange={setAccent} allowDefault />

      <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
        Instructions for this chat
      </ThemedText>
      <TextInput
        value={instructions}
        onChangeText={setInstructions}
        onBlur={saveInstructions}
        onEndEditing={saveInstructions}
        placeholder="e.g. Answer in French. Use metric units."
        placeholderTextColor={theme.textSecondary}
        multiline
        maxLength={1000}
        style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }]}
        accessibilityLabel="Instructions for this chat"
      />

      <View style={[styles.row, styles.section]}>
        <View style={{ flex: 1 }}>
          <ThemedText>Use app defaults</ThemedText>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {ownSettings ? 'This chat has its own settings.' : 'Change them in Settings, or turn this off to tune this chat.'}
          </ThemedText>
        </View>
        <Switch
          value={!ownSettings}
          onValueChange={(useDefaults) => setSettings(useDefaults ? null : defaultSettings)}
          trackColor={{ true: theme.accent, false: theme.border }}
          accessibilityLabel="Use app defaults"
        />
      </View>

      {ownSettings && (
        <ChatSettingsEditor
          value={chat.settings!}
          onChange={setSettings}
          presets={presets}
          onSavePreset={savePreset}
          onDeletePreset={deletePreset}
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  section: { marginTop: Spacing.three },
  card: { borderRadius: Spacing.three, paddingHorizontal: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 56 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  input: {
    fontSize: 16,
    borderRadius: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    minHeight: 96,
    textAlignVertical: 'top',
  },
});
