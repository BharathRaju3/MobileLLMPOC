/**
 * A conversation. The page only wires things together: turns live in the
 * chat store, so typing or streaming never re-renders the whole page
 * (Project_Docs/Truns Updates.jpg).
 */
import { useHeaderHeight } from '@react-navigation/elements';
import { Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, StyleSheet, View } from 'react-native';

import ChatArea from '@/components/ChatArea';
import ChatBox from '@/components/ChatBox';
import ModelPicker from '@/components/ModelPicker';
import { ThemedText } from '@/components/themed-text';
import { Banner } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { engine, useEngine } from '@/state/engine';
import { useChat } from '@/state/chat';
import { useLibrary } from '@/state/library';

export default function ChatPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const headerHeight = useHeaderHeight();

  const chat = useChat((s) => s.chat);
  const busy = useChat((s) => s.busy);
  const error = useChat((s) => s.error);
  const { send, stop, setModel } = useChat.getState();
  const models = useLibrary((s) => s.models);
  const { loadedModelId, loadingModelId, loadError, generating } = useEngine();

  useEffect(() => {
    if (id) void useChat.getState().open(id);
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
  else if (generating && !busy) disabledReason = 'Another chat is still writing a reply.';

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen
        options={{
          title: chat?.title ?? '',
          headerRight: () =>
            model ? (
              <View style={styles.headerModel}>
                {loading ? (
                  <ActivityIndicator size="small" color={theme.textSecondary} />
                ) : (
                  <View style={[styles.dot, { backgroundColor: ready ? theme.success : theme.textSecondary }]} />
                )}
                <ThemedText type="small" numberOfLines={1} style={{ color: theme.textSecondary, maxWidth: 140 }}>
                  {model.name}
                </ThemedText>
              </View>
            ) : null,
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

        <ChatArea assistantName={model?.name ?? 'Assistant'} />
        <ChatBox onSend={(t) => void send(t)} onStop={stop} generating={busy} disabledReason={busy ? null : disabledReason} />
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  headerModel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pickRow: { gap: Spacing.one },
  picker: { marginHorizontal: Spacing.three, flexDirection: 'row' },
});
