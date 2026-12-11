/**
 * Create or edit a character (kind=assistant) or a persona (kind=user):
 * picture, name, and what the model should know. id "new" creates one.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { deleteAvatar, pickAvatar } from '@/characters/avatar';
import Avatar from '@/components/Avatar';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';
import { estimateTokens } from '@/chat/memory';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { contextSize, useLibrary } from '@/state/library';
import type { CharacterKind } from '@/types/ChatTypes';

/** Only what is written takes up memory, so the limit can be generous; LengthMeter shows the cost. */
const MAX_DEFINITION = 12000;
/** Past this share of the chat memory, the definition crowds out the conversation itself. */
const WARN_SHARE = 0.25;

const COPY = {
  assistant: {
    newTitle: 'New character',
    editTitle: 'Edit character',
    nameLabel: 'Name',
    namePlaceholder: 'e.g. Ada',
    definitionLabel: 'Personality and instructions',
    definitionPlaceholder:
      'e.g. A patient maths tutor. Explains step by step, asks what I already know, and checks I understood.',
    definitionHint: 'The model reads this before every reply in chats with this character.',
  },
  user: {
    newTitle: 'New persona',
    editTitle: 'Edit persona',
    nameLabel: 'Your name',
    namePlaceholder: 'e.g. Sam',
    definitionLabel: 'About you',
    definitionPlaceholder: "e.g. I'm a mechanical engineer. I like short, practical answers.",
    definitionHint: 'Shared with the model in chats where you use this persona. It never leaves your phone.',
  },
} as const;

export default function CharacterScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id: string; kind?: CharacterKind }>();
  const isNew = params.id === 'new';
  const existing = useLibrary((s) => s.characters.find((c) => c.id === params.id));
  const kind: CharacterKind = existing?.kind ?? (params.kind === 'user' ? 'user' : 'assistant');
  const copy = COPY[kind];
  const { saveCharacter, deleteCharacter } = useLibrary.getState();

  const [name, setName] = useState(existing?.name ?? '');
  const [definition, setDefinition] = useState(existing?.definition ?? '');
  const [avatarUri, setAvatarUri] = useState<string | null>(existing?.avatarUri ?? null);
  const [saving, setSaving] = useState(false);

  // Pictures picked on this screen that were never saved get cleaned up on leave.
  const picked = useRef(new Set<string>());
  const saved = useRef<string | null>(null);
  useEffect(
    () => () => {
      for (const uri of picked.current) if (uri !== saved.current) void deleteAvatar(uri);
    },
    [],
  );

  if (!isNew && !existing) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <ThemedText style={{ color: theme.textSecondary }}>This character no longer exists.</ThemedText>
      </View>
    );
  }

  const choosePicture = async () => {
    try {
      const uri = await pickAvatar();
      if (!uri) return;
      picked.current.add(uri);
      setAvatarUri(uri);
    } catch (e) {
      Alert.alert("Couldn't use that picture", e instanceof Error ? e.message : String(e));
    }
  };

  const canSave = name.trim().length > 0 && !saving;
  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await saveCharacter(existing?.id ?? null, kind, { name, definition, avatarUri });
      saved.current = avatarUri;
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert("Couldn't save", e instanceof Error ? e.message : String(e));
    }
  };

  const confirmDelete = () => {
    if (!existing) return;
    Alert.alert(
      `Delete ${existing.name}?`,
      kind === 'user'
        ? 'Chats using this persona switch to "You". Your messages stay.'
        : 'Chats with this character switch to the built-in Assistant. Their messages stay.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteCharacter(existing.id);
            router.back();
          },
        },
      ],
    );
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: theme.background }} behavior="padding">
      <Stack.Screen options={{ title: isNew ? copy.newTitle : copy.editTitle }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.avatarRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="Choose a picture" onPress={choosePicture}>
            <Avatar name={name || '?'} uri={avatarUri} size={112} />
            <View style={[styles.cameraBadge, { backgroundColor: theme.accent, borderColor: theme.background }]}>
              <Ionicons name="camera" size={18} color={theme.onAccent} />
            </View>
          </Pressable>
          {avatarUri && (
            <Button title="Remove picture" kind="secondary" icon="trash-outline" onPress={() => setAvatarUri(null)} />
          )}
        </View>

        <ThemedText type="smallBold" style={styles.label}>
          {copy.nameLabel}
        </ThemedText>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder={copy.namePlaceholder}
          placeholderTextColor={theme.textSecondary}
          maxLength={40}
          style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }]}
          accessibilityLabel={copy.nameLabel}
        />

        <ThemedText type="smallBold" style={styles.label}>
          {copy.definitionLabel}
        </ThemedText>
        <TextInput
          value={definition}
          onChangeText={setDefinition}
          placeholder={copy.definitionPlaceholder}
          placeholderTextColor={theme.textSecondary}
          multiline
          maxLength={MAX_DEFINITION}
          style={[styles.input, styles.multiline, { color: theme.text, backgroundColor: theme.backgroundElement }]}
          accessibilityLabel={copy.definitionLabel}
        />
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          {copy.definitionHint}
        </ThemedText>
        <LengthMeter text={definition} />

        <Button title="Save" icon="checkmark" onPress={save} disabled={!canSave} loading={saving} style={styles.save} />
        {existing && !existing.builtin && <Button title="Delete" kind="danger" icon="trash-outline" onPress={confirmDelete} />}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** How much of the model's memory for a chat this text takes up, read before every reply. */
function LengthMeter({ text }: { text: string }) {
  const theme = useTheme();
  const contextTokens = contextSize(useLibrary((s) => s.contextChoice));
  const tokens = estimateTokens(text.trim());
  if (tokens === 0) return null;
  const share = tokens / contextTokens;
  const heavy = share > WARN_SHARE;
  const color = heavy ? theme.warning : theme.accent;
  return (
    <View accessible accessibilityLabel={`About ${tokens} tokens, ${Math.round(share * 100)} percent of the chat memory`}>
      <View style={[styles.meterTrack, { backgroundColor: theme.backgroundElement }]}>
        <View style={[styles.meterFill, { width: `${Math.min(100, share * 100)}%`, backgroundColor: color }]} />
      </View>
      <ThemedText type="small" style={{ color: heavy ? theme.warning : theme.textSecondary }}>
        ≈ {tokens} tokens · {Math.round(share * 100)}% of the chat memory
        {heavy
          ? '. That leaves less room for the conversation, so older messages are forgotten sooner, and the first reply takes longer. Shorten it, or raise "Chat memory" in Settings.'
          : '. A longer definition gives more detail, but leaves less room for the conversation.'}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  meterTrack: { height: 4, borderRadius: 2, overflow: 'hidden', marginTop: Spacing.one, marginBottom: 2 },
  meterFill: { height: 4, borderRadius: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four },
  content: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  avatarRow: { alignItems: 'center', gap: Spacing.three, marginVertical: Spacing.three },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { marginTop: Spacing.two },
  input: { fontSize: 16, borderRadius: Spacing.three, paddingHorizontal: Spacing.three, paddingVertical: 12, minHeight: 48 },
  multiline: { minHeight: 140, maxHeight: 280, textAlignVertical: 'top' },
  save: { marginTop: Spacing.three },
});
