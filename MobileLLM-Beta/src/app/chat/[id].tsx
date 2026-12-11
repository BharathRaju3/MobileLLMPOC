/**
 * A conversation. The page only wires things together: turns live in the
 * chat store, so typing or streaming never re-renders the whole page
 * (Project_Docs/Beta/Truns Updates.jpg).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import Avatar from '@/components/Avatar';
import ChatArea from '@/components/ChatArea';
import ChatBox from '@/components/ChatBox';
import ChatSearch from '@/components/ChatSearch';
import FloatingPicture from '@/components/FloatingPicture';
import KeyboardAvoider from '@/components/KeyboardAvoider';
import { confirmDeleteMany, SelectionBar } from '@/components/Lists';
import ModelPicker, { modelIcon } from '@/components/ModelPicker';
import { ThemedText } from '@/components/themed-text';
import { Banner, IconButton } from '@/components/ui';
import { excerpt } from '@/chat/generate';
import { NEARLY_FULL } from '@/chat/memory';
import { Spacing } from '@/constants/theme';
import { useBack } from '@/hooks/use-back';
import { ChatAccent, useTheme } from '@/hooks/use-theme';
import { engine, useEngine } from '@/state/engine';
import { useChat } from '@/state/chat';
import { received } from '@/state/handoff';
import { characterOf, useLibrary } from '@/state/library';
import { activeMessage, type Character, type Chat } from '@/types/ChatTypes';

/** The chat's own accent colours everything inside it (B30). */
export default function ChatPage() {
  const accent = useChat((s) => s.chat?.accent ?? null);
  return (
    <ChatAccent.Provider value={accent}>
      <ChatScreen />
    </ChatAccent.Provider>
  );
}

/** How long good news stays on screen. */
const NOTICE_MS = 5000;

/** Above the message box: an offer to summarise, or good news. */
function ChatNotices() {
  // One by one: the whole store changes with every streamed word.
  const notice = useChat((s) => s.notice);
  const busy = useChat((s) => s.busy);
  const offerSummary = useChat((s) => s.offerSummary);
  const summaries = useLibrary((s) => s.summaries);
  const { notify, summarise, declineSummary } = useChat.getState();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice, notify]);

  if (notice) return <Banner color="success" text={notice} />;
  if (!busy && offerSummary && summaries === 'ask') {
    return (
      <Banner
        color="accent"
        text="This chat is getting long. Summarise the older messages, so the model remembers what matters?"
        action={{ title: 'Summarise', onPress: () => void summarise() }}
        onDismiss={declineSummary}
      />
    );
  }
  return null;
}

/** At the top, for as long as it is true: the chat memory is nearly full, or was too small. */
function MemoryWarning() {
  const theme = useTheme();
  const memory = useChat((s) => s.memory);
  const forgotten = useChat((s) => s.forgotten);
  const full = memory !== null && memory >= NEARLY_FULL;
  if (!forgotten && !full) return null;
  return (
    <ThemedText type="small" style={[styles.forgotten, { color: theme.warning }]}>
      {forgotten > 0
        ? `This chat is longer than the model's memory: it no longer sees the oldest ${forgotten} messages.`
        : `Chat memory ${Math.min(100, Math.round(memory! * 100))}% full. The model will soon forget the oldest messages.`}
    </ThemedText>
  );
}

const DOUBLE_TAP_MS = 300;
/** The back arrow, the model, and the two buttons beside the title. */
const HEADER_REST_PX = 250;

/** Who the chat is with, and its name. A double tap (or a long press) opens the character's page. */
function ChatTitle({ chat, partner }: { chat: Chat | null; partner: Character | undefined }) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const [lastTap, setLastTap] = useState(0);
  const open = () => partner && router.push({ pathname: '/character/[id]', params: { id: partner.id } });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${partner?.name ?? 'Chat'}: ${chat?.title ?? ''}`}
      accessibilityHint="Opens the character's page"
      // A screen reader has its own double tap, which arrives as one.
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={open}
      onPress={(e) => {
        const now = e.nativeEvent.timestamp;
        const second = now - lastTap < DOUBLE_TAP_MS;
        setLastTap(second ? 0 : now);
        if (second) open();
      }}
      onLongPress={open}
      style={[styles.headerTitle, { maxWidth: Math.max(110, width - HEADER_REST_PX) }]}>
      {partner && <Avatar name={partner.name} uri={partner.avatarUri} size={32} />}
      <View style={{ flexShrink: 1 }}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {partner?.name ?? ''}
        </ThemedText>
        <ThemedText type="small" numberOfLines={1} style={{ color: theme.textSecondary, fontSize: 12, lineHeight: 16 }}>
          {chat?.title ?? ''}
        </ThemedText>
      </View>
    </Pressable>
  );
}

const stopSelecting = () => useChat.getState().select(null);

/** While messages are being picked to delete. */
function MessageSelection() {
  const selected = useChat((s) => s.selected);
  useBack(selected !== null, stopSelecting);
  if (!selected) return null;
  const { selectAll, deleteSelected } = useChat.getState();
  return (
    <SelectionBar
      selection={{ ids: selected, all: selectAll, clear: stopSelecting }}
      onDelete={() =>
        confirmDeleteMany(selected.length, 'message', 'messages', 'Every version of them goes, and the model will no longer see them either.', deleteSelected)
      }
    />
  );
}

/** The message box, with the message it replies to. */
function Composer({ draft, disabledReason }: { draft: string; disabledReason: string | null }) {
  const busy = useChat((s) => s.busy);
  const quoted = useChat((s) => s.turns.find((t) => t.id === s.replyTo));
  const author = useLibrary((s) => quoted && characterOf(s.characters, quoted.characterId, quoted.role === 'user' ? 'user' : 'assistant'));
  const { send, stop, setReplyTo } = useChat.getState();
  return (
    <ChatBox
      initialText={draft}
      onSend={(t) => void send(t)}
      onStop={stop}
      generating={busy}
      disabledReason={busy ? null : disabledReason}
      replyingTo={
        quoted ? { name: author?.name ?? 'a message', text: excerpt(activeMessage(quoted)?.content ?? '', 160), onCancel: () => setReplyTo(null) } : null
      }
    />
  );
}

function ChatScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const [draft] = useState(() => received(from)[0]);
  const theme = useTheme();

  const chat = useChat((s) => s.chat);
  const busy = useChat((s) => s.busy);
  const error = useChat((s) => s.error);
  const { setModel } = useChat.getState();
  const [searching, setSearching] = useState(false);
  const closeSearch = useCallback(() => setSearching(false), []);
  const models = useLibrary((s) => s.models);
  const partner = useLibrary((s) =>
    characterOf(s.characters, s.chats.find((c) => c.id === chat?.id)?.partnerId ?? null, 'assistant'),
  );
  const { loadedModelId, loadingModelId, loadError, generating, stopping } = useEngine();

  // On focus, not once: another chat may have been opened on top of this one.
  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      void useChat.getState().open(id);
      void useLibrary.getState().setLastChat(id).catch((e) => console.warn('[chat] last chat', e));
    }, [id]),
  );
  useEffect(() => {
    if (id) return () => void useChat.getState().leave(id);
  }, [id]);

  const model = models.find((m) => m.id === chat?.modelId) ?? null;
  const ready = !!model && loadedModelId === model.id;
  const loading = !!model && loadingModelId === model.id;
  const failed = model && loadError?.modelId === model.id ? loadError.message : null;

  let disabledReason: string | null = null;
  if (!chat) disabledReason = 'Opening chat…';
  else if (!model) disabledReason = 'Choose a model for this chat to continue.';
  else if (loading) disabledReason = `Loading ${model.name}… the first load takes a few seconds.`;
  else if (!ready) disabledReason = `${model.name} isn't loaded.`;
  else if (generating && !stopping && !busy) disabledReason = 'The model is busy with another chat or app.';

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen
        options={{
          title: chat?.title ?? '',
          headerTitle: () => <ChatTitle chat={chat} partner={partner} />,
          headerRight: () => (
            <View style={styles.headerRight}>
              {model ? (
              <View style={styles.headerModel}>
                {loading ? (
                  <ActivityIndicator size="small" color={theme.textSecondary} />
                ) : (
                  <View style={[styles.dot, { backgroundColor: ready ? theme.success : theme.textSecondary }]} />
                )}
                {/* So it is always clear when a chat leaves the phone. */}
                {model.api && <Ionicons name={modelIcon(model)} size={14} color={theme.textSecondary} />}
                <ThemedText type="small" numberOfLines={1} style={{ color: theme.textSecondary, maxWidth: 72 }}>
                  {model.name}
                </ThemedText>
              </View>
              ) : null}
              <IconButton icon="search" label="Search in this chat" size={22} onPress={() => setSearching((s) => !s)} />
              <IconButton
                icon="options-outline"
                label="Chat settings"
                size={22}
                onPress={() => chat && router.push({ pathname: '/chat-settings/[id]', params: { id: chat.id } })}
              />
            </View>
          ),
        }}
      />
      <KeyboardAvoider>
        <MessageSelection />
        {searching && <ChatSearch onClose={closeSearch} />}
        {chat && !model && (
          <View style={styles.pickRow}>
            <Banner color="warning" text="The model this chat used was removed. Pick another to keep chatting." />
            <View style={styles.picker}>
              <ModelPicker selectedId={null} onSelect={(mid) => void setModel(mid)} />
            </View>
          </View>
        )}
        {failed && model && (
          <Banner color="danger" text={failed} action={{ title: 'Retry', onPress: () => void engine.ensureLoaded(model).catch(() => {}) }} />
        )}
        {model && !ready && !loading && !failed && !busy && (
          <Banner
            color="accent"
            text={`${model.name} isn't loaded.`}
            action={{ title: 'Load', onPress: () => void engine.ensureLoaded(model).catch(() => {}) }}
          />
        )}
        {error && <Banner color="danger" text={error} />}

        <MemoryWarning />
        <View style={styles.area}>
          <ChatArea />
          <FloatingPicture />
        </View>
        <ChatNotices />
        <Composer draft={draft} disabledReason={disabledReason} />
      </KeyboardAvoider>
    </View>
  );
}

const styles = StyleSheet.create({
  area: { flex: 1 },
  headerTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 48 },
  headerRight: { flexDirection: 'row', alignItems: 'center' },
  screen: { flex: 1 },
  headerModel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pickRow: { gap: Spacing.one },
  forgotten: { marginHorizontal: Spacing.three, marginVertical: Spacing.one, fontSize: 12 },
  picker: { marginHorizontal: Spacing.three, flexDirection: 'row' },
});
