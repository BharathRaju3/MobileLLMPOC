/**
 * Characters the model can play. Tap one to edit it, or "Chat" to start a
 * chat with it. At the top: who you are in a chat, and the scenarios, lorebooks
 * and prompts to play with. Characters can be imported from other apps.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { importCharacter } from '@/characters/transfer';
import Avatar from '@/components/Avatar';
import { explain } from '@/components/ChatMenu';
import { ThemedText } from '@/components/themed-text';
import { Button, IconButton, ScreenHeader, type IconName } from '@/components/ui';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { handOver } from '@/state/handoff';
import { useLibrary } from '@/state/library';
import type { Character } from '@/types/ChatTypes';

function CharacterTile({ character }: { character: Character }) {
  const theme = useTheme();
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
        onPress={() => router.push({ pathname: '/start/[id]', params: { id: character.id } })}
      />
    </Pressable>
  );
}

/** The way into your own personas: their faces, how many, and which one is in use. */
function MyPersonasRow({ personas, defaultName }: { personas: Character[]; defaultName?: string }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`My personas, ${personas.length}`}
      onPress={() => router.push('/personas')}
      style={({ pressed }) => [
        styles.tile,
        styles.personas,
        { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement, borderColor: theme.border },
      ]}>
      <View style={styles.faces}>
        {personas.slice(0, 3).map((p, i) => (
          <View key={p.id} style={[styles.face, i > 0 && styles.faceOverlap, { borderColor: theme.backgroundElement }]}>
            <Avatar name={p.name} uri={p.avatarUri} size={36} />
          </View>
        ))}
      </View>
      <View style={styles.tileBody}>
        <ThemedText type="smallBold">My personas</ThemedText>
        <ThemedText type="small" numberOfLines={1} style={{ color: theme.textSecondary }}>
          {personas.length === 1 ? 'Who you are in a chat' : `${personas.length} personas`}
          {defaultName ? ` · new chats as ${defaultName}` : ''}
        </ThemedText>
      </View>
      <Ionicons name="chevron-forward" size={20} color={theme.textSecondary} />
    </Pressable>
  );
}

const KIT: { icon: IconName; title: string; open: () => void }[] = [
  { icon: 'map-outline', title: 'Scenarios', open: () => router.push({ pathname: '/texts/[kind]', params: { kind: 'scenarios' } }) },
  { icon: 'book-outline', title: 'Lorebooks', open: () => router.push('/lorebooks') },
  { icon: 'bookmark-outline', title: 'Prompts', open: () => router.push({ pathname: '/texts/[kind]', params: { kind: 'prompts' } }) },
  {
    icon: 'document-text-outline',
    title: 'System prompts',
    open: () => router.push({ pathname: '/texts/[kind]', params: { kind: 'system_prompts' } }),
  },
];

/** The other things a roleplay is made of. */
function Kit() {
  const theme = useTheme();
  return (
    <View style={styles.kit}>
      {KIT.map((k) => (
        <Pressable
          key={k.title}
          accessibilityRole="button"
          onPress={k.open}
          style={({ pressed }) => [styles.kitItem, { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement }]}>
          <Ionicons name={k.icon} size={20} color={theme.accent} />
          <ThemedText type="small" numberOfLines={1} style={{ flexShrink: 1 }}>
            {k.title}
          </ThemedText>
        </Pressable>
      ))}
    </View>
  );
}

export default function CharactersScreen() {
  const theme = useTheme();
  // Select the stored list, filter outside: a selector returning a new array re-renders forever.
  const all = useLibrary((s) => s.characters);
  const characters = all.filter((c) => c.kind === 'assistant');
  const personas = all.filter((c) => c.kind === 'user');
  const defaultPersonaId = useLibrary((s) => s.defaultPersonaId);
  const defaultName = personas.find((p) => p.id === defaultPersonaId)?.name;
  const [importing, setImporting] = useState(false);

  const onImport = async () => {
    setImporting(true);
    try {
      const imported = await importCharacter();
      if (imported) router.push({ pathname: '/character/[id]', params: { id: imported.id, from: handOver(imported.note) } });
    } catch (e) {
      explain("Couldn't import that file")(e);
    } finally {
      setImporting(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScreenHeader
        title="Characters"
        right={
          <View style={styles.headerButtons}>
            <IconButton icon="download-outline" label="Import a character" size={24} disabled={importing} onPress={() => void onImport()} />
            <IconButton
              icon="add"
              label="New character"
              size={28}
              onPress={() => router.push({ pathname: '/character/[id]', params: { id: 'new', kind: 'assistant' } })}
            />
          </View>
        }
      />
      <FlatList
        data={characters}
        keyExtractor={(c) => c.id}
        renderItem={({ item }) => <CharacterTile character={item} />}
        ListHeaderComponent={
          <>
            <MyPersonasRow personas={personas} defaultName={defaultName} />
            <Kit />
          </>
        }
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
              <Button title="Import a character card" kind="secondary" icon="download-outline" loading={importing} onPress={() => void onImport()} />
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
  headerButtons: { flexDirection: 'row' },
  kit: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginHorizontal: Spacing.three, marginBottom: Spacing.three },
  kitItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 48,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.three,
    flexGrow: 1,
    flexBasis: '45%',
  },
  personas: { marginBottom: Spacing.two, borderWidth: StyleSheet.hairlineWidth },
  faces: { flexDirection: 'row' },
  face: { borderWidth: 2, borderRadius: 999 },
  faceOverlap: { marginLeft: -14 },
  empty: { gap: Spacing.three, padding: Spacing.four, alignItems: 'center' },
});
