/**
 * "Selected Model …" button from Project_Docs/Beta/UI_UX/Untitled drawing.jpg,
 * opening a list of the user's models. With none it leads to the Models tab
 * instead. A model that isn't on the phone always shows a cloud or network icon.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';

import PickerButton from '@/components/PickerButton';
import { ThemedText } from '@/components/themed-text';
import type { IconName } from '@/components/ui';
import { apiHost, isLocalApi } from '@/engine/api';
import { useTheme } from '@/hooks/use-theme';
import { formatBytes } from '@/models/compatibility';
import { useLibrary } from '@/state/library';
import type { InstalledModel } from '@/types/ChatTypes';

export const modelIcon = (m: InstalledModel | null | undefined): IconName =>
  !m?.api ? 'hardware-chip-outline' : isLocalApi(m.api) ? 'wifi-outline' : 'cloud-outline';

/** Where a model runs, and for one on the phone its size. */
export const modelDetails = (m: InstalledModel): string =>
  m.api
    ? `${isLocalApi(m.api) ? 'Your network' : 'Cloud'} · ${apiHost(m.api)}`
    : `${formatBytes(m.sizeBytes)} · ${m.source === 'imported' ? 'Imported' : 'Downloaded'}`;

export default function ModelPicker({
  selectedId,
  onSelect,
  onPhoneOnly = false,
}: {
  selectedId: string | null;
  onSelect: (id: string) => void;
  onPhoneOnly?: boolean;
}) {
  const theme = useTheme();
  const all = useLibrary((s) => s.models);
  const models = onPhoneOnly ? all.filter((m) => !m.api) : all;
  const selected = models.find((m) => m.id === selectedId);

  if (models.length === 0) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => router.navigate('/models')}
        style={[styles.empty, { borderColor: theme.accent }]}>
        <Ionicons name="download-outline" size={16} color={theme.accent} />
        <ThemedText type="smallBold" style={{ color: theme.accent }}>
          Get a model first
        </ThemedText>
      </Pressable>
    );
  }

  return (
    <PickerButton
      left={<Ionicons name={modelIcon(selected)} size={16} color={theme.textSecondary} />}
      label={selected?.name ?? 'Choose a model'}
      accessibilityLabel={`Model: ${selected?.name ?? 'none'}. Change model`}
      title="Model"
      options={models.map((m) => ({
        id: m.id,
        title: m.name,
        subtitle: modelDetails(m),
        left: <Ionicons name={modelIcon(m)} size={22} color={theme.textSecondary} />,
      }))}
      selectedId={selectedId}
      onSelect={onSelect}
    />
  );
}

const styles = StyleSheet.create({
  empty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 12,
    minHeight: 36,
    maxWidth: 170,
  },
});
