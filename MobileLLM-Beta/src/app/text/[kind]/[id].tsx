/**
 * Create or edit a scenario, system prompt or saved prompt. Built-in ones can
 * be copied, not changed. `from` fills in a new one (name, content).
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { MAX_DEFINITION } from '@/characters/transfer';
import { explain } from '@/components/ChatMenu';
import KeyboardAvoider from '@/components/KeyboardAvoider';
import { ThemedText } from '@/components/themed-text';
import { Button, Field, Hint, SectionTitle } from '@/components/ui';
import { PARTS, type Part } from '@/chat/persona';
import { TEXT_COPY, textKind } from '@/constants/texts';
import { Spacing } from '@/constants/theme';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { useDiscardGuard } from '@/hooks/use-discard-guard';
import { useTheme } from '@/hooks/use-theme';
import { handOver, received } from '@/state/handoff';
import { useLibrary } from '@/state/library';

const PART_HELP: Record<Part, string> = {
  character: 'who the character is, with its example dialogue',
  scenario: 'the scenario',
  lorebook: 'the lorebook entries that matter right now',
  persona: 'who you are',
  summary: 'what happened so far',
  pinned: 'the messages you pinned',
  instructions: "the chat's own instructions and the reply length",
};

/** How to write a system prompt, with the placeholders to tap in. */
function Guide({ onInsert, disabled }: { onInsert: (text: string) => void; disabled: boolean }) {
  const theme = useTheme();
  return (
    <>
      <SectionTitle text="How it works" />
      <Hint text="Write how the model should behave, and tap a part below to place it. Parts you leave out are added at the end, so nothing is lost. {{char}} and {{user}} become the two names." />
      {PARTS.map((p) => (
        <Pressable
          key={p}
          accessibilityRole="button"
          accessibilityLabel={`Insert ${p}: ${PART_HELP[p]}`}
          disabled={disabled}
          onPress={() => onInsert(`{{${p}}}`)}
          style={({ pressed }) => [styles.part, { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement }]}>
          <ThemedText type="smallBold" style={{ color: theme.accent }}>{`{{${p}}}`}</ThemedText>
          <ThemedText type="small" style={{ flex: 1, color: theme.textSecondary }}>
            {PART_HELP[p]}
          </ThemedText>
        </Pressable>
      ))}
    </>
  );
}

export default function TextScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ kind: string; id: string; from?: string }>();
  const kind = textKind(params.kind);
  const copy = TEXT_COPY[kind];
  const existing = useLibrary((s) => s.texts[kind].find((t) => t.id === params.id));
  const defaultModelId = useLibrary((s) => s.defaultModelId);
  const { saveText, deleteTexts } = useLibrary.getState();
  const [initial] = useState(() => {
    const [newName = '', newContent = ''] = received(params.from);
    return { name: existing?.name ?? newName, content: existing?.content ?? newContent };
  });
  const [name, setName] = useState(initial.name);
  const [content, setContent] = useState(initial.content);
  const [saving, setSaving] = useState(false);
  const readOnly = !!existing?.builtin;
  const changed = name !== initial.name || content !== initial.content;
  const leaving = useDiscardGuard(changed);

  if (params.id !== 'new' && !existing) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <ThemedText style={{ color: theme.textSecondary }}>This no longer exists.</ThemedText>
      </View>
    );
  }

  const onSave = () => {
    const empty = !name.trim() && !content.trim();
    if (!changed && (existing || empty)) return router.back();
    if (!name.trim()) return Alert.alert('It needs a name', 'Fill in "Name" to save.');
    if (!content.trim()) return Alert.alert('It is still empty', `Fill in "${copy.contentLabel}" to save.`);
    void save(existing?.id ?? null, name);
  };
  const save = async (id: string | null, as: string) => {
    setSaving(true);
    try {
      await saveText(kind, id, as, content);
      leaving();
      router.back();
    } catch (e) {
      setSaving(false);
      explain("Couldn't save")(e);
    }
  };

  const confirmDelete = () =>
    existing &&
    Alert.alert(`Delete "${existing.name}"?`, 'Chats and characters that use it go back to the default.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          leaving();
          router.back();
          void deleteTexts(kind, [existing.id]).catch(explain("Couldn't delete it"));
        },
      },
    ]);

  const startChat = async () => {
    const { lastPartnerId, scenarioId, refresh } = useLibrary.getState();
    const chat = await repo.createChat(await getDb(), { modelId: defaultModelId, partnerId: lastPartnerId, scenarioId });
    await refresh();
    router.push({ pathname: '/chat/[id]', params: { id: chat.id, from: handOver(content) } });
  };

  return (
    <KeyboardAvoider>
      <Stack.Screen options={{ title: existing ? existing.name : copy.create }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {readOnly && <Hint text="This one is built in. Make a copy to change it." />}
        <Field label="Name" value={name} onChangeText={setName} maxLength={60} editable={!readOnly} />
        <Field
          label={copy.contentLabel}
          value={content}
          onChangeText={setContent}
          placeholder={copy.placeholder}
          multiline
          maxLength={MAX_DEFINITION}
          editable={!readOnly}
          style={styles.tall}
        />
        {!readOnly && (
          <Button
            title="Save"
            icon="checkmark"
            loading={saving}
            onPress={onSave}
          />
        )}
        {kind === 'prompts' && existing && (
          <Button
            title="Start a chat with this"
            kind="secondary"
            icon="chatbubble-ellipses-outline"
            disabled={changed || !defaultModelId}
            onPress={() => void startChat().catch(explain("Couldn't start the chat"))}
          />
        )}
        {existing && (
          <Button
            title="Make a copy"
            kind={readOnly ? 'primary' : 'secondary'}
            icon="copy-outline"
            disabled={changed || saving}
            onPress={() => void save(null, `${name} (copy)`)}
          />
        )}
        {existing && !readOnly && <Button title="Delete" kind="danger" icon="trash-outline" onPress={confirmDelete} />}
        {kind === 'system_prompts' && (
          <Guide disabled={readOnly} onInsert={(part) => setContent((c) => (c.trim() ? `${c.trimEnd()}\n\n${part}` : part))} />
        )}
      </ScrollView>
    </KeyboardAvoider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four },
  content: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  tall: { minHeight: 180, maxHeight: 360 },
  part: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 48, padding: Spacing.two, borderRadius: Spacing.two },
});
