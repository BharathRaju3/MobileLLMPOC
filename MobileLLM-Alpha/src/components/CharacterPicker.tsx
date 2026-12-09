/**
 * "Chat with …" button: picks the character (or, with kind="user", the
 * persona) for a chat. The list ends with a link to create a new one.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import Avatar from '@/components/Avatar';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { characterOf, useLibrary } from '@/state/library';
import type { CharacterKind } from '@/types/ChatTypes';

export default function CharacterPicker({
  kind = 'assistant',
  selectedId,
  onSelect,
}: {
  kind?: CharacterKind;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const theme = useTheme();
  const all = useLibrary((s) => s.characters);
  const characters = all.filter((c) => c.kind === kind);
  const [open, setOpen] = useState(false);
  const selected = characterOf(all, selectedId, kind);
  const noun = kind === 'user' ? 'persona' : 'character';

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${kind === 'user' ? 'Persona' : 'Chat with'}: ${selected?.name ?? 'none'}. Change ${noun}`}
        onPress={() => setOpen(true)}
        style={[styles.trigger, { borderColor: theme.border }]}>
        {selected && <Avatar name={selected.name} uri={selected.avatarUri} size={22} />}
        <ThemedText type="small" numberOfLines={1} style={{ color: theme.text, flexShrink: 1 }}>
          {selected?.name ?? `Choose a ${noun}`}
        </ThemedText>
        <Ionicons name="chevron-down" size={14} color={theme.textSecondary} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <View style={[styles.sheet, { backgroundColor: theme.background }]}>
            <ThemedText type="smallBold" style={[styles.sheetTitle, { color: theme.textSecondary }]}>
              {kind === 'user' ? 'Chat as' : 'Chat with'}
            </ThemedText>
            <ScrollView>
              {characters.map((c) => (
                <Pressable
                  key={c.id}
                  accessibilityRole="button"
                  accessibilityLabel={c.name}
                  onPress={() => {
                    onSelect(c.id);
                    setOpen(false);
                  }}
                  style={({ pressed }) => [styles.item, pressed && { backgroundColor: theme.backgroundSelected }]}>
                  <Avatar name={c.name} uri={c.avatarUri} size={36} />
                  <View style={{ flex: 1 }}>
                    <ThemedText numberOfLines={1}>{c.name}</ThemedText>
                    {!!c.definition && (
                      <ThemedText type="small" numberOfLines={1} style={{ color: theme.textSecondary }}>
                        {c.definition}
                      </ThemedText>
                    )}
                  </View>
                  {c.id === selected?.id && <Ionicons name="checkmark" size={20} color={theme.accent} />}
                </Pressable>
              ))}
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setOpen(false);
                  router.push({ pathname: '/character/[id]', params: { id: 'new', kind } });
                }}
                style={({ pressed }) => [styles.item, pressed && { backgroundColor: theme.backgroundSelected }]}>
                <Ionicons name="add-circle-outline" size={36} color={theme.accent} />
                <ThemedText style={{ color: theme.accent }}>New {noun}</ThemedText>
              </Pressable>
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 18,
    paddingLeft: 6,
    paddingRight: 12,
    minHeight: 36,
    maxWidth: 170,
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: Spacing.four },
  sheet: { borderRadius: Spacing.three, paddingVertical: Spacing.two, maxHeight: '70%' },
  sheetTitle: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: Spacing.three, gap: Spacing.three },
});
