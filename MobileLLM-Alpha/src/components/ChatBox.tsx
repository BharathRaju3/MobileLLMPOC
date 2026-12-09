/**
 * Message input. While a reply is generating, Send turns into Stop (PRD B34)
 * and the input is locked until it finishes (US-33).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

interface Props {
  onSend: (text: string) => void;
  onStop: () => void;
  generating: boolean;
  /** Why sending is unavailable (no model loaded, …), or null when it is. */
  disabledReason: string | null;
  placeholder?: string;
  /** Extra controls left of the send button (e.g. the model picker on the home screen). */
  accessory?: React.ReactNode;
  /** Add the bottom safe-area inset (when the box sits at the bottom of the screen). */
  insetBottom?: boolean;
}

export default function ChatBox({
  onSend,
  onStop,
  generating,
  disabledReason,
  placeholder = 'Type a message',
  accessory,
  insetBottom = true,
}: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [input, setInput] = useState('');
  const canSend = !generating && !disabledReason && input.trim().length > 0;

  const send = () => {
    if (!canSend) return;
    onSend(input.trim());
    setInput('');
  };

  const sendButton = generating ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Stop generating"
      onPress={onStop}
      style={[styles.send, { backgroundColor: theme.text }]}>
      <Ionicons name="stop" size={18} color={theme.background} />
    </Pressable>
  ) : (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Send message"
      accessibilityState={{ disabled: !canSend }}
      onPress={send}
      style={[styles.send, { backgroundColor: canSend ? theme.accent : theme.backgroundSelected }]}>
      <Ionicons name="arrow-up" size={20} color={canSend ? theme.onAccent : theme.textSecondary} />
    </Pressable>
  );

  return (
    <View
      style={[
        styles.wrap,
        { borderTopColor: theme.border, backgroundColor: theme.background },
        insetBottom && { paddingBottom: Math.max(insets.bottom, Spacing.two) },
      ]}>
      {(generating || disabledReason) && (
        <ThemedText type="small" style={[styles.status, { color: theme.textSecondary }]}>
          {generating ? 'Model busy: writing a reply. Tap stop to end it early.' : disabledReason}
        </ThemedText>
      )}
      <View style={[styles.box, !accessory && styles.inline, { backgroundColor: theme.backgroundElement }]}>
        <TextInput
          style={[styles.input, !accessory && styles.inlineInput, { color: theme.text }]}
          placeholder={placeholder}
          placeholderTextColor={theme.textSecondary}
          value={input}
          onChangeText={setInput}
          multiline
          editable={!generating}
          cursorColor={theme.accent}
          selectionColor={theme.accent}
          accessibilityLabel="Message"
        />
        {/* With an accessory (home screen) the buttons get their own row;
            without one (chat page) Send sits beside the input, at its bottom. */}
        <View style={accessory ? styles.row : undefined}>
          {accessory && <View style={styles.accessory}>{accessory}</View>}
          {sendButton}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, borderTopWidth: StyleSheet.hairlineWidth },
  status: { marginBottom: Spacing.one, marginLeft: Spacing.one },
  box: { borderRadius: 24, paddingLeft: Spacing.three, paddingRight: Spacing.one, paddingVertical: Spacing.one },
  input: { fontSize: 16, maxHeight: 140, minHeight: 40, paddingVertical: Spacing.two, textAlignVertical: 'top' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  inline: { flexDirection: 'row', alignItems: 'flex-end' },
  // Same height as the send button (40 + 2×4 margin) so one line of text is centred on it
  inlineInput: { flex: 1, minHeight: 48, textAlignVertical: 'center' },
  accessory: { flex: 1, flexDirection: 'row' },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', margin: 4 },
});
