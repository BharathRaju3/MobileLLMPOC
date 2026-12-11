/**
 * Small shared building blocks. Pressable everywhere (Learnings.xlsx), touch
 * targets of at least 48dp (NFR #50), colors only from the theme (NFR #43).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Switch,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

type ButtonKind = 'primary' | 'secondary' | 'danger';

export function Button({
  title,
  onPress,
  kind = 'primary',
  icon,
  disabled,
  loading,
  style,
}: {
  title: string;
  onPress: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const bg = kind === 'primary' ? theme.accent : kind === 'danger' ? 'transparent' : theme.backgroundSelected;
  const fg = kind === 'primary' ? theme.onAccent : kind === 'danger' ? theme.danger : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.75 : 1 },
        kind === 'danger' && { borderWidth: 1, borderColor: theme.danger },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        icon && <Ionicons name={icon} size={18} color={fg} />
      )}
      <ThemedText style={[styles.buttonText, { color: fg }]}>{title}</ThemedText>
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  color,
  size = 20,
  disabled,
}: {
  icon: IconName;
  /** Read out by screen readers (NFR #49). */
  label: string;
  onPress: () => void;
  color?: ThemeColor;
  size?: number;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, { opacity: disabled ? 0.35 : pressed ? 0.6 : 1 }]}>
      <Ionicons name={icon} size={size} color={theme[color ?? 'textSecondary']} />
    </Pressable>
  );
}

export function Chip({ text, color }: { text: string; color: ThemeColor }) {
  const theme = useTheme();
  return (
    <View style={[styles.chip, { borderColor: theme[color] }]}>
      <ThemedText style={[styles.chipText, { color: theme[color] }]}>{text}</ThemedText>
    </View>
  );
}

/** Title bar for the tab screens (the tabs have no native header). */
export function ScreenHeader({ title, right }: { title: string; right?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + Spacing.two }]}>
      <ThemedText type="subtitle" style={styles.headerTitle} accessibilityRole="header">
        {title}
      </ThemedText>
      {right}
    </View>
  );
}

export function SectionTitle({ text }: { text: string }) {
  const theme = useTheme();
  return (
    <ThemedText type="smallBold" accessibilityRole="header" style={[styles.sectionTitle, { color: theme.textSecondary }]}>
      {text}
    </ThemedText>
  );
}

export function Hint({ text, color = 'textSecondary' }: { text: string; color?: ThemeColor }) {
  const theme = useTheme();
  return (
    <ThemedText type="small" style={{ color: theme[color] }}>
      {text}
    </ThemedText>
  );
}

/** A labelled text input. `missing` points out that it is still empty. */
export function Field({
  label,
  hint,
  missing,
  style,
  ...input
}: { label: string; hint?: string; missing?: boolean } & TextInputProps) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold" style={missing && { color: theme.warning }}>
        {missing ? `${label} (empty)` : label}
      </ThemedText>
      <TextInput
        placeholderTextColor={theme.textSecondary}
        cursorColor={theme.accent}
        selectionColor={theme.accent}
        accessibilityLabel={label}
        style={[
          styles.input,
          input.multiline && styles.multiline,
          { color: theme.text, backgroundColor: theme.backgroundElement },
          missing && { borderWidth: 1, borderColor: theme.warning },
          style,
        ]}
        {...input}
      />
      {hint && <Hint text={hint} />}
    </View>
  );
}

export function SearchBox({
  value,
  onChange,
  label,
  autoFocus,
}: {
  value: string;
  onChange: (text: string) => void;
  label: string;
  autoFocus?: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.search, { backgroundColor: theme.backgroundElement }]}>
      <Ionicons name="search" size={18} color={theme.textSecondary} />
      <TextInput
        value={value}
        onChangeText={onChange}
        autoFocus={autoFocus}
        placeholder={label}
        placeholderTextColor={theme.textSecondary}
        cursorColor={theme.accent}
        selectionColor={theme.accent}
        accessibilityLabel={label}
        style={[styles.searchInput, { color: theme.text }]}
      />
      {!!value && <IconButton icon="close" label="Clear the search" onPress={() => onChange('')} />}
    </View>
  );
}

/** A row that opens another screen or does something. */
export function LinkRow({
  icon,
  title,
  subtitle,
  onPress,
  danger,
  disabled,
  divider,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
  divider?: boolean;
}) {
  const theme = useTheme();
  const color = danger ? theme.danger : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.linkRow,
        divider && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border },
        { opacity: disabled ? 0.45 : pressed ? 0.6 : 1 },
      ]}>
      <Ionicons name={icon} size={22} color={danger ? theme.danger : theme.textSecondary} />
      <View style={{ flex: 1 }}>
        <ThemedText style={{ color }}>{title}</ThemedText>
        {subtitle && <Hint text={subtitle} />}
      </View>
    </Pressable>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (on: boolean) => void }) {
  const theme = useTheme();
  return (
    <View style={styles.toggle}>
      <ThemedText style={{ flex: 1 }}>{label}</ThemedText>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: theme.accent, false: theme.border }} accessibilityLabel={label} />
    </View>
  );
}

/** One choice out of a few, side by side. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.segment, { borderColor: theme.border }]}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="radio"
          accessibilityState={{ checked: o.value === value }}
          onPress={() => onChange(o.value)}
          style={[styles.segmentItem, o.value === value && { backgroundColor: theme.backgroundSelected }]}>
          <ThemedText type="small" style={{ color: o.value === value ? theme.text : theme.textSecondary }}>
            {o.label}
          </ThemedText>
        </Pressable>
      ))}
    </View>
  );
}

export function Banner({
  text,
  color,
  action,
  onDismiss,
}: {
  text: string;
  color: ThemeColor;
  action?: { title: string; onPress: () => void };
  onDismiss?: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.banner, { borderColor: theme[color], backgroundColor: theme.backgroundElement }]}>
      <ThemedText type="small" style={{ flex: 1, color: theme.text }}>
        {text}
      </ThemedText>
      {action && <Button title={action.title} kind="secondary" onPress={action.onPress} />}
      {onDismiss && <IconButton icon="close" label="Not now" onPress={onDismiss} />}
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    paddingHorizontal: Spacing.three,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  buttonText: { fontSize: 15, fontWeight: 600 },
  iconButton: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  chip: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 1, alignSelf: 'flex-start' },
  chipText: { fontSize: 12, lineHeight: 18, fontWeight: 600 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  sectionTitle: { marginTop: Spacing.three },
  field: { gap: Spacing.one, marginTop: Spacing.two },
  input: { fontSize: 16, borderRadius: Spacing.three, paddingHorizontal: Spacing.three, paddingVertical: 12, minHeight: 48 },
  multiline: { minHeight: 96, maxHeight: 280, textAlignVertical: 'top' },
  search: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingLeft: Spacing.three, borderRadius: 24, minHeight: 48 },
  searchInput: { flex: 1, fontSize: 16, minHeight: 48 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 56, paddingVertical: Spacing.two },
  toggle: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  segment: { flexDirection: 'row', borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  segmentItem: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 28, lineHeight: 36 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginHorizontal: Spacing.three,
    marginVertical: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
  },
});
