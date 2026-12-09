/**
 * Characters the model can play. Tap one to edit it, or "Chat" to start a
 * chat with it. Your own personas live in Settings.
 */
import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import Avatar from '@/components/Avatar';
import { ThemedText } from '@/components/themed-text';
import { Button, IconButton, ScreenHeader } from '@/components/ui';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { useTheme } from '@/hooks/use-theme';
import { useEngine } from '@/state/engine';
import { useLibrary } from '@/state/library';
import type { Character } from '@/types/ChatTypes';

function CharacterTile({ character }: { character: Character }) {
  const theme = useTheme();
  const defaultModelId = useLibrary((s) => s.defaultModelId);
  const generating = useEngine((s) => s.generating);

  const startChat = async () => {
    const chat = await repo.createChat(await getDb(), { modelId: defaultModelId, partnerId: character.id });
    await useLibrary.getState().refresh();
    router.push({ pathname: '/chat/[id]', params: { id: chat.id } });
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Edit ${character.name}`}
      onPress={() => router.push({ pathname: '/character/[id]', params: { id: character.id } })}
      style={({ pressed }) => [styles.tile, { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement }]}>
      <Avatar name={character.name} uri={character.avatarUri} size={52} />
      <View style={styles.tileBody}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {character.name}
        </ThemedText>
        <ThemedText type="small" numberOfLines={2} style={{ color: theme.textSecondary }}>
          {character.definition || (character.builtin ? 'A helpful assistant. Tap to give it a personality.' : 'No personality yet')}
        </ThemedText>
      </View>
      <IconButton
        icon="chatbubble-ellipses-outline"
        label={`Chat with ${character.name}`}
        size={24}
        color="accent"
        disabled={!defaultModelId || generating}
        onPress={startChat}
      />
    </Pressable>
  );
}

export default function CharactersScreen() {
  const theme = useTheme();
  // Select the stored list, filter outside: a selector returning a new array re-renders forever.
  const all = useLibrary((s) => s.characters);
  const characters = all.filter((c) => c.kind === 'assistant');

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScreenHeader
        title="Characters"
        right={
          <IconButton
            icon="add"
            label="New character"
            size={28}
            onPress={() => router.push({ pathname: '/character/[id]', params: { id: 'new', kind: 'assistant' } })}
          />
        }
      />
      <FlatList
        data={characters}
        keyExtractor={(c) => c.id}
        renderItem={({ item }) => <CharacterTile character={item} />}
        ListFooterComponent={
          characters.length <= 1 ? (
            <View style={styles.empty}>
              <ThemedText type="small" style={{ color: theme.textSecondary, textAlign: 'center' }}>
                Give the model a name, a picture and a personality: a patient tutor, a travel planner, a story
                character…
              </ThemedText>
              <Button
                title="Create a character"
                icon="add"
                onPress={() => router.push({ pathname: '/character/[id]', params: { id: 'new', kind: 'assistant' } })}
              />
            </View>
          ) : null
        }
        contentContainerStyle={{ paddingBottom: BottomTabInset + Spacing.three }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two,
    paddingVertical: Spacing.three,
    borderRadius: Spacing.three,
  },
  tileBody: { flex: 1, gap: 2 },
  empty: { gap: Spacing.three, padding: Spacing.four, alignItems: 'center' },
});
