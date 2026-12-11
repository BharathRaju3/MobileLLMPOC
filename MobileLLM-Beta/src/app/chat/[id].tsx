/**
 * A conversation. The page only wires things together: turns live in the
 * chat store, so typing or streaming never re-renders the whole page
 * (Project_Docs/Beta/Truns Updates.jpg).
 */
import { useHeaderHeight } from '@react-navigation/elements';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import React, { useEffect } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, StyleSheet, View } from 'react-native';

import Avatar from '@/components/Avatar';
import ChatArea from '@/components/ChatArea';
import ChatBox from '@/components/ChatBox';
import ModelPicker from '@/components/ModelPicker';
import { ThemedText } from '@/components/themed-text';
import { Banner, IconButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { ChatAccent, useTheme } from '@/hooks/use-theme';
import { engine, useEngine } from '@/state/engine';
import { useChat } from '@/state/chat';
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

function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const headerHeight = useHeaderHeight();

  const chat = useChat((s) => s.chat);
  const busy = useChat((s) => s.busy);
  const error = useChat((s) => s.error);
  const { send, stop, setModel } = useChat.getState();
  const models = useLibrary((s) => s.models);
  const partner = useLibrary((s) =>
    characterOf(s.characters, s.chats.find((c) => c.id === chat?.id)?.partnerId ?? null, 'assistant'),
  );
  const { loadedModelId, loadingModelId, loadError, generating, stopping } = useEngine();
  const forgotten = useChat((s) => s.forgotten);

  useEffect(() => {
    if (!id) return;
    void useChat.getState().open(id);
    return () => void useChat.getState().leave(id);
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
      <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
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

        <ChatArea />
        {forgotten > 0 && (
          <ThemedText type="small" style={[styles.forgotten, { color: theme.textSecondary }]}>
            This chat is longer than the model&apos;s memory: it no longer sees the oldest {forgotten} messages.
          </ThemedText>
        )}
        <ChatBox onSend={(t) => void send(t)} onStop={stop} generating={busy} disabledReason={busy ? null : disabledReason} />
      </KeyboardAvoidingView>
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
  forgotten: { marginHorizontal: Spacing.three, marginBottom: Spacing.one, fontSize: 12 },
  picker: { marginHorizontal: Spacing.three, flexDirection: 'row' },
});
