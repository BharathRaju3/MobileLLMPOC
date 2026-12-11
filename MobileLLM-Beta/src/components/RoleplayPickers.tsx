/** Pick a scenario or a system prompt, or tick the lorebooks that belong to a character or chat. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import PickerButton from '@/components/PickerButton';
import { ThemedText } from '@/components/themed-text';
import { Hint, LinkRow, type IconName } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLibrary } from '@/state/library';
import type { TextKind } from '@/types/ChatTypes';

const LOOK: Record<TextKind, { icon: IconName; noun: string }> = {
  scenarios: { icon: 'map-outline', noun: 'scenario' },
  system_prompts: { icon: 'document-text-outline', noun: 'system prompt' },
  prompts: { icon: 'bookmark-outline', noun: 'prompt' },
};

const NONE = '';

export function TextPicker({
  kind,
  selectedId,
  onSelect,
  noneLabel,
}: {
  kind: TextKind;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** What picking nothing means. Leave it out when one must be picked. */
  noneLabel?: string;
}) {
  const theme = useTheme();
  const texts = useLibrary((s) => s.texts[kind]);
  const { icon, noun } = LOOK[kind];
  const selected = texts.find((t) => t.id === selectedId);
  const label = selected?.name ?? noneLabel ?? `Choose a ${noun}`;
  return (
    <PickerButton
      left={<Ionicons name={icon} size={16} color={theme.textSecondary} />}
      label={label}
      accessibilityLabel={`${noun}: ${label}. Change`}
      title={noun[0].toUpperCase() + noun.slice(1)}
      options={[
        ...(noneLabel ? [{ id: NONE, title: noneLabel }] : []),
        ...texts.map((t) => ({ id: t.id, title: t.name, subtitle: t.content.replace(/\s+/g, ' ') })),
      ]}
      selectedId={selected?.id ?? NONE}
      onSelect={(id) => onSelect(id === NONE ? null : id)}
      footer={{
        icon: 'add-circle-outline',
        title: `New ${noun}`,
        onPress: () => router.push({ pathname: '/text/[kind]/[id]', params: { kind, id: 'new' } }),
      }}
    />
  );
}

export function LorebookChecklist({ selected, onChange }: { selected: string[]; onChange: (ids: string[]) => void }) {
  const theme = useTheme();
  const books = useLibrary((s) => s.lorebooks);
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  return (
    <View style={{ gap: Spacing.two }}>
      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        {books.map((b) => {
          const on = selected.includes(b.id);
          return (
            <Pressable
              key={b.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={b.name}
              onPress={() => toggle(b.id)}
              style={styles.row}>
              <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? theme.accent : theme.textSecondary} />
              <View style={{ flex: 1 }}>
                <ThemedText numberOfLines={1}>{b.name}</ThemedText>
                <Hint text={b.entryCount === 1 ? '1 entry' : `${b.entryCount} entries`} />
              </View>
            </Pressable>
          );
        })}
        <LinkRow icon="book-outline" title={books.length ? 'Manage lorebooks' : 'Create a lorebook'} onPress={() => router.push('/lorebooks')} />
      </View>
      {selected.length > 0 && (
        <Hint
          color="warning"
          text="If the character, the scenario and the lorebooks contradict each other, the model gets confused. Make them agree, or write a system prompt that says which one is right."
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Spacing.three, paddingHorizontal: Spacing.three },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 56 },
});
