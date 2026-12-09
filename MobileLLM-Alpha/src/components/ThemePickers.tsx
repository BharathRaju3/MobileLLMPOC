/**
 * Theme choosers: the background palette (Settings) and the accent colour
 * (Settings, and per chat with an "App" choice that follows the app theme).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ACCENTS, PALETTES, Spacing, type AccentId } from '@/constants/theme';
import { useResolvedTheme, useTheme } from '@/hooks/use-theme';
import { THEME_MODES, readableOn, type ThemeMode } from '@/theme/appearance';

const MODE_LABEL: Record<ThemeMode, string> = {
  system: 'System',
  light: PALETTES.light.name,
  dark: PALETTES.dark.name,
  midnight: PALETTES.midnight.name,
};

/** A small preview card per palette; "System" is split light/dark. */
export function ThemeModePicker({ value, onChange }: { value: ThemeMode; onChange: (m: ThemeMode) => void }) {
  const theme = useTheme();
  return (
    <View style={styles.modes} accessibilityRole="radiogroup">
      {THEME_MODES.map((m) => {
        const selected = m === value;
        const halves = m === 'system' ? [PALETTES.light.colors, PALETTES.dark.colors] : [PALETTES[m].colors];
        return (
          <Pressable
            key={m}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={`${MODE_LABEL[m]} theme`}
            onPress={() => onChange(m)}
            style={styles.mode}>
            <View
              style={[
                styles.preview,
                { borderColor: selected ? theme.accent : theme.border, borderWidth: selected ? 2 : StyleSheet.hairlineWidth },
              ]}>
              {halves.map((c, i) => (
                <View key={i} style={[styles.half, { backgroundColor: c.background }]}>
                  <View style={[styles.line, { backgroundColor: c.backgroundElement }]} />
                  <View style={[styles.line, styles.lineShort, { backgroundColor: theme.accent }]} />
                </View>
              ))}
            </View>
            <ThemedText type="small" style={{ color: selected ? theme.text : theme.textSecondary }}>
              {MODE_LABEL[m]}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Round swatches; with `allowDefault`, a first "App" swatch means null (follow the app). */
export function AccentPicker({
  value,
  onChange,
  allowDefault,
}: {
  value: AccentId | null;
  onChange: (a: AccentId | null) => void;
  allowDefault?: boolean;
}) {
  const { dark, colors } = useResolvedTheme();
  const ids = Object.keys(ACCENTS) as AccentId[];
  const options: (AccentId | null)[] = allowDefault ? [null, ...ids] : ids;
  return (
    <View style={styles.swatches} accessibilityRole="radiogroup">
      {options.map((a) => {
        const selected = a === value;
        const fill = a ? ACCENTS[a][dark ? 'dark' : 'light'][0] : colors.backgroundSelected;
        const label = a ? ACCENTS[a].name : 'App theme';
        return (
          <Pressable
            key={a ?? 'app'}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={`${label} accent`}
            onPress={() => onChange(a)}
            hitSlop={4}
            style={[styles.ring, { borderColor: selected ? colors.text : 'transparent' }]}>
            <View style={[styles.swatch, { backgroundColor: fill }]}>
              {selected ? (
                <Ionicons name="checkmark" size={18} color={a ? readableOn(fill) : colors.text} />
              ) : !a ? (
                <ThemedText type="small" style={{ fontSize: 11, color: colors.textSecondary }}>
                  App
                </ThemedText>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  modes: { flexDirection: 'row', gap: Spacing.two },
  mode: { flex: 1, alignItems: 'center', gap: Spacing.one },
  preview: { width: '100%', aspectRatio: 0.8, borderRadius: Spacing.two, overflow: 'hidden', flexDirection: 'row' },
  half: { flex: 1, padding: 6, gap: 4, justifyContent: 'flex-end' },
  line: { height: 6, borderRadius: 3 },
  lineShort: { width: '60%', alignSelf: 'flex-end' },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  ring: { borderWidth: 2, borderRadius: 999, padding: 2 },
  swatch: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
