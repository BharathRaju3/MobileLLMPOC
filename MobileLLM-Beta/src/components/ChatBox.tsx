/**
 * Message input. While a reply is generating, Send turns into Stop (PRD B34)
 * and the input is locked until it finishes (US-33).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PickerSheet } from '@/components/Sheets';
import { ThemedText } from '@/components/themed-text';
import { IconButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useChat } from '@/state/chat';
import { useEngine } from '@/state/engine';
import { useLibrary } from '@/state/library';

interface Props {
  onSend: (text: string) => void;
  onStop: () => void;
  generating: boolean;
  /** Why sending is unavailable (no model loaded, …), or null when it is. */
  disabledReason: string | null;
  placeholder?: string;
  /** Text to start with, e.g. a saved prompt. */
  initialText?: string;
  /** Extra controls left of the send button (e.g. the model picker on the home screen). */
  accessory?: React.ReactNode;
  /** Add the bottom safe-area inset (when the box sits at the bottom of the screen). */
  insetBottom?: boolean;
  /** The earlier message this one replies to. */
  replyingTo?: { name: string; text: string; onCancel: () => void } | null;
}

/** Offer to abort once the model has shown nothing new for this long. */
const SLOW_AFTER_MS = 10_000;

/** What the model is doing and, when it goes quiet, a way out. */
function BusyStatus({ onAbort }: { onAbort: () => void }) {
  const theme = useTheme();
  const text = useChat((s) => s.streaming?.text ?? '');
  const summarising = useChat((s) => s.summarising);
  const loading = useEngine((s) => s.loadingModelId !== null);
  const [quiet, setQuiet] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setQuiet(text), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const slow = quiet === text;

  return (
    <View style={styles.busy}>
      <View style={{ flex: 1 }}>
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          {loading ? 'Loading the model…' : summarising ? 'Summarising the chat…' : text ? 'Writing a reply…' : 'Reading the chat…'}
        </ThemedText>
        <ThemedText type="small" style={[styles.closing, { color: theme.textSecondary }]}>
          Closing the app may stop this.
        </ThemedText>
      </View>
      {slow && (
        <Pressable accessibilityRole="button" accessibilityLabel="Taking long? Abort" hitSlop={8} onPress={onAbort} style={styles.abort}>
          <ThemedText type="smallBold" style={{ color: theme.danger }}>
            Taking long? Abort
          </ThemedText>
        </Pressable>
      )}
    </View>
  );
}

export default function ChatBox({
  onSend,
  onStop,
  generating,
  disabledReason,
  placeholder = 'Type a message',
  initialText = '',
  accessory,
  insetBottom = true,
  replyingTo = null,
}: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [input, setInput] = useState(initialText);
  const [choosing, setChoosing] = useState(false);
  const prompts = useLibrary((s) => s.texts.prompts);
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
      {generating ? (
        <BusyStatus onAbort={onStop} />
      ) : (
        disabledReason && (
          <ThemedText type="small" style={[styles.status, { color: theme.textSecondary }]}>
            {disabledReason}
          </ThemedText>
        )
      )}
      {replyingTo && (
        <View style={[styles.reply, { borderColor: theme.accent }]}>
          <View style={{ flex: 1 }}>
            <ThemedText type="smallBold" numberOfLines={1} style={{ color: theme.accent }}>
              Replying to {replyingTo.name}
            </ThemedText>
            <ThemedText type="small" numberOfLines={2} style={{ color: theme.textSecondary }}>
              {replyingTo.text}
            </ThemedText>
          </View>
          <IconButton icon="close" label="Don't reply to this message" onPress={replyingTo.onCancel} />
        </View>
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
        <View style={accessory ? styles.row : styles.buttons}>
          {accessory && <View style={styles.accessory}>{accessory}</View>}
          <View style={styles.promptButton}>
            <IconButton icon="bookmark-outline" label="Insert a saved prompt" disabled={generating} onPress={() => setChoosing(true)} />
          </View>
          {sendButton}
        </View>
      </View>
      {choosing && (
        <PickerSheet
          title="Insert a saved prompt"
          options={prompts.map((p) => ({ id: p.id, title: p.name, subtitle: p.content.replace(/\s+/g, ' ') }))}
          empty="Save the messages you write often, and insert them here."
          onSelect={(id) => {
            const text = prompts.find((p) => p.id === id)?.content ?? '';
            setInput((now) => (now.trim() ? `${now.trimEnd()}\n${text}` : text));
          }}
          onClose={() => setChoosing(false)}
          footer={{
            icon: 'create-outline',
            title: 'Manage prompts',
            onPress: () => router.push({ pathname: '/texts/[kind]', params: { kind: 'prompts' } }),
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, borderTopWidth: StyleSheet.hairlineWidth },
  status: { marginBottom: Spacing.one, marginLeft: Spacing.one },
  busy: { flexDirection: 'row', alignItems: 'center', minHeight: 32, marginLeft: Spacing.one },
  reply: { flexDirection: 'row', alignItems: 'center', borderLeftWidth: 3, paddingLeft: Spacing.two, marginBottom: Spacing.two },
  closing: { fontSize: 12, lineHeight: 16 },
  buttons: { flexDirection: 'row' },
  promptButton: { height: 48, justifyContent: 'center' },
  abort: { minHeight: 32, justifyContent: 'center', paddingHorizontal: Spacing.two },
  box: { borderRadius: 24, paddingLeft: Spacing.three, paddingRight: Spacing.one, paddingVertical: Spacing.one },
  input: { fontSize: 16, maxHeight: 140, minHeight: 40, paddingVertical: Spacing.two, textAlignVertical: 'top' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  inline: { flexDirection: 'row', alignItems: 'flex-end' },
  // Same height as the send button (40 + 2×4 margin) so one line of text is centred on it
  inlineInput: { flex: 1, minHeight: 48, textAlignVertical: 'center' },
  accessory: { flex: 1, flexDirection: 'row' },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', margin: 4 },
});
