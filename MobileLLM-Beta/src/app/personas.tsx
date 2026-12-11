/**
 * My personas: who you are in a chat. New chats use the one marked with a dot.
 * Reached from the top of the Characters tab.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import Avatar from '@/components/Avatar';
import { explain } from '@/components/ChatMenu';
import { confirmDeleteMany, ListTools, NothingFound, SelectionBar, Tick, WithToTop } from '@/components/Lists';
import { ThemedText } from '@/components/themed-text';
import { Button, Hint, IconButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useList } from '@/hooks/use-list';
import { useSelection } from '@/hooks/use-selection';
import { useTheme } from '@/hooks/use-theme';
import { useLibrary } from '@/state/library';

export default function PersonasScreen() {
  const theme = useTheme();
  const all = useLibrary((s) => s.characters);
  const defaultPersonaId = useLibrary((s) => s.defaultPersonaId);
  const setDefaultPersona = useLibrary((s) => s.setDefaultPersona);
  const personas = all.filter((c) => c.kind === 'user');
  const { shown, tools } = useList('personas', personas, (p) => p, (p) => `${p.name}\n${p.definition}`);
  const selection = useSelection(shown.filter((p) => !p.builtin).map((p) => p.id));

  const onDelete = () =>
    confirmDeleteMany(selection.ids.length, 'persona', 'personas', 'Chats that use them switch to the built-in one. Your messages stay.', async () => {
      await useLibrary.getState().deleteCharacters(selection.ids);
      selection.clear();
    });

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      {selection.active && <SelectionBar selection={selection} onDelete={onDelete} />}
      <WithToTop>
        {(list) => (
          <FlatList
            {...list}
            contentContainerStyle={styles.content}
            data={shown}
            keyboardShouldPersistTaps="handled"
            keyExtractor={(p) => p.id}
            ListHeaderComponent={
              <View style={styles.header}>
                <Hint text="Who the model is talking with. New chats use the persona marked with a dot; you can have one for work, one for study, and so on. A chat can switch persona from its settings." />
                <Button
                  title="New persona"
                  kind="secondary"
                  icon="add"
                  onPress={() => router.push({ pathname: '/character/[id]', params: { id: 'new', kind: 'user' } })}
                />
                {personas.length > 1 && <ListTools {...tools} label="Search personas" />}
                {shown.length === 0 && <NothingFound what="persona" />}
              </View>
            }
            renderItem={({ item: p }) => {
              const isDefault = p.id === defaultPersonaId;
              const picked = selection.has(p.id);
              return (
                <View style={[styles.row, { backgroundColor: picked ? theme.backgroundSelected : theme.backgroundElement }]}>
                  <Pressable
                    accessibilityRole={selection.active ? 'button' : 'radio'}
                    accessibilityState={selection.active ? { selected: picked, disabled: p.builtin } : { checked: isDefault }}
                    accessibilityLabel={selection.active ? `Select ${p.name}` : `Use ${p.name} for new chats`}
                    onPress={() => (selection.active ? selection.toggle(p.id) : void setDefaultPersona(p.id).catch(explain("Couldn't save that")))}
                    onLongPress={() => selection.toggle(p.id)}
                    style={[styles.main, selection.active && p.builtin && { opacity: 0.5 }]}>
                    {selection.active ? (
                      <Tick on={picked} />
                    ) : (
                      <Ionicons
                        name={isDefault ? 'radio-button-on' : 'radio-button-off'}
                        size={22}
                        color={isDefault ? theme.accent : theme.textSecondary}
                      />
                    )}
                    <Avatar name={p.name} uri={p.avatarUri} size={40} />
                    <View style={{ flex: 1 }}>
                      <ThemedText numberOfLines={1}>{p.name}</ThemedText>
                      <ThemedText type="small" numberOfLines={1} style={{ color: theme.textSecondary }}>
                        {p.definition || 'Nothing shared with the model yet'}
                      </ThemedText>
                    </View>
                  </Pressable>
                  {!selection.active && (
                    <IconButton
                      icon="create-outline"
                      label={`Edit ${p.name}`}
                      onPress={() => router.push({ pathname: '/character/[id]', params: { id: p.id } })}
                    />
                  )}
                </View>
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
  header: { gap: Spacing.three, marginBottom: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: Spacing.one, borderRadius: Spacing.three },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: Spacing.three },
});
