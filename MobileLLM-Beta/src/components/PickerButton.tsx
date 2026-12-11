/** A rounded button that shows the current choice and opens a list to change it. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { PickerSheet, type Option } from '@/components/Sheets';
import { ThemedText } from '@/components/themed-text';
import type { IconName } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';

export default function PickerButton({
  left,
  label,
  accessibilityLabel,
  title,
  options,
  selectedId,
  onSelect,
  footer,
}: {
  left: ReactNode;
  /** The current choice. */
  label: string;
  accessibilityLabel: string;
  /** Above the list. */
  title: string;
  options: Option[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  footer?: { icon: IconName; title: string; onPress: () => void };
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={() => setOpen(true)}
        style={[styles.trigger, { borderColor: theme.border }]}>
        {left}
        <ThemedText type="small" numberOfLines={1} style={{ color: theme.text, flexShrink: 1 }}>
          {label}
        </ThemedText>
        <Ionicons name="chevron-down" size={14} color={theme.textSecondary} />
      </Pressable>
      {open && (
        <PickerSheet
          title={title}
          options={options}
          selectedId={selectedId}
          onSelect={onSelect}
          onClose={() => setOpen(false)}
          footer={footer}
        />
      )}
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
    paddingLeft: 8,
    paddingRight: 12,
    minHeight: 36,
    maxWidth: 170,
  },
});
