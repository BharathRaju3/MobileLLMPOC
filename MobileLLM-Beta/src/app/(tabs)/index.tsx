/**
 * My Chats, as sketched in Project_Docs/Beta/UI_UX/Untitled drawing.jpg:
 *
 *   My Chats                         …
 *   ┌ Start a New Chat…                         ┐
 *   └ [Character ▾] [Selected Model ▾]   [Send] ┘
 *   Or Continue…
 *   ┌ previous chats                 ┐
 */
import { router } from 'expo-router';
import React from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';

import Avatar from '@/components/Avatar';
import CharacterPicker from '@/components/CharacterPicker';
import ChatBox from '@/components/ChatBox';
import ModelPicker from '@/components/ModelPicker';
import { ThemedText } from '@/components/themed-text';
import { IconButton, ScreenHeader } from '@/components/ui';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { useTheme } from '@/hooks/use-theme';
import { useChat } from '@/state/chat';
import { useEngine } from '@/state/engine';
import { characterOf, useLibrary } from '@/state/library';
import type { ChatListItem } from '@/types/ChatTypes';

function when(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function ChatTile({ chat, modelName }: { chat: ChatListItem; modelName: string | null }) {
  const theme = useTheme();
  const partner = useLibrary((s) => characterOf(s.characters, chat.partnerId, 'assistant'));
  const deleteChat = useLibrary((s) => s.deleteChat);
  const confirmDelete = () =>
    Alert.alert('Delete this chat?', `"${chat.title}" will be deleted. This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          useChat.getState().abort(chat.id);
          void deleteChat(chat.id);
        },
      },
    ]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open chat ${chat.title}`}
      onPress={() => router.push({ pathname: '/chat/[id]', params: { id: chat.id } })}
      onLongPress={confirmDelete}
      style={({ pressed }) => [styles.tile, { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement }]}>
      {partner && <Avatar name={partner.name} uri={partner.avatarUri} size={44} />}
      <View style={styles.tileBody}>
        <View style={styles.tileTop}>
          <ThemedText type="smallBold" numberOfLines={1} style={{ flex: 1 }}>
            {chat.title}
          </ThemedText>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {when(chat.updatedAt)}
          </ThemedText>
        </View>
        <ThemedText type="small" numberOfLines={2} style={{ color: theme.textSecondary }}>
          {chat.lastMessage ?? 'No messages yet'}
        </ThemedText>
        <ThemedText type="small" style={{ color: modelName ? theme.textSecondary : theme.warning, fontSize: 12 }}>
          {modelName ?? 'Model removed'}
        </ThemedText>
      </View>
      <IconButton icon="trash-outline" label={`Delete chat ${chat.title}`} onPress={confirmDelete} />
    </Pressable>
  );
}

export default function ChatsScreen() {
  const theme = useTheme();
  const chats = useLibrary((s) => s.chats);
  const models = useLibrary((s) => s.models);
  const defaultModelId = useLibrary((s) => s.defaultModelId);
  const setDefaultModel = useLibrary((s) => s.setDefaultModel);
  const generating = useEngine((s) => s.generating && !s.stopping);
  // The character last picked here, remembered across restarts.
  const partnerId = useLibrary((s) => s.lastPartnerId);
  const setPartnerId = useLibrary((s) => s.setLastPartner);

  const start = async (text: string) => {
    if (!defaultModelId) return;
    const chat = await repo.createChat(await getDb(), { modelId: defaultModelId, partnerId });
    await useLibrary.getState().refresh(); // so the chat page finds its partner at once
    await useChat.getState().open(chat.id);
    router.push({ pathname: '/chat/[id]', params: { id: chat.id } });
    void useChat.getState().send(text); // waits for the model to load if needed
  };

  const header = (
    <View>
      <View style={[styles.composer, { borderColor: theme.border }]}>
        <ChatBox
          onSend={start}
          onStop={() => {}}
          generating={false}
          disabledReason={
            !defaultModelId
              ? 'Download a model in the Models tab to start chatting.'
              : generating
                ? 'Another chat is still writing a reply.'
                : null
          }
          placeholder="Start a new chat…"
          insetBottom={false}
          accessory={
            <View style={styles.pickers}>
              <CharacterPicker selectedId={partnerId} onSelect={setPartnerId} />
              <ModelPicker selectedId={defaultModelId} onSelect={setDefaultModel} />
            </View>
          }
        />
      </View>
      {chats.length > 0 && (
        <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
          Or continue…
        </ThemedText>
      )}
    </View>
  );

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScreenHeader
        title="My Chats"
        right={<IconButton icon="settings-outline" label="Settings" size={24} onPress={() => router.push('/settings')} />}
      />
      <FlatList
        data={chats}
        keyExtractor={(c) => c.id}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <ChatTile chat={item} modelName={models.find((m) => m.id === item.modelId)?.name ?? null} />
        )}
        contentContainerStyle={{ paddingBottom: BottomTabInset + Spacing.three }}
        keyboardShouldPersistTaps="handled"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  composer: { marginHorizontal: Spacing.three, borderWidth: 1, borderRadius: 28, overflow: 'hidden', paddingBottom: Spacing.two },
  section: { marginHorizontal: Spacing.three, marginTop: Spacing.four, marginBottom: Spacing.two },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    paddingLeft: Spacing.three,
    paddingVertical: Spacing.three,
    borderRadius: Spacing.three,
  },
  tileBody: { flex: 1, gap: 2, marginLeft: Spacing.three },
  pickers: { flexDirection: 'row', gap: 6, flexShrink: 1, flexWrap: 'wrap' },
  tileTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
});
