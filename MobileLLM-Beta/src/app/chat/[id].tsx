/**
 * A conversation. The page only wires things together: turns live in the
 * chat store, so typing or streaming never re-renders the whole page
 * (Project_Docs/Beta/Truns Updates.jpg).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import Avatar from '@/components/Avatar';
import ChatArea from '@/components/ChatArea';
import ChatBox from '@/components/ChatBox';
import KeyboardAvoider from '@/components/KeyboardAvoider';
import ModelPicker, { modelIcon } from '@/components/ModelPicker';
import { ThemedText } from '@/components/themed-text';
import { Banner, IconButton } from '@/components/ui';
import { NEARLY_FULL } from '@/chat/memory';
import { Spacing } from '@/constants/theme';
import { ChatAccent, useTheme } from '@/hooks/use-theme';
import { engine, useEngine } from '@/state/engine';
import { useChat } from '@/state/chat';
import { received } from '@/state/handoff';
import { characterOf, useLibrary } from '@/state/library';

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

function ChatScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const [draft] = useState(() => received(from)[0]);
  const theme = useTheme();

  const chat = useChat((s) => s.chat);
  const busy = useChat((s) => s.busy);
  const error = useChat((s) => s.error);
  const { send, stop, setModel } = useChat.getState();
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
  else if (generating && !stopping && !busy) disabledReason = 'Another chat is still writing a reply.';

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen
        options={{
          title: chat?.title ?? '',
          headerTitle: () => (
            <View style={styles.headerTitle}>
              {partner && <Avatar name={partner.name} uri={partner.avatarUri} size={32} />}
              <View style={{ flexShrink: 1 }}>
                <ThemedText type="smallBold" numberOfLines={1}>
                  {chat?.title ?? ''}
                </ThemedText>
                {partner && (
                  <ThemedText type="small" numberOfLines={1} style={{ color: theme.textSecondary, fontSize: 12 }}>
                    with {partner.name}
                  </ThemedText>
                )}
              </View>
            </View>
          ),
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
                <ThemedText type="small" numberOfLines={1} style={{ color: theme.textSecondary, maxWidth: 96 }}>
                  {model.name}
                </ThemedText>
              </View>
              ) : null}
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
        <ChatArea />
        <ChatNotices />
        <ChatBox
          initialText={draft}
          onSend={(t) => void send(t)}
          onStop={stop}
          generating={busy}
          disabledReason={busy ? null : disabledReason}
        />
      </KeyboardAvoider>
    </View>
  );
}

const styles = StyleSheet.create({
  headerTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, maxWidth: 180 },
  headerRight: { flexDirection: 'row', alignItems: 'center' },
  screen: { flex: 1 },
  headerModel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pickRow: { gap: Spacing.one },
  forgotten: { marginHorizontal: Spacing.three, marginVertical: Spacing.one, fontSize: 12 },
  picker: { marginHorizontal: Spacing.three, flexDirection: 'row' },
});
