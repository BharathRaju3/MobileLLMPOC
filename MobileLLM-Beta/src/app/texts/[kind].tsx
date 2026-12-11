/** The user's scenarios, system prompts or saved prompts: three lists that work the same. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { explain } from '@/components/ChatMenu';
import { confirmDeleteMany, ListTools, NothingFound, SelectionBar, Tick, WithToTop } from '@/components/Lists';
import { ThemedText } from '@/components/themed-text';
import { Button, Hint } from '@/components/ui';
import { TEXT_COPY, textKind } from '@/constants/texts';
import { Spacing } from '@/constants/theme';
import { useList } from '@/hooks/use-list';
import { useSelection } from '@/hooks/use-selection';
import { useTheme } from '@/hooks/use-theme';
import { useLibrary } from '@/state/library';
import { textContent } from '@/state/lists';

export default function TextsScreen() {
  const theme = useTheme();
  const kind = textKind(useLocalSearchParams<{ kind: string }>().kind);
  const copy = TEXT_COPY[kind];
  const texts = useLibrary((s) => s.texts[kind]);
  const systemPromptId = useLibrary((s) => s.systemPromptId);
  const setSystemPrompt = useLibrary((s) => s.setSystemPrompt);
  const hasDefault = kind === 'system_prompts';
  const { shown, tools } = useList(kind, texts, (t) => t, textContent);
  const selection = useSelection(shown.filter((t) => !t.builtin).map((t) => t.id));
  const name = copy.title.toLowerCase();

  const onDelete = () =>
    confirmDeleteMany(
      selection.ids.length,
      name.replace(/s$/, ''),
      name,
      kind === 'prompts' ? 'Messages you made from them stay.' : 'Characters and chats that use them go back to the default.',
      async () => {
        await useLibrary.getState().deleteTexts(kind, selection.ids);
        selection.clear();
      },
    );

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: copy.title }} />
      {selection.active && <SelectionBar selection={selection} onDelete={onDelete} />}
      <WithToTop>
        {(list) => (
          <FlatList
            {...list}
            contentContainerStyle={styles.content}
            data={shown}
            keyboardShouldPersistTaps="handled"
            keyExtractor={(t) => t.id}
            ListHeaderComponent={
              <View style={styles.header}>
                <Hint text={copy.about} />
                <Button
                  title={copy.create}
                  kind="secondary"
                  icon="add"
                  onPress={() => router.push({ pathname: '/text/[kind]/[id]', params: { kind, id: 'new' } })}
                />
                {texts.length > 0 && <ListTools {...tools} label={`Search ${name}`} />}
                {texts.length > 0 && shown.length === 0 && <NothingFound what={name.replace(/s$/, '')} />}
              </View>
            }
            renderItem={({ item }) => {
              const isDefault = item.id === systemPromptId;
              const picked = selection.has(item.id);
              return (
                <View style={[styles.row, { backgroundColor: picked ? theme.backgroundSelected : theme.backgroundElement }]}>
                  {selection.active ? (
                    <View style={[styles.radio, item.builtin && { opacity: 0.3 }]}>
                      <Tick on={picked} />
                    </View>
                  ) : (
                    hasDefault && (
                      <Pressable
                        accessibilityRole="radio"
                        accessibilityState={{ checked: isDefault }}
                        accessibilityLabel={`Use ${item.name} as the app's system prompt`}
                        hitSlop={8}
                        onPress={() => void setSystemPrompt(item.id).catch(explain("Couldn't save that"))}
                        style={styles.radio}>
                        <Ionicons
                          name={isDefault ? 'radio-button-on' : 'radio-button-off'}
                          size={22}
                          color={isDefault ? theme.accent : theme.textSecondary}
                        />
                      </Pressable>
                    )
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: picked }}
                    accessibilityLabel={`${selection.active ? 'Select' : 'Open'} ${item.name}`}
                    onPress={() =>
                      selection.active ? selection.toggle(item.id) : router.push({ pathname: '/text/[kind]/[id]', params: { kind, id: item.id } })
                    }
                    onLongPress={() => selection.toggle(item.id)}
                    style={styles.main}>
                    <ThemedText numberOfLines={1}>{item.name}</ThemedText>
                    <ThemedText type="small" numberOfLines={2} style={{ color: theme.textSecondary }}>
                      {item.content.replace(/\s+/g, ' ')}
                    </ThemedText>
                  </Pressable>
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
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: Spacing.three },
  radio: { paddingLeft: Spacing.three, minHeight: 48, justifyContent: 'center' },
  main: { flex: 1, padding: Spacing.three, gap: 2 },
});
