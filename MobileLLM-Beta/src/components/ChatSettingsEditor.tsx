/**
 * Presets, response length, and the three sampler dials. Used for one chat's
 * settings and for the app defaults. Sliders report on release, so a drag
 * saves once rather than on every step.
 */
import Slider from '@react-native-community/slider';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';
import { LIMITS, matchingPreset, type ChatSettings, type Preset, type ResponseLength } from '@/chat/settings';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const LENGTHS: { value: ResponseLength; label: string }[] = [
  { value: 'short', label: 'Short' },
  { value: 'normal', label: 'Normal' },
  { value: 'detailed', label: 'Detailed' },
];

function Dial({
  label,
  hint,
  value,
  format,
  limits,
  onChange,
  onDone,
}: {
  label: string;
  hint: string;
  value: number;
  format: (n: number) => string;
  limits: { min: number; max: number; step: number };
  onChange: (n: number) => void;
  onDone: (n: number) => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.dial}>
      <View style={styles.dialTop}>
        <ThemedText type="smallBold">{label}</ThemedText>
        <ThemedText type="smallBold" style={{ color: theme.accent }}>
          {format(value)}
        </ThemedText>
      </View>
      <Slider
        value={value}
        minimumValue={limits.min}
        maximumValue={limits.max}
        step={limits.step}
        onValueChange={onChange}
        onSlidingComplete={onDone}
        minimumTrackTintColor={theme.accent}
        maximumTrackTintColor={theme.border}
        thumbTintColor={theme.accent}
        accessibilityLabel={`${label}: ${format(value)}`}
        style={styles.slider}
      />
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        {hint}
      </ThemedText>
    </View>
  );
}

export default function ChatSettingsEditor({
  value,
  onChange,
  presets,
  onSavePreset,
  onDeletePreset,
}: {
  value: ChatSettings;
  onChange: (settings: ChatSettings) => void;
  presets: Preset[];
  onSavePreset: (name: string, settings: ChatSettings) => void;
  onDeletePreset: (id: string) => void;
}) {
  const theme = useTheme();
  // Live values while dragging; committed through onChange on release.
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const [naming, setNaming] = useState<string | null>(null);

  const commit = (patch: Partial<ChatSettings>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    onChange(next);
  };
  const active = matchingPreset(draft, presets);

  const confirmDeletePreset = (p: Preset) =>
    Alert.alert(`Delete preset "${p.name}"?`, 'Chats that used it keep their settings.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => onDeletePreset(p.id) },
    ]);

  return (
    <View style={styles.wrap}>
      <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
        Presets
      </ThemedText>
      <View style={styles.chips}>
        {presets.map((p) => {
          const selected = p.id === active?.id;
          return (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`Preset ${p.name}${p.builtin ? '' : '. Long press to delete'}`}
              onPress={() => commit(p.settings)}
              onLongPress={p.builtin ? undefined : () => confirmDeletePreset(p)}
              style={[
                styles.chip,
                { borderColor: selected ? theme.accent : theme.border },
                selected && { backgroundColor: theme.accent },
              ]}>
              <ThemedText type="small" style={{ color: selected ? theme.onAccent : theme.text }}>
                {p.name}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
        Reply length
      </ThemedText>
      <View style={[styles.segment, { borderColor: theme.border }]}>
        {LENGTHS.map((l) => {
          const selected = draft.length === l.value;
          return (
            <Pressable
              key={l.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => commit({ length: l.value })}
              style={[styles.segmentItem, selected && { backgroundColor: theme.backgroundSelected }]}>
              <ThemedText type="small" style={{ color: selected ? theme.text : theme.textSecondary }}>
                {l.label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      <Dial
        label="Creativity (temperature)"
        hint="Low: focused and repeatable. High: more varied, sometimes off track."
        value={draft.temperature}
        format={(n) => n.toFixed(2)}
        limits={LIMITS.temperature}
        onChange={(temperature) => setDraft((d) => ({ ...d, temperature }))}
        onDone={(temperature) => commit({ temperature: Math.round(temperature * 100) / 100 })}
      />
      <Dial
        label="Word choices (top-K)"
        hint="How many of the likeliest next words the model may pick from."
        value={draft.topK}
        format={(n) => String(Math.round(n))}
        limits={LIMITS.topK}
        onChange={(topK) => setDraft((d) => ({ ...d, topK: Math.round(topK) }))}
        onDone={(topK) => commit({ topK: Math.round(topK) })}
      />
      <Dial
        label="Probability cut-off (top-P)"
        hint="Keep only the likeliest words that add up to this share. Lower is safer."
        value={draft.topP}
        format={(n) => n.toFixed(2)}
        limits={LIMITS.topP}
        onChange={(topP) => setDraft((d) => ({ ...d, topP }))}
        onDone={(topP) => commit({ topP: Math.round(topP * 100) / 100 })}
      />

      {naming === null ? (
        !active && <Button title="Save as preset" kind="secondary" icon="bookmark-outline" onPress={() => setNaming('')} />
      ) : (
        <View style={styles.naming}>
          <TextInput
            value={naming}
            onChangeText={setNaming}
            placeholder="Preset name"
            placeholderTextColor={theme.textSecondary}
            autoFocus
            maxLength={24}
            style={[styles.nameInput, { color: theme.text, backgroundColor: theme.backgroundElement }]}
            accessibilityLabel="Preset name"
          />
          <Button
            title="Save"
            disabled={!naming.trim()}
            onPress={() => {
              onSavePreset(naming, draft);
              setNaming(null);
            }}
          />
          <Button title="Cancel" kind="secondary" onPress={() => setNaming(null)} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two },
  section: { marginTop: Spacing.two },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, minHeight: 36, justifyContent: 'center' },
  segment: { flexDirection: 'row', borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  segmentItem: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  dial: { marginTop: Spacing.three, gap: 2 },
  dialTop: { flexDirection: 'row', justifyContent: 'space-between' },
  slider: { height: 40, marginHorizontal: -Spacing.two },
  naming: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center', marginTop: Spacing.two },
  nameInput: { flex: 1, fontSize: 16, borderRadius: 24, paddingHorizontal: Spacing.three, minHeight: 48 },
});
