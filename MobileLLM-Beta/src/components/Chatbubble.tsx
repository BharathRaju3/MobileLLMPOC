/**
 * One turn, laid out as in Project_Docs/Beta/UI_UX/ChatPageArchitecture.jpg:
 *
 *   [PFP] Name                (the character who wrote the turn)
 *   Message
 *   < i/n >  ↻  ⧉        (bubble options)
 */
import * as Clipboard from 'expo-clipboard';
import { memo } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import Avatar from '@/components/Avatar';
import { ThemedText } from '@/components/themed-text';
import { Button, IconButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useChat } from '@/state/chat';
import { characterOf, useLibrary } from '@/state/library';
import { activeMessage, type Turn } from '@/types/ChatTypes';

interface Props {
  turn: Turn;
  /** Latest turn in the chat: only it can be regenerated or continued. */
  isLast: boolean;
}

/** The text of a message, or the live stream while it's being written. */
function MessageText({
  messageId,
  content,
  color,
  generating,
}: {
  messageId: string;
  content: string;
  color: string;
  generating: boolean;
}) {
  const streamed = useChat((s) => (s.streaming?.messageId === messageId ? s.streaming.text : null));
  const text = streamed ?? content;
  // Stopped before the first word: no text, and nothing to wait for.
  if (!text && !generating) return null;
  if (!text) return <ActivityIndicator size="small" color={color} style={styles.thinking} />;
  return (
    <ThemedText selectable style={[styles.messageText, { color }]}>
      {text}
    </ThemedText>
  );
}

function Chatbubble({ turn, isLast }: Props) {
  const theme = useTheme();
  const author = useLibrary((s) => characterOf(s.characters, turn.characterId, turn.role === 'user' ? 'user' : 'assistant'));
  const busy = useChat((s) => s.busy);
  const { regenerate, continueReply, retry, discard, showVariant } = useChat.getState();
  const message = activeMessage(turn);
  if (!message) return null;

  const isUser = turn.role === 'user';
  const index = turn.messages.findIndex((m) => m.id === message.id);
  const count = turn.messages.length;
  const generating = message.status === 'generating';
  const fg = isUser ? theme.onBubbleUser : theme.text;

  return (
    <View style={[styles.row, isUser ? styles.rowUser : styles.rowAssistant]}>
      <View
        style={[
          styles.bubble,
          isUser
            ? { backgroundColor: theme.bubbleUser, borderBottomRightRadius: 4 }
            : { backgroundColor: theme.bubbleAssistant, borderBottomLeftRadius: 4 },
        ]}>
        {!isUser && author && (
          <View style={styles.topBar}>
            <Avatar name={author.name} uri={author.avatarUri} size={24} />
            <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
              {author.name}
            </ThemedText>
          </View>
        )}

        <MessageText messageId={message.id} content={message.content} color={fg} generating={generating} />

        {message.status === 'stopped' && (
          <ThemedText type="small" style={[styles.note, { color: theme.textSecondary }]}>
            {message.error ? `Stopped: ${message.error}` : 'Stopped'}
          </ThemedText>
        )}
        {message.status === 'error' && (
          <View style={styles.errorBox}>
            <ThemedText type="small" style={{ color: theme.danger }}>
              {message.error ?? 'Something went wrong.'}
            </ThemedText>
            <View style={styles.errorActions}>
              {isLast && <Button title="Retry" icon="refresh" kind="secondary" disabled={busy} onPress={() => retry(turn.id)} />}
              <Button title="Discard" kind="danger" disabled={busy} onPress={() => discard(message.id)} />
            </View>
          </View>
        )}
      </View>

      {!generating && message.status !== 'error' && (
        <View style={[styles.options, isUser && styles.optionsUser]}>
          {count > 1 && (
            <>
              <IconButton icon="chevron-back" label="Previous version" disabled={busy || index === 0} onPress={() => showVariant(turn.id, -1)} />
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                {index + 1}/{count}
              </ThemedText>
              <IconButton icon="chevron-forward" label="Next version" disabled={busy || index === count - 1} onPress={() => showVariant(turn.id, 1)} />
            </>
          )}
          {!isUser && isLast && message.status === 'stopped' && (
            <IconButton icon="play-forward" label="Continue reply" disabled={busy} onPress={() => continueReply(turn.id)} />
          )}
          {!isUser && isLast && (
            <IconButton icon="refresh" label="Regenerate reply" disabled={busy} onPress={() => regenerate(turn.id)} />
          )}
          {!!message.content && (
            <IconButton icon="copy-outline" label="Copy message" onPress={() => Clipboard.setStringAsync(message.content)} />
          )}
        </View>
      )}
    </View>
  );
}

export default memo(Chatbubble);

const styles = StyleSheet.create({
  row: { paddingHorizontal: Spacing.three, marginVertical: Spacing.one },
  rowUser: { alignItems: 'flex-end' },
  rowAssistant: { alignItems: 'flex-start' },
  bubble: { maxWidth: '88%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginBottom: Spacing.one },
  messageText: { fontSize: 16, lineHeight: 23, fontWeight: 400 },
  thinking: { alignSelf: 'flex-start', marginVertical: 4 },
  note: { marginTop: Spacing.one, fontStyle: 'italic' },
  errorBox: { gap: Spacing.two, marginTop: Spacing.one },
  errorActions: { flexDirection: 'row', gap: Spacing.two },
  options: { flexDirection: 'row', alignItems: 'center' },
  optionsUser: { justifyContent: 'flex-end' },
});
