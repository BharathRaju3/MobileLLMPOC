/**
 * One chat's options ("Chat Options" in Project_Docs/Beta/UI_UX/SiteMap.jpg):
 * its name, who and what is in it, what the model remembers, its own
 * instructions, colour and settings (or the app defaults), and what can be
 * done with the whole chat. Changes apply from the next reply.
 */
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';

import BranchOrigin from '@/components/BranchOrigin';
import CharacterPicker from '@/components/CharacterPicker';
import { chatChanged, confirmDeleteChat, duplicateChat, explain, MAX_TITLE, renameChat, saveChatAsText } from '@/components/ChatMenu';
import ChatSettingsEditor from '@/components/ChatSettingsEditor';
import KeyboardAvoider from '@/components/KeyboardAvoider';
import ModelPicker, { modelDetails } from '@/components/ModelPicker';
import { LorebookChecklist, TextPicker } from '@/components/RoleplayPickers';
import { TextSheet } from '@/components/Sheets';
import { AccentPicker } from '@/components/ThemePickers';
import { ThemedText } from '@/components/themed-text';
import { Button, Field, Hint, IconButton, LinkRow, SectionTitle } from '@/components/ui';
import { turnsToSummarise } from '@/chat/generate';
import { Spacing } from '@/constants/theme';
import { getDb } from '@/db';
import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import * as rp from '@/db/roleplay';
import { useTheme } from '@/hooks/use-theme';
import { useChat } from '@/state/chat';
import { useEngine } from '@/state/engine';
import { useLibrary } from '@/state/library';
import { isAccent } from '@/theme/appearance';
import { activeMessage, type ChatMembers } from '@/types/ChatTypes';

const MAX_INSTRUCTIONS = 4000;
const MAX_SUMMARY = 8000;

export default function ChatSettingsScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const presets = useLibrary((s) => s.presets);
  const defaultSettings = useLibrary((s) => s.defaultSettings);
  const models = useLibrary((s) => s.models);
  const { savePreset, deletePreset } = useLibrary.getState();
  const loadedModelId = useEngine((s) => s.loadedModelId);

  // The chat screen under this one keeps its chat open in the store.
  const chat = useChat((s) => (s.chat?.id === id ? s.chat : null));
  const turns = useChat((s) => s.turns);
  const busy = useChat((s) => s.busy);
  const summarising = useChat((s) => s.summarising);
  const memory = useChat((s) => s.memory);
  const error = useChat((s) => s.error);

  const [members, setMembers] = useState<ChatMembers | null>(null);
  const [books, setBooks] = useState<string[]>([]);
  const [instructions, setInstructions] = useState(chat?.systemPrompt ?? '');
  const [editing, setEditing] = useState<'name' | 'summary' | null>(null);

  const load = useCallback(async () => {
    const db = await getDb();
    setMembers(await repo.getChatMembers(db, id));
    setBooks(await rp.linkedLorebooks(db, 'chat', id));
  }, [id]);
  // On focus: a character or lorebook may have been made on another screen.
  useFocusEffect(
    useCallback(() => {
      void useChat.getState().open(id);
      void load().catch(explain("Couldn't read the chat's settings"));
    }, [id, load]),
  );
  const saved = chat?.systemPrompt;
  useEffect(() => setInstructions(saved ?? ''), [saved]);

  const change = (action: (db: Db) => Promise<void>) =>
    void (async () => {
      await action(await getDb());
      await load();
      await chatChanged();
    })().catch(explain("Couldn't save that"));

  const saveInstructions = () => {
    if (chat && (chat.systemPrompt ?? '') !== instructions.trim()) change((db) => repo.setChatSystemPrompt(db, id, instructions));
  };

  if (!chat || !members) return <View style={{ flex: 1, backgroundColor: theme.background }} />;
  const ownSettings = chat.settings !== null;
  const ready = !!chat.modelId && loadedModelId === chat.modelId;
  const pinned = turns.map((t) => activeMessage(t)).filter((m) => m?.pinned && m.content.trim());
  const canSummarise = turnsToSummarise(chat, turns).length > 0;

  const switchModel = (modelId: string) => {
    const next = models.find((m) => m.id === modelId);
    if (!next || modelId === chat.modelId) return;
    Alert.alert(
      `Switch to ${next.name}?`,
      next.api
        ? `From the next reply on, this whole chat is sent to ${modelDetails(next).split(' · ')[1]}.`
        : 'It reads the whole chat first, so the next reply takes longer to start. It may also write differently.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Switch', onPress: () => void useChat.getState().setModel(modelId).catch(explain("Couldn't switch")) },
      ],
    );
  };

  const summarise = () => {
    const run = () => void useChat.getState().summarise();
    if (!chat.summary) return run();
    Alert.alert('Update the summary?', 'The model rewrites it with what happened since. Your own edits may be reworded.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Update', onPress: run },
    ]);
  };

  const confirmClear = () =>
    Alert.alert('Delete all messages?', "The chat keeps its name and settings. The messages and the summary can't be restored.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete messages', style: 'destructive', onPress: () => change((db) => repo.clearChat(db, id)) },
    ]);

  return (
    <KeyboardAvoider>
      <Stack.Screen options={{ title: 'Chat settings' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <LinkRow icon="create-outline" title={chat.title} subtitle="Rename this chat" onPress={() => setEditing('name')} />
        </View>
        <BranchOrigin />

        <SectionTitle text="In this chat" />
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <View style={styles.row}>
            <ThemedText style={{ flex: 1 }}>Chatting with</ThemedText>
            <CharacterPicker selectedId={members.partner.id} onSelect={(c) => change((db) => repo.setChatMember(db, id, 'partner', c))} />
          </View>
          <View style={[styles.row, styles.divider, { borderColor: theme.border }]}>
            <ThemedText style={{ flex: 1 }}>You are</ThemedText>
            <CharacterPicker kind="user" selectedId={members.user.id} onSelect={(c) => change((db) => repo.setChatMember(db, id, 'user', c))} />
          </View>
          <View style={[styles.row, styles.divider, { borderColor: theme.border }]}>
            <ThemedText style={{ flex: 1 }}>Scenario</ThemedText>
            <TextPicker
              kind="scenarios"
              selectedId={chat.scenarioId}
              onSelect={(s) => change((db) => repo.setChatScenario(db, id, s))}
              noneLabel={members.partner.scenario ? "Character's own" : 'None'}
            />
          </View>
          <View style={[styles.row, styles.divider, { borderColor: theme.border }]}>
            <ThemedText style={{ flex: 1 }}>Model</ThemedText>
            <ModelPicker selectedId={chat.modelId} onSelect={switchModel} />
          </View>
        </View>
        <Hint text="Earlier messages keep who wrote them; new ones use your choice." />

        <SectionTitle text="Memory" />
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <LinkRow
            icon="newspaper-outline"
            title="Summary"
            subtitle={chat.summary ?? 'None yet. It stands in for older messages, so the model keeps the story in mind.'}
            onPress={() => setEditing('summary')}
          />
          {pinned.map((m) => (
            <View key={m!.id} style={[styles.row, styles.divider, { borderColor: theme.border }]}>
              <ThemedText type="small" numberOfLines={2} style={{ flex: 1 }}>
                {m!.content}
              </ThemedText>
              <IconButton icon="close" label="Unpin this message" disabled={busy} onPress={() => void useChat.getState().pin(m!.id, false)} />
            </View>
          ))}
        </View>
        {memory !== null && <Hint text={`Chat memory: ${Math.round(memory * 100)}% full.`} />}
        {!pinned.length && <Hint text="Pin a message from its … menu, and the model never forgets it." />}
        {error && <Hint text={error} color="danger" />}
        {summarising ? (
          <Button title="Stop summarising" kind="secondary" icon="stop" onPress={() => useChat.getState().stop()} />
        ) : (
          <Button title="Summarise now" kind="secondary" icon="sparkles-outline" disabled={busy || !ready || !canSummarise} onPress={summarise} />
        )}
        {!canSummarise ? (
          <Hint text="There is nothing to summarise yet: the newest messages are always kept word for word." />
        ) : (
          !ready && <Hint text="Load this chat's model to summarise." />
        )}

        <SectionTitle text="Lorebooks" />
        <Hint text="Facts the model only sees when the chat mentions them. The character's own lorebooks are always included." />
        <LorebookChecklist selected={books} onChange={(ids) => change((db) => rp.linkLorebooks(db, 'chat', id, ids))} />

        <SectionTitle text="Instructions for this chat" />
        <Field
          label="Your instructions"
          value={instructions}
          onChangeText={setInstructions}
          onBlur={saveInstructions}
          placeholder="e.g. Answer in French. Use metric units."
          multiline
          maxLength={MAX_INSTRUCTIONS}
        />
        <View style={styles.row}>
          <ThemedText style={{ flex: 1 }}>Use a saved prompt</ThemedText>
          <TextPicker
            kind="prompts"
            selectedId={null}
            onSelect={(p) => {
              const prompt = useLibrary.getState().texts.prompts.find((t) => t.id === p);
              if (prompt) change((db) => repo.setChatSystemPrompt(db, id, prompt.content));
            }}
          />
        </View>

        <SectionTitle text="Colour" />
        <AccentPicker
          value={isAccent(chat.accent) ? chat.accent : null}
          onChange={(accent) => change((db) => repo.setChatAccent(db, id, accent))}
          allowDefault
        />

        <SectionTitle text="Replies" />
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <ThemedText>Use app defaults</ThemedText>
            <Hint text={ownSettings ? 'This chat has its own settings.' : 'Change them in Settings, or turn this off to tune this chat.'} />
          </View>
          <Switch
            value={!ownSettings}
            onValueChange={(useDefaults) => change((db) => repo.setChatSettings(db, id, useDefaults ? null : defaultSettings))}
            trackColor={{ true: theme.accent, false: theme.border }}
            accessibilityLabel="Use app defaults"
          />
        </View>
        {ownSettings && (
          <ChatSettingsEditor
            value={chat.settings!}
            onChange={(settings) => change((db) => repo.setChatSettings(db, id, settings))}
            presets={presets}
            onSavePreset={savePreset}
            onDeletePreset={deletePreset}
          />
        )}

        <SectionTitle text="This chat" />
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <LinkRow icon="copy-outline" title="Duplicate" onPress={() => duplicateChat(chat)} />
          <LinkRow divider icon="share-outline" title="Export as text" onPress={() => saveChatAsText(chat)} />
          <LinkRow divider icon="refresh-outline" title="Delete all messages" danger disabled={busy} onPress={confirmClear} />
          <LinkRow divider icon="trash-outline" title="Delete chat" danger onPress={() => confirmDeleteChat(chat, () => router.dismissAll())} />
        </View>
      </ScrollView>

      {editing === 'name' && (
        <TextSheet
          title="Rename chat"
          initial={chat.title}
          maxLength={MAX_TITLE}
          onSave={(title) => void renameChat(chat, title).catch(explain("Couldn't rename the chat"))}
          onClose={() => setEditing(null)}
        />
      )}
      {editing === 'summary' && (
        <TextSheet
          title="What happened so far"
          initial={chat.summary ?? ''}
          multiline
          allowEmpty
          maxLength={MAX_SUMMARY}
          onSave={(text) => change((db) => repo.setChatSummary(db, id, text, chat.summaryUntil))}
          onClose={() => setEditing(null)}
        />
      )}
    </KeyboardAvoider>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  card: { borderRadius: Spacing.three, paddingHorizontal: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 56 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
});
