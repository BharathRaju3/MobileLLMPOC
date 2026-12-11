/** Start a chat with a character: who you are, where it takes place, and which model plays it. */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import Avatar from '@/components/Avatar';
import CharacterPicker from '@/components/CharacterPicker';
import { explain } from '@/components/ChatMenu';
import ModelPicker from '@/components/ModelPicker';
import { TextPicker } from '@/components/RoleplayPickers';
import { ThemedText } from '@/components/themed-text';
import { Button, Hint } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { useTheme } from '@/hooks/use-theme';
import { characterOf, useLibrary } from '@/state/library';

export default function StartChatScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const character = useLibrary((s) => characterOf(s.characters, id, 'assistant'));
  const { defaultModelId, defaultPersonaId, scenarioId, setDefaultModel } = useLibrary();
  const [personaId, setPersonaId] = useState(defaultPersonaId);
  // A character with its own scene starts there.
  const [scenario, setScenario] = useState(character?.scenario ? null : scenarioId);
  const [starting, setStarting] = useState(false);
  const texts = useLibrary((s) => s.texts.scenarios);

  if (!character) return <View style={{ flex: 1, backgroundColor: theme.background }} />;

  const start = async () => {
    setStarting(true);
    try {
      const chat = await repo.createChat(await getDb(), {
        modelId: defaultModelId,
        partnerId: character.id,
        personaId,
        scenarioId: scenario,
      });
      await useLibrary.getState().refresh();
      router.replace({ pathname: '/chat/[id]', params: { id: chat.id } });
    } catch (e) {
      setStarting(false);
      explain("Couldn't start the chat")(e);
    }
  };
  const scene = texts.find((t) => t.id === scenario)?.content ?? character.scenario;

  return (
    <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'New chat' }} />
      <View style={styles.top}>
        <Avatar name={character.name} uri={character.avatarUri} size={96} />
        <ThemedText type="subtitle" style={styles.name}>
          {character.name}
        </ThemedText>
      </View>

      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        <View style={styles.row}>
          <ThemedText style={{ flex: 1 }}>You are</ThemedText>
          <CharacterPicker kind="user" selectedId={personaId} onSelect={setPersonaId} />
        </View>
        <View style={[styles.row, styles.divider, { borderColor: theme.border }]}>
          <ThemedText style={{ flex: 1 }}>Scenario</ThemedText>
          <TextPicker
            kind="scenarios"
            selectedId={scenario}
            onSelect={setScenario}
            noneLabel={character.scenario ? "Character's own" : 'None'}
          />
        </View>
        <View style={[styles.row, styles.divider, { borderColor: theme.border }]}>
          <ThemedText style={{ flex: 1 }}>Model</ThemedText>
          <ModelPicker selectedId={defaultModelId} onSelect={setDefaultModel} />
        </View>
      </View>
      {!!scene && <Hint text={scene.length > 300 ? `${scene.slice(0, 300)}…` : scene} />}

      <Button title="Start chatting" icon="chatbubble-ellipses-outline" disabled={!defaultModelId} loading={starting} onPress={() => void start()} />
      <Hint text="You can change all of this later in the chat's settings." />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.three, paddingBottom: Spacing.six },
  top: { alignItems: 'center', gap: Spacing.two, marginVertical: Spacing.two },
  name: { fontSize: 24, lineHeight: 32, textAlign: 'center' },
  card: { borderRadius: Spacing.three, paddingHorizontal: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 56 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
});
