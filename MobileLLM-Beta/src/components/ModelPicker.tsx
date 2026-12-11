/**
 * "Selected Model …" button from Project_Docs/Beta/UI_UX/Untitled drawing.jpg,
 * opening a list of installed models. With none installed it leads to the
 * Models tab instead.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatBytes } from '@/models/compatibility';
import { useLibrary } from '@/state/library';

export default function ModelPicker({
  selectedId,
  onSelect,
}: {
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const theme = useTheme();
  const models = useLibrary((s) => s.models);
  const [open, setOpen] = useState(false);
  const selected = models.find((m) => m.id === selectedId);

  if (models.length === 0) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => router.navigate('/models')}
        style={[styles.trigger, { borderColor: theme.accent }]}>
        <Ionicons name="download-outline" size={16} color={theme.accent} />
        <ThemedText type="smallBold" style={{ color: theme.accent }}>
          Get a model first
        </ThemedText>
      </Pressable>
    );
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Model: ${selected?.name ?? 'none'}. Change model`}
        onPress={() => setOpen(true)}
        style={[styles.trigger, { borderColor: theme.border }]}>
        <Ionicons name="hardware-chip-outline" size={16} color={theme.textSecondary} />
        <ThemedText type="small" numberOfLines={1} style={{ color: theme.text, flexShrink: 1 }}>
          {selected?.name ?? 'Choose a model'}
        </ThemedText>
        <Ionicons name="chevron-down" size={14} color={theme.textSecondary} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <View style={[styles.sheet, { backgroundColor: theme.background }]}>
            <ThemedText type="smallBold" style={[styles.sheetTitle, { color: theme.textSecondary }]}>
              Chat with
            </ThemedText>
            <ScrollView>
              {models.map((m) => (
                <Pressable
                  key={m.id}
                  accessibilityRole="button"
                  onPress={() => {
                    onSelect(m.id);
                    setOpen(false);
                  }}
                  style={({ pressed }) => [styles.item, pressed && { backgroundColor: theme.backgroundSelected }]}>
                  <View style={{ flex: 1 }}>
                    <ThemedText>{m.name}</ThemedText>
                    <ThemedText type="small" style={{ color: theme.textSecondary }}>
                      {formatBytes(m.sizeBytes)} · {m.source === 'imported' ? 'Imported' : 'Downloaded'}
                    </ThemedText>
                  </View>
                  {m.id === selectedId && <Ionicons name="checkmark" size={20} color={theme.accent} />}
                </Pressable>
              ))}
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
    paddingHorizontal: 12,
    minHeight: 36,
    maxWidth: 170,
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: Spacing.four },
  sheet: { borderRadius: Spacing.three, paddingVertical: Spacing.two, maxHeight: '70%' },
  sheetTitle: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: Spacing.three, gap: Spacing.two },
});
