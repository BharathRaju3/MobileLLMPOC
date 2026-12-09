/**
 * Settings. "You": the personas you chat as, and which one new chats use.
 * Theme and default chat settings get their sections here next.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import Avatar from '@/components/Avatar';
import { ThemedText } from '@/components/themed-text';
import { Button, IconButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLibrary } from '@/state/library';

export default function SettingsScreen() {
  const theme = useTheme();
  const all = useLibrary((s) => s.characters);
  const defaultPersonaId = useLibrary((s) => s.defaultPersonaId);
  const setDefaultPersona = useLibrary((s) => s.setDefaultPersona);
  const personas = all.filter((c) => c.kind === 'user');

  return (
    <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={styles.content}>
      <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
        You
      </ThemedText>
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        Who the model is talking with. New chats use the persona marked with a dot; you can have one for work, one
        for study, and so on.
      </ThemedText>

      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        {personas.map((p, i) => {
          const isDefault = p.id === defaultPersonaId;
          return (
            <View key={p.id} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border }]}>
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: isDefault }}
                accessibilityLabel={`Use ${p.name} for new chats`}
                onPress={() => setDefaultPersona(p.id)}
                style={styles.rowMain}>
                <Ionicons
                  name={isDefault ? 'radio-button-on' : 'radio-button-off'}
                  size={22}
                  color={isDefault ? theme.accent : theme.textSecondary}
                />
                <Avatar name={p.name} uri={p.avatarUri} size={40} />
                <View style={{ flex: 1 }}>
                  <ThemedText numberOfLines={1}>{p.name}</ThemedText>
                  <ThemedText type="small" numberOfLines={1} style={{ color: theme.textSecondary }}>
                    {p.definition || 'Nothing shared with the model yet'}
                  </ThemedText>
                </View>
              </Pressable>
              <IconButton
                icon="create-outline"
                label={`Edit ${p.name}`}
                onPress={() => router.push({ pathname: '/character/[id]', params: { id: p.id } })}
              />
            </View>
          );
        })}
      </View>
      <Button
        title="New persona"
        kind="secondary"
        icon="add"
        onPress={() => router.push({ pathname: '/character/[id]', params: { id: 'new', kind: 'user' } })}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.two },
  card: { borderRadius: Spacing.three, marginVertical: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: Spacing.one },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: Spacing.three },
});
