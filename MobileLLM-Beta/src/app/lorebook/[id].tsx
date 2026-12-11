/** Create or edit a lorebook. Tap an entry to open it; nothing is stored until Save. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';

import { exportLorebooks } from '@/characters/transfer';
import { explain } from '@/components/ChatMenu';
import KeyboardAvoider from '@/components/KeyboardAvoider';
import MadeBy from '@/components/MadeBy';
import { ThemedText } from '@/components/themed-text';
import { Button, Field, Hint, Toggle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { getDb } from '@/db';
import * as rp from '@/db/roleplay';
import { secondaryOf, withSecondary, type LoreDraft, type Secondary } from '@/formats/cards';
import { useDiscardGuard } from '@/hooks/use-discard-guard';
import { useTheme } from '@/hooks/use-theme';
import { useLibrary } from '@/state/library';

/** An entry while it is edited: its keywords stay as typed. */
type Entry = Omit<LoreDraft, 'keys'> & { id: string; keys: string; secondary: string };

const split = (keys: string) =>
  keys
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
const toDraft = ({ id: _, secondary: __, ...e }: Entry): LoreDraft => ({ ...e, keys: split(e.keys) });
const toEntry = (e: LoreDraft & { id: string }): Entry => {
  const { keys, active } = secondaryOf(e.extraJson);
  return { ...e, keys: e.keys.join(', '), secondary: active ? keys.join(', ') : '' };
};

/** What secondary keywords do. Imported lorebooks can bring the other rules. */
const RULES: Record<Secondary['rule'], string> = {
  any: 'Optional. If filled in, one of these must be in the latest messages too.',
  all: 'All of these must be in the latest messages too.',
  none: 'The entry is left out when one of these is in the latest messages.',
  notAll: 'The entry is left out when all of these are in the latest messages.',
};

function EntryCard({
  entry,
  open,
  onToggle,
  onChange,
  onDelete,
}: {
  entry: Entry;
  open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<Entry>) => void;
  onDelete: () => void;
}) {
  const theme = useTheme();
  const unreachable = entry.enabled && !entry.always && !entry.keys.trim();
  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onToggle} style={styles.cardTop}>
        <View style={{ flex: 1, opacity: entry.enabled ? 1 : 0.5 }}>
          <ThemedText numberOfLines={1}>{entry.name.trim() || entry.keys.trim() || 'New entry'}</ThemedText>
          <Hint
            color={unreachable ? 'warning' : 'textSecondary'}
            text={!entry.enabled ? 'Off' : entry.always ? 'Always included' : unreachable ? 'No keywords: never used' : entry.keys}
          />
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={theme.textSecondary} />
      </Pressable>
      {open && (
        <View style={styles.fields}>
          <Field
            label="Name"
            value={entry.name}
            onChangeText={(name) => onChange({ name })}
            placeholder="Only for you"
            maxLength={80}
            style={{ backgroundColor: theme.background }}
          />
          {!entry.always && (
            <Field
              label="Keywords"
              value={entry.keys}
              onChangeText={(keys) => onChange({ keys })}
              placeholder="e.g. Blackwater, the old harbour"
              hint="Separate them with commas. The entry is used when the latest messages contain one."
              autoCapitalize="none"
              maxLength={1000}
              style={{ backgroundColor: theme.background }}
            />
          )}
          {!entry.always && (
            <Field
              label="Secondary keywords"
              value={entry.secondary}
              onChangeText={(secondary) => onChange({ secondary, extraJson: withSecondary(entry.extraJson, split(secondary)) })}
              placeholder="e.g. night, storm"
              hint={RULES[secondaryOf(entry.extraJson).rule]}
              autoCapitalize="none"
              maxLength={1000}
              style={{ backgroundColor: theme.background }}
            />
          )}
          <Field
            label="What the model should know"
            value={entry.content}
            onChangeText={(content) => onChange({ content })}
            placeholder="e.g. Blackwater is a smugglers' town. Strangers are watched."
            multiline
            maxLength={4000}
            style={{ backgroundColor: theme.background }}
          />
          <Toggle label="Always include" value={entry.always} onChange={(always) => onChange({ always })} />
          <Toggle label="In use" value={entry.enabled} onChange={(enabled) => onChange({ enabled })} />
          <Button title="Delete entry" kind="danger" icon="trash-outline" onPress={onDelete} />
        </View>
      )}
    </View>
  );
}

export default function LorebookScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const [name, setName] = useState('');
  const [made, setMade] = useState({ author: '', info: '' });
  const [entries, setEntries] = useState<Entry[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>(isNew ? 'ready' : 'loading');
  const [changed, setChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const nextId = useRef(0);
  const leaving = useDiscardGuard(changed);

  useEffect(() => {
    if (isNew) return;
    void (async () => {
      const book = await rp.getLorebook(await getDb(), id);
      if (!book) return setState('missing');
      setName(book.name);
      setMade({ author: book.author ?? '', info: book.info ?? '' });
      setEntries(book.entries.map(toEntry));
      setState('ready');
    })().catch(explain("Couldn't open the lorebook"));
  }, [id, isNew]);

  const update = (next: (entries: Entry[]) => Entry[]) => {
    setEntries(next);
    setChanged(true);
  };
  const add = () => {
    const entry: Entry = { id: `new-${nextId.current++}`, name: '', keys: '', secondary: '', content: '', enabled: true, always: false };
    update((all) => [entry, ...all]);
    setOpenId(entry.id);
  };

  const save = async () => {
    if (!changed) return router.back();
    if (!name.trim()) return Alert.alert('It needs a name', 'Name the lorebook to save it.');
    setSaving(true);
    try {
      // An entry nobody wrote anything in is not worth keeping.
      const written = entries.filter((e) => e.name.trim() || e.keys.trim() || e.content.trim());
      await useLibrary.getState().saveLorebook(isNew ? null : id, { name, ...made, entries: written.map(toDraft) });
      leaving();
      router.back();
    } catch (e) {
      setSaving(false);
      explain("Couldn't save")(e);
    }
  };

  const confirmDelete = () =>
    Alert.alert(`Delete "${name}"?`, 'Characters and chats that use it lose its facts.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          leaving();
          router.back();
          void useLibrary.getState().deleteLorebooks([id]).catch(explain("Couldn't delete it"));
        },
      },
    ]);

  if (state !== 'ready') {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        {state === 'missing' && <Hint text="This lorebook no longer exists." />}
      </View>
    );
  }

  return (
    <KeyboardAvoider>
      <Stack.Screen options={{ title: isNew ? 'New lorebook' : 'Edit lorebook' }} />
      <FlatList
        data={entries}
        extraData={openId}
        keyExtractor={(e) => e.id}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={styles.header}>
            <Field
              label="Name"
              value={name}
              onChangeText={(n) => {
                setName(n);
                setChanged(true);
              }}
              placeholder="e.g. The Sunken Isles"
              maxLength={60}
            />
            <Button title="Save" icon="checkmark" loading={saving} onPress={() => void save()} />
            <Button title="Add an entry" kind="secondary" icon="add" onPress={add} />
          </View>
        }
        renderItem={({ item }) => (
          <EntryCard
            entry={item}
            open={item.id === openId}
            onToggle={() => setOpenId((o) => (o === item.id ? null : item.id))}
            onChange={(patch) => update((all) => all.map((e) => (e.id === item.id ? { ...e, ...patch } : e)))}
            onDelete={() => update((all) => all.filter((e) => e.id !== item.id))}
          />
        )}
        ListFooterComponent={
          <View style={styles.header}>
            <MadeBy
              {...made}
              onChange={(patch) => {
                setMade((m) => ({ ...m, ...patch }));
                setChanged(true);
              }}
            />
            {!isNew && (
              <>
                <Button
                  title="Export"
                  kind="secondary"
                  icon="share-outline"
                  disabled={changed}
                  onPress={() =>
                    void exportLorebooks([{ id, name }])
                      .then((done) => done && Alert.alert('Lorebook exported'))
                      .catch(explain("Couldn't export the lorebook"))
                  }
                />
                <Button title="Delete" kind="danger" icon="trash-outline" onPress={confirmDelete} />
              </>
            )}
          </View>
        }
      />
    </KeyboardAvoider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.four },
  content: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  header: { gap: Spacing.two, marginVertical: Spacing.two },
  card: { borderRadius: Spacing.three, paddingHorizontal: Spacing.three },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 60, paddingVertical: Spacing.two },
  fields: { gap: Spacing.two, paddingBottom: Spacing.three },
});
