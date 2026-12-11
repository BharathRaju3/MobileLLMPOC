/**
 * Small shared building blocks. Pressable everywhere (Learnings.xlsx), touch
 * targets of at least 48dp (NFR #50), colors only from the theme (NFR #43).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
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

export function Banner({
  text,
  color,
  action,
}: {
  text: string;
  color: ThemeColor;
  action?: { title: string; onPress: () => void };
}) {
  const theme = useTheme();
  return (
    <View style={[styles.banner, { borderColor: theme[color], backgroundColor: theme.backgroundElement }]}>
      <ThemedText type="small" style={{ flex: 1, color: theme.text }}>
        {text}
      </ThemedText>
      {action && <Button title={action.title} kind="secondary" onPress={action.onPress} />}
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
