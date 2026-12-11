/**
 * One turn, laid out as in Project_Docs/Beta/UI_UX/ChatPageArchitecture.jpg:
 *
 *   [PFP] Name                (the character who wrote the turn)
 *   Message
 *   < i/n >  ↻  ⧉  …     (bubble options; "…" opens the rest)
 */
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { memo, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import Avatar from '@/components/Avatar';
import { explain } from '@/components/ChatMenu';
import FormattedText from '@/components/FormattedText';
import { MenuSheet, TextSheet } from '@/components/Sheets';
import { ThemedText } from '@/components/themed-text';
import { Button, IconButton } from '@/components/ui';
import { CUT_NOTE } from '@/chat/generate';
import { Spacing } from '@/constants/theme';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { useTheme } from '@/hooks/use-theme';
import { useChat } from '@/state/chat';
import { handOver } from '@/state/handoff';
import { characterOf, useLibrary } from '@/state/library';
import { activeMessage, type Message, type Turn } from '@/types/ChatTypes';

interface Props {
  turn: Turn;
  /** Latest turn in the chat: only it can be regenerated or continued. */
  isLast: boolean;
  /** The turn before it is the user's. A greeting answers nothing, so it can't be regenerated. */
  answersUser: boolean;
}

/** How fast the reply was written. */
function statsLine(m: Message): string | null {
  if (!m.stats || !m.stats.completionTokens) return null;
  const { ttftMs, tokensPerSecond, completionTokens } = m.stats;
  return `${tokensPerSecond.toFixed(1)} tokens/s · first word after ${(ttftMs / 1000).toFixed(1)} s · ${completionTokens} tokens`;
}

/** Everything else that can be done with a message. */
function MoreMenu({ turn, message, onEdit, onClose }: { turn: Turn; message: Message; onEdit: () => void; onClose: () => void }) {
  const { pin, discard } = useChat.getState();
  const versions = turn.messages.length;

  // To the prompt editor, to give it a name and trim it first.
  const savePrompt = () =>
    router.push({
      pathname: '/text/[kind]/[id]',
      params: { kind: 'prompts', id: 'new', from: handOver(repo.titleFrom(message.content), message.content) },
    });
  const branch = async () => {
    const id = await repo.copyChat(await getDb(), turn.chatId, turn.id);
    await useLibrary.getState().refresh();
    router.replace({ pathname: '/chat/[id]', params: { id } });
    await useChat.getState().open(id);
    useChat.getState().notify('This is a new chat, branched from here. The old one is unchanged.');
  };
  const confirmDelete = () =>
    Alert.alert(
      versions > 1 ? 'Delete this version?' : 'Delete this message?',
      versions > 1 ? 'The other versions stay.' : 'The model will no longer see it either.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void discard(message.id).catch(explain("Couldn't delete it")) },
      ],
    );

  return (
    <MenuSheet
      title="Message"
      note={statsLine(message)}
      onClose={onClose}
      items={[
        { icon: 'create-outline', title: 'Edit', onPress: onEdit },
        {
          icon: message.pinned ? 'pin' : 'pin-outline',
          title: message.pinned ? 'Unpin from memory' : 'Pin to memory',
          onPress: () => void pin(message.id, !message.pinned).catch(explain("Couldn't pin it")),
        },
        { icon: 'bookmark-outline', title: 'Save as prompt', onPress: savePrompt },
        { icon: 'git-branch-outline', title: 'New chat from here', onPress: () => void branch().catch(explain("Couldn't copy the chat")) },
        { icon: 'trash-outline', title: versions > 1 ? 'Delete this version' : 'Delete', danger: true, onPress: confirmDelete },
      ]}
    />
  );
}

/** The text of a message, or the live stream while it's being written. */
function MessageText({
  messageId,
  content,
  color,
  isUser,
  generating,
}: {
  messageId: string;
  content: string;
  color: string;
  isUser: boolean;
  generating: boolean;
}) {
  const theme = useTheme();
  const streamed = useChat((s) => (s.streaming?.messageId === messageId ? s.streaming.text : null));
  const text = streamed ?? content;
  // Stopped before the first word: no text, and nothing to wait for.
  if (!text && !generating) return null;
  if (!text) return <ActivityIndicator size="small" color={color} style={styles.thinking} />;
  // The secondary colour isn't readable on the user's bubble.
  return (
    <FormattedText text={text} writing={generating} color={color} actionColor={isUser ? color : theme.textSecondary} lineColor={isUser ? color : theme.border} />
  );
}

function Chatbubble({ turn, isLast, answersUser }: Props) {
  const theme = useTheme();
  const author = useLibrary((s) => characterOf(s.characters, turn.characterId, turn.role === 'user' ? 'user' : 'assistant'));
  const busy = useChat((s) => s.busy);
  const { answer, regenerate, continueReply, retry, discard, edit, showVariant } = useChat.getState();
  const [open, setOpen] = useState<'menu' | 'edit' | null>(null);
  const message = activeMessage(turn);
  if (!message) return null;

  const isUser = turn.role === 'user';
  const index = turn.messages.findIndex((m) => m.id === message.id);
  const count = turn.messages.length;
  const generating = message.status === 'generating';
  const canRedo = !isUser && isLast && answersUser;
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
            {message.modelName && (
              <ThemedText type="small" numberOfLines={1} style={[styles.model, { color: theme.textSecondary }]}>
                {message.modelName}
              </ThemedText>
            )}
          </View>
        )}

        <MessageText messageId={message.id} content={message.content} color={fg} isUser={isUser} generating={generating} />

        {message.pinned && (
          <ThemedText type="small" style={[styles.note, { color: isUser ? fg : theme.textSecondary }]}>
            Pinned: always remembered
          </ThemedText>
        )}
        {message.status === 'stopped' && (
          <ThemedText type="small" style={[styles.note, { color: theme.textSecondary }]}>
            {message.error === CUT_NOTE ? CUT_NOTE : message.error ? `Stopped: ${message.error}` : 'Stopped'}
          </ThemedText>
        )}
        {message.status === 'error' && (
          <View style={styles.errorBox}>
            <ThemedText type="small" style={{ color: theme.danger }}>
              {message.error ?? 'Something went wrong.'}
            </ThemedText>
            <View style={styles.errorActions}>
              {canRedo && <Button title="Retry" icon="refresh" kind="secondary" disabled={busy} onPress={() => retry(turn.id)} />}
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
          {isUser && isLast && (
            <IconButton icon="arrow-undo" label="Get a reply" disabled={busy} onPress={() => answer()} />
          )}
          {canRedo && (
            <IconButton icon="play-forward" label="Continue reply" disabled={busy} onPress={() => continueReply(turn.id)} />
          )}
          {canRedo && (
            <IconButton icon="refresh" label="Regenerate reply" disabled={busy} onPress={() => regenerate(turn.id)} />
          )}
          {!!message.content && (
            <IconButton icon="copy-outline" label="Copy message" onPress={() => Clipboard.setStringAsync(message.content)} />
          )}
          {!!message.content && (
            <IconButton icon="ellipsis-horizontal" label="More" disabled={busy} onPress={() => setOpen('menu')} />
          )}
        </View>
      )}
      {open === 'menu' && <MoreMenu turn={turn} message={message} onEdit={() => setOpen('edit')} onClose={() => setOpen(null)} />}
      {open === 'edit' && (
        <TextSheet
          title="Edit message"
          initial={message.content}
          multiline
          onSave={(text) => void edit(message.id, text).catch(explain("Couldn't save it"))}
          onClose={() => setOpen(null)}
        />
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
  model: { flexShrink: 1, fontSize: 12 },
  thinking: { alignSelf: 'flex-start', marginVertical: 4 },
  note: { marginTop: Spacing.one, fontStyle: 'italic' },
  errorBox: { gap: Spacing.two, marginTop: Spacing.one },
  errorActions: { flexDirection: 'row', gap: Spacing.two },
  options: { flexDirection: 'row', alignItems: 'center' },
  optionsUser: { justifyContent: 'flex-end' },
});
