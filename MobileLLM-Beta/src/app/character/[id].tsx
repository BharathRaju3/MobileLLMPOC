/**
 * Create or edit a character (kind=assistant) or a persona (kind=user):
 * picture, name, and what the model should know. A character also has its
 * opening message, scene, example dialogue, system prompt and lorebooks, and
 * can be exported. id "new" creates one; `from` is a note to show after an import.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { deleteAvatar, pickAvatar } from '@/characters/avatar';
import { exportCharacter, MAX_DEFINITION, MAX_NAME } from '@/characters/transfer';
import Avatar from '@/components/Avatar';
import { explain } from '@/components/ChatMenu';
import KeyboardAvoider from '@/components/KeyboardAvoider';
import MadeBy from '@/components/MadeBy';
import { LorebookChecklist, TextPicker } from '@/components/RoleplayPickers';
import { ThemedText } from '@/components/themed-text';
import { Banner, Button, Field, Hint, SectionTitle } from '@/components/ui';
import { estimateTokens } from '@/chat/memory';
import { Spacing } from '@/constants/theme';
import { getDb } from '@/db';
import * as rp from '@/db/roleplay';
import { creatorOf, reminderOf, withCreator, withReminder } from '@/formats/cards';
import { useDiscardGuard } from '@/hooks/use-discard-guard';
import { useTheme } from '@/hooks/use-theme';
import { received } from '@/state/handoff';
import { contextSize, useLibrary } from '@/state/library';
import type { CharacterKind } from '@/types/ChatTypes';

/** Past this share of the chat memory, the character crowds out the conversation itself. */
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
    definitionHint: 'Shared with the model in chats where you use this persona.',
  },
} as const;

export default function CharacterScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id: string; kind?: CharacterKind; from?: string }>();
  const [note] = useState(() => received(params.from)[0]);
  const isNew = params.id === 'new';
  const existing = useLibrary((s) => s.characters.find((c) => c.id === params.id));
  const kind: CharacterKind = existing?.kind ?? (params.kind === 'user' ? 'user' : 'assistant');
  const copy = COPY[kind];
  const { saveCharacter, deleteCharacters } = useLibrary.getState();

  const [initial] = useState({
    name: existing?.name ?? '',
    definition: existing?.definition ?? '',
    greeting: existing?.greeting ?? '',
    scenario: existing?.scenario ?? '',
    examples: existing?.examples ?? '',
    reminder: reminderOf(existing?.cardJson ?? null),
    ...creatorOf(existing?.cardJson ?? null),
    avatarUri: existing?.avatarUri ?? null,
    systemPromptId: existing?.systemPromptId ?? null,
  });
  const [draft, setDraft] = useState(initial);
  const set = (patch: Partial<typeof initial>) => setDraft((d) => ({ ...d, ...patch }));
  const [books, setBooks] = useState<string[] | null>(isNew ? [] : null);
  const [booksChanged, setBooksChanged] = useState(false);
  const [saving, setSaving] = useState(false);

  const existingId = existing?.id;
  useEffect(() => {
    if (!existingId) return;
    void (async () => setBooks(await rp.linkedLorebooks(await getDb(), 'character', existingId)))().catch(
      explain("Couldn't read the lorebooks"),
    );
  }, [existingId]);

  const changed = booksChanged || (Object.keys(initial) as (keyof typeof initial)[]).some((k) => draft[k] !== initial[k]);
  const leaving = useDiscardGuard(changed);

  // Pictures picked on this screen that were never saved get cleaned up on leave.
  const picked = useRef(new Set<string>());
  const saved = useRef<string | null>(null);
  useEffect(() => {
    const pictures = picked.current;
    return () => {
      for (const uri of pictures) if (uri !== saved.current) void deleteAvatar(uri);
    };
  }, []);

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
      set({ avatarUri: uri });
    } catch (e) {
      explain("Couldn't use that picture")(e);
    }
  };

  const save = async () => {
    if (!changed) return router.back();
    if (!draft.name.trim()) return Alert.alert('It needs a name', `Fill in "${copy.nameLabel}" to save.`);
    setSaving(true);
    try {
      const { reminder, author, info, ...fields } = draft;
      const cardJson = withCreator(withReminder(existing?.cardJson ?? null, reminder), author, info);
      const id = await saveCharacter(existing?.id ?? null, kind, { ...fields, cardJson });
      saved.current = draft.avatarUri;
      if (booksChanged && books) await rp.linkLorebooks(await getDb(), 'character', id, books);
      leaving();
      router.back();
    } catch (e) {
      setSaving(false);
      explain("Couldn't save")(e);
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
          onPress: () => {
            leaving();
            router.back();
            void deleteCharacters([existing.id]).catch(explain("Couldn't delete it"));
          },
        },
      ],
    );
  };

  const exportAs = (format: 'png' | 'json') =>
    existing &&
    void exportCharacter(existing, format)
      .then((done) => done && Alert.alert('Character exported', `${existing.name} was saved. Other roleplay apps can open the file.`))
      .catch(explain("Couldn't export the character"));

  const imported = !!note;
  const text = (field: 'definition' | 'greeting' | 'scenario' | 'examples' | 'reminder') => ({
    value: draft[field],
    onChangeText: (value: string) => set({ [field]: value }),
    multiline: true,
    maxLength: MAX_DEFINITION,
    missing: imported && field !== 'examples' && field !== 'reminder' && !draft[field].trim(),
  });

  return (
    <KeyboardAvoider>
      <Stack.Screen options={{ title: isNew ? copy.newTitle : copy.editTitle }} />
      {note && <Banner color="accent" text={note} />}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.avatarRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="Choose a picture" onPress={choosePicture}>
            <Avatar name={draft.name || '?'} uri={draft.avatarUri} size={112} />
            <View style={[styles.cameraBadge, { backgroundColor: theme.accent, borderColor: theme.background }]}>
              <Ionicons name="camera" size={18} color={theme.onAccent} />
            </View>
          </Pressable>
          {draft.avatarUri && (
            <Button title="Remove picture" kind="secondary" icon="trash-outline" onPress={() => set({ avatarUri: null })} />
          )}
        </View>

        <Field
          label={copy.nameLabel}
          value={draft.name}
          onChangeText={(name) => set({ name })}
          placeholder={copy.namePlaceholder}
          maxLength={MAX_NAME}
        />
        <Field
          label={copy.definitionLabel}
          placeholder={copy.definitionPlaceholder}
          hint={copy.definitionHint}
          style={styles.tall}
          {...text('definition')}
        />
        {kind === 'assistant' && (
          <>
            <Field
              label="Opening message"
              placeholder="e.g. *looks up from the map* There you are. We sail at dawn, {{user}}."
              hint="A new chat starts with this. {{user}} becomes your persona's name and {{char}} the character's, in every field."
              {...text('greeting')}
            />
            <Field
              label="Scenario"
              placeholder="e.g. A pirate ship in a storm. You have just come aboard."
              hint="Where you are and what is going on. A chat can pick another one."
              {...text('scenario')}
            />
            <Field
              label="Example dialogue"
              placeholder={'{{user}}: Are you afraid?\n{{char}}: Of the sea? Never. Of what is in it? Always.'}
              hint="Shows the model how the character talks. A few lines work better than a long description."
              {...text('examples')}
            />
            <Field
              label="Reminder"
              placeholder="e.g. Keep replies under three paragraphs. Never speak for {{user}}."
              hint="Repeated to the model right before every reply, so keep it short. Cards call it post-history instructions."
              {...text('reminder')}
            />
          </>
        )}
        <LengthMeter text={[draft.definition, draft.scenario, draft.examples, draft.reminder].join('\n').trim()} />

        {kind === 'assistant' && (
          <>
            <SectionTitle text="System prompt" />
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Hint text="The frame around everything above. The app's own suits most characters." />
              </View>
              <TextPicker
                kind="system_prompts"
                selectedId={draft.systemPromptId}
                onSelect={(systemPromptId) => set({ systemPromptId })}
                noneLabel="App default"
              />
            </View>

            <SectionTitle text="Lorebooks" />
            <Hint text="Facts about the character's world, shown to the model only when the chat mentions them." />
            {books && (
              <LorebookChecklist
                selected={books}
                onChange={(ids) => {
                  setBooks(ids);
                  setBooksChanged(true);
                }}
              />
            )}
          </>
        )}

        {kind === 'assistant' && <MadeBy author={draft.author} info={draft.info} onChange={set} />}

        <Button title="Save" icon="checkmark" onPress={() => void save()} loading={saving} style={styles.save} />

        {existing && kind === 'assistant' && (
          <>
            <SectionTitle text="Share" />
            {changed && <Hint text="Save your changes first to include them." />}
            <View style={styles.buttons}>
              <Button title="Export as picture" kind="secondary" icon="image-outline" disabled={changed} onPress={() => exportAs('png')} />
              <Button title="Export as JSON" kind="secondary" icon="code-slash-outline" disabled={changed} onPress={() => exportAs('json')} />
            </View>
          </>
        )}
        {existing && !existing.builtin && <Button title="Delete" kind="danger" icon="trash-outline" onPress={confirmDelete} />}
      </ScrollView>
    </KeyboardAvoider>
  );
}

/** How much of the model's memory for a chat this text takes up, read before every reply. */
function LengthMeter({ text }: { text: string }) {
  const theme = useTheme();
  const contextTokens = contextSize(useLibrary((s) => s.contextChoice));
  const tokens = estimateTokens(text);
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
          : '. More text gives more detail, but leaves less room for the conversation.'}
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
  tall: { minHeight: 140 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  buttons: { gap: Spacing.two },
  save: { marginTop: Spacing.three },
});
