/** The user's scenarios, system prompts or saved prompts: three lists that work the same. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { explain } from '@/components/ChatMenu';
import { ThemedText } from '@/components/themed-text';
import { Button, Hint, SearchBox } from '@/components/ui';
import { TEXT_COPY, textKind } from '@/constants/texts';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLibrary } from '@/state/library';

export default function TextsScreen() {
  const theme = useTheme();
  const kind = textKind(useLocalSearchParams<{ kind: string }>().kind);
  const copy = TEXT_COPY[kind];
  const texts = useLibrary((s) => s.texts[kind]);
  const systemPromptId = useLibrary((s) => s.systemPromptId);
  const setSystemPrompt = useLibrary((s) => s.setSystemPrompt);
  const hasDefault = kind === 'system_prompts';
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const shown = texts.filter((t) => `${t.name}\n${t.content}`.toLowerCase().includes(query));

  return (
    <FlatList
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.content}
      data={shown}
      keyboardShouldPersistTaps="handled"
      keyExtractor={(t) => t.id}
      ListHeaderComponent={
        <View style={styles.header}>
          <Stack.Screen options={{ title: copy.title }} />
          <Hint text={copy.about} />
          <Button
            title={copy.create}
            kind="secondary"
            icon="add"
            onPress={() => router.push({ pathname: '/text/[kind]/[id]', params: { kind, id: 'new' } })}
          />
          {texts.length > 0 && <SearchBox value={search} onChange={setSearch} label={`Search ${copy.title.toLowerCase()}`} />}
        </View>
      }
      renderItem={({ item }) => {
        const isDefault = item.id === systemPromptId;
        return (
          <View style={[styles.row, { backgroundColor: theme.backgroundElement }]}>
            {hasDefault && (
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
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${item.name}`}
              onPress={() => router.push({ pathname: '/text/[kind]/[id]', params: { kind, id: item.id } })}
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
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  header: { gap: Spacing.three, marginBottom: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: Spacing.three },
  radio: { paddingLeft: Spacing.three, minHeight: 48, justifyContent: 'center' },
  main: { flex: 1, padding: Spacing.three, gap: 2 },
});
