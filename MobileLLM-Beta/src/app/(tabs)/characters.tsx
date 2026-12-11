/**
 * Characters the model can play. Tap one to edit it, or "Chat" to start a
 * chat with it. At the top: who you are in a chat, and the scenarios, lorebooks
 * and prompts to play with. Characters can be imported from other apps.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';

import { exportCharacters } from '@/characters/transfer';
import Avatar from '@/components/Avatar';
import { explain } from '@/components/ChatMenu';
import { confirmDeleteMany, ListTools, NothingFound, SelectionBar, Tick, WithToTop } from '@/components/Lists';
import { ThemedText } from '@/components/themed-text';
import { Button, IconButton, ScreenHeader, type IconName } from '@/components/ui';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { creatorOf, tagsOf } from '@/formats/cards';
import { useImport } from '@/hooks/use-import';
import { useList } from '@/hooks/use-list';
import { useSelection, type Selection } from '@/hooks/use-selection';
import { useTheme } from '@/hooks/use-theme';
import { useLibrary } from '@/state/library';
import { characterFilters, lastUsed } from '@/state/lists';
import type { Character } from '@/types/ChatTypes';

function CharacterTile({ character, selection }: { character: Character; selection: Selection }) {
  const theme = useTheme();
  const picked = selection.has(character.id);
  const author = creatorOf(character.cardJson).author;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={selection.active ? `Select ${character.name}` : `Edit ${character.name}`}
      accessibilityState={{ selected: picked }}
      onPress={() => (selection.active ? selection.toggle(character.id) : router.push({ pathname: '/character/[id]', params: { id: character.id } }))}
      onLongPress={() => selection.toggle(character.id)}
      style={({ pressed }) => [styles.tile, { backgroundColor: pressed || picked ? theme.backgroundSelected : theme.backgroundElement }]}>
      {selection.active && <Tick on={picked} />}
      <Avatar name={character.name} uri={character.avatarUri} size={52} />
      <View style={styles.tileBody}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {character.name}
        </ThemedText>
        {!!author && (
          <ThemedText type="small" numberOfLines={1} style={{ color: theme.textSecondary, fontSize: 12, lineHeight: 16 }}>
            by {author}
          </ThemedText>
        )}
        <ThemedText type="small" numberOfLines={2} style={{ color: theme.textSecondary }}>
          {character.definition || (character.builtin ? 'A helpful assistant. Tap to give it a personality.' : 'No personality yet')}
        </ThemedText>
      </View>
      {!selection.active && (
        <IconButton
          icon="chatbubble-ellipses-outline"
          label={`Chat with ${character.name}`}
          size={24}
          color="accent"
          onPress={() => router.push({ pathname: '/start/[id]', params: { id: character.id } })}
        />
      )}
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
  const { importing, start: onImport } = useImport('character');
  const used = lastUsed(useLibrary((s) => s.chats));
  const { shown, tools } = useList(
    'characters',
    characters,
    (c) => ({ ...c, usedAt: used.get(c.id) }),
    (c) => [c.name, c.definition, creatorOf(c.cardJson).author, ...tagsOf(c.cardJson)].join('\n'),
    characterFilters(characters),
  );
  const selection = useSelection(shown.map((c) => c.id));
  const [working, setWorking] = useState(false);

  const picked = shown.filter((c) => selection.has(c.id));
  const onDelete = () => {
    const own = picked.filter((c) => !c.builtin);
    if (!own.length) return Alert.alert("The built-in character can't be deleted", 'You can change it, but the app needs it.');
    const stays = own.length < picked.length ? ' The built-in character stays.' : '';
    confirmDeleteMany(own.length, 'character', 'characters', `Chats with them switch to the built-in Assistant. Their messages stay.${stays}`, async () => {
      await useLibrary.getState().deleteCharacters(own.map((c) => c.id));
      selection.clear();
    });
  };
  const onExport = () => {
    setWorking(true);
    void exportCharacters(picked)
      .then((saved) => {
        if (!saved) return;
        selection.clear();
        Alert.alert('Characters exported', picked.length > 1 ? 'They are in one ZIP file, which this app can import again.' : undefined);
      })
      .catch(explain("Couldn't export them"))
      .finally(() => setWorking(false));
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      {selection.active ? (
        <SelectionBar selection={selection} onDelete={onDelete} onExport={onExport} working={working} insetTop />
      ) : (
        <ScreenHeader
          title="Characters"
          right={
            <View style={styles.headerButtons}>
              <IconButton icon="download-outline" label="Import a character" size={24} disabled={importing} onPress={onImport} />
              <IconButton
                icon="add"
                label="New character"
                size={28}
                onPress={() => router.push({ pathname: '/character/[id]', params: { id: 'new', kind: 'assistant' } })}
              />
            </View>
          }
        />
      )}
      <WithToTop bottom={BottomTabInset + Spacing.three}>
        {(list) => (
          <FlatList
            {...list}
            data={shown}
            keyExtractor={(c) => c.id}
            renderItem={({ item }) => <CharacterTile character={item} selection={selection} />}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              <>
                <MyPersonasRow personas={personas} defaultName={defaultName} />
                <Kit />
                {characters.length > 1 && (
                  <View style={styles.tools}>
                    <ListTools {...tools} label="Search characters" />
                  </View>
                )}
                {shown.length === 0 && <NothingFound what="character" />}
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
                  <Button title="Import a character card" kind="secondary" icon="download-outline" loading={importing} onPress={onImport} />
                </View>
              ) : null
            }
            contentContainerStyle={{ paddingBottom: BottomTabInset + Spacing.three }}
          />
        )}
      </WithToTop>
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
  tools: { marginHorizontal: Spacing.three, marginBottom: Spacing.three },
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
