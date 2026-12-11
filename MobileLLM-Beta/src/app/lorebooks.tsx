/** The user's lorebooks. They can be imported from SillyTavern, a character card, or a ZIP of several. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';

import { exportLorebooks } from '@/characters/transfer';
import { explain } from '@/components/ChatMenu';
import { confirmDeleteMany, ListTools, NothingFound, SelectionBar, Tick, WithToTop } from '@/components/Lists';
import { ThemedText } from '@/components/themed-text';
import { Button, Hint } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useImport } from '@/hooks/use-import';
import { useList } from '@/hooks/use-list';
import { useSelection } from '@/hooks/use-selection';
import { useTheme } from '@/hooks/use-theme';
import { useLibrary } from '@/state/library';
import { lorebookFilters } from '@/state/lists';

const open = (id: string) => router.push({ pathname: '/lorebook/[id]', params: { id } });

export default function LorebooksScreen() {
  const theme = useTheme();
  const books = useLibrary((s) => s.lorebooks);
  const { importing, start: onImport } = useImport('lorebook');
  const { shown, tools } = useList('lorebooks', books, (b) => ({ ...b, size: b.entryCount }), (b) => `${b.name}\n${b.author}`, lorebookFilters(books));
  const selection = useSelection(shown.map((b) => b.id));
  const [working, setWorking] = useState(false);

  const onDelete = () =>
    confirmDeleteMany(selection.ids.length, 'lorebook', 'lorebooks', 'Characters and chats that use them lose their facts.', async () => {
      await useLibrary.getState().deleteLorebooks(selection.ids);
      selection.clear();
    });
  const onExport = () => {
    const picked = shown.filter((b) => selection.has(b.id));
    setWorking(true);
    void exportLorebooks(picked)
      .then((saved) => {
        if (!saved) return;
        selection.clear();
        Alert.alert('Lorebooks exported', picked.length > 1 ? 'They are in one ZIP file, which this app can import again.' : undefined);
      })
      .catch(explain("Couldn't export them"))
      .finally(() => setWorking(false));
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      {selection.active && <SelectionBar selection={selection} onDelete={onDelete} onExport={onExport} working={working} />}
      <WithToTop>
        {(list) => (
          <FlatList
            {...list}
            contentContainerStyle={styles.content}
            data={shown}
            keyboardShouldPersistTaps="handled"
            keyExtractor={(b) => b.id}
            ListHeaderComponent={
              <View style={styles.header}>
                <Hint text="A lorebook holds facts about a world: people, places, rules. The model sees an entry only when the chat mentions one of its keywords, so a big world takes up little chat memory. Add a lorebook to a character, or to one chat." />
                <Button title="New lorebook" kind="secondary" icon="add" onPress={() => open('new')} />
                <Button title="Import a lorebook" kind="secondary" icon="download-outline" loading={importing} onPress={onImport} />
                {books.length > 0 && <ListTools {...tools} label="Search lorebooks" />}
                {books.length > 0 && shown.length === 0 && <NothingFound what="lorebook" />}
              </View>
            }
            renderItem={({ item }) => {
              const picked = selection.has(item.id);
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${selection.active ? 'Select' : 'Open'} ${item.name}`}
                  accessibilityState={{ selected: picked }}
                  onPress={() => (selection.active ? selection.toggle(item.id) : open(item.id))}
                  onLongPress={() => selection.toggle(item.id)}
                  style={({ pressed }) => [styles.row, { backgroundColor: pressed || picked ? theme.backgroundSelected : theme.backgroundElement }]}>
                  {selection.active ? <Tick on={picked} /> : <Ionicons name="book-outline" size={22} color={theme.textSecondary} />}
                  <View style={{ flex: 1 }}>
                    <ThemedText numberOfLines={1}>{item.name}</ThemedText>
                    <Hint text={`${item.entryCount === 1 ? '1 entry' : `${item.entryCount} entries`}${item.author ? ` · by ${item.author}` : ''}`} />
                  </View>
                </Pressable>
              );
            }}
          />
        )}
      </WithToTop>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  header: { gap: Spacing.two, marginBottom: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 64, padding: Spacing.three, borderRadius: Spacing.three },
});
