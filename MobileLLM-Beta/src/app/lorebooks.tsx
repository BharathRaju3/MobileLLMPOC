/** The user's lorebooks. They can be imported from SillyTavern or a character card. */
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { importLorebook } from '@/characters/transfer';
import { explain } from '@/components/ChatMenu';
import { Button, Hint, LinkRow } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLibrary } from '@/state/library';

const open = (id: string) => router.push({ pathname: '/lorebook/[id]', params: { id } });

export default function LorebooksScreen() {
  const theme = useTheme();
  const books = useLibrary((s) => s.lorebooks);
  const [importing, setImporting] = useState(false);

  const onImport = async () => {
    setImporting(true);
    try {
      const id = await importLorebook();
      if (id) open(id);
    } catch (e) {
      explain("Couldn't import that file")(e);
    } finally {
      setImporting(false);
    }
  };

  return (
    <FlatList
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.content}
      data={books}
      keyExtractor={(b) => b.id}
      ListHeaderComponent={
        <View style={styles.header}>
          <Hint text="A lorebook holds facts about a world: people, places, rules. The model sees an entry only when the chat mentions one of its keywords, so a big world takes up little chat memory. Add a lorebook to a character, or to one chat." />
          <Button title="New lorebook" kind="secondary" icon="add" onPress={() => open('new')} />
          <Button title="Import a lorebook" kind="secondary" icon="download-outline" loading={importing} onPress={() => void onImport()} />
        </View>
      }
      renderItem={({ item }) => (
        <View style={[styles.row, { backgroundColor: theme.backgroundElement }]}>
          <LinkRow
            icon="book-outline"
            title={item.name}
            subtitle={item.entryCount === 1 ? '1 entry' : `${item.entryCount} entries`}
            onPress={() => open(item.id)}
          />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  header: { gap: Spacing.two, marginBottom: Spacing.two },
  row: { paddingHorizontal: Spacing.three, borderRadius: Spacing.three },
});
