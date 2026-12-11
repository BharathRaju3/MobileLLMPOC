/**
 * My Chats, as sketched in Project_Docs/Beta/UI_UX/Untitled drawing.jpg:
 *
 *   My Chats                         …
 *   ┌ Start a New Chat…                         ┐
 *   └ [Character ▾] [Model ▾] [Scenario ▾] [Send] ┘
 *   Or Continue…                    (search)
 *   ┌ previous chats                 ┐
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, SectionList, StyleSheet, View } from 'react-native';

import { exportChats, type ChatFormat } from '@/characters/transfer';
import Avatar from '@/components/Avatar';
import CharacterPicker from '@/components/CharacterPicker';
import ChatBox from '@/components/ChatBox';
import ChatMenu, { explain } from '@/components/ChatMenu';
import { confirmDeleteMany, ListTools, NothingFound, SelectionBar, Tick, WithToTop } from '@/components/Lists';
import ModelPicker from '@/components/ModelPicker';
import { TextPicker } from '@/components/RoleplayPickers';
import { ThemedText } from '@/components/themed-text';
import { Hint, IconButton, ScreenHeader } from '@/components/ui';
import { excerpt } from '@/chat/generate';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { withoutTags } from '@/formats/html';
import { useList } from '@/hooks/use-list';
import { useSelection, type Selection } from '@/hooks/use-selection';
import { useTheme } from '@/hooks/use-theme';
import { useChat } from '@/state/chat';
import { useEngine } from '@/state/engine';
import { characterOf, useLibrary } from '@/state/library';
import { chatFilters } from '@/state/lists';
import type { ChatListItem } from '@/types/ChatTypes';

function when(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

/** The first lines of a message, without the marks of its formatting. A page of HTML can begin with a lot of styles. */
const preview = (message: string | null) => excerpt(withoutTags((message ?? '').slice(0, 4000)), 160);

/** Who the chat is with, then its name if it was given one, or else what was said last. */
function ChatTile({ chat, modelName, selection }: { chat: ChatListItem; modelName: string | null; selection: Selection }) {
  const theme = useTheme();
  const partner = useLibrary((s) => characterOf(s.characters, chat.partnerId, 'assistant'));
  const last = useLibrary((s) => s.lastChatId === chat.id);
  const [menu, setMenu] = useState(false);
  const picked = selection.has(chat.id);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${selection.active ? 'Select' : 'Open'} chat ${chat.title}`}
      accessibilityState={{ selected: picked }}
      onPress={() => (selection.active ? selection.toggle(chat.id) : router.push({ pathname: '/chat/[id]', params: { id: chat.id } }))}
      onLongPress={() => selection.toggle(chat.id)}
      style={({ pressed }) => [styles.tile, { backgroundColor: pressed || picked ? theme.backgroundSelected : theme.backgroundElement }]}>
      {selection.active && (
        <View style={styles.tick}>
          <Tick on={picked} />
        </View>
      )}
      {partner && <Avatar name={partner.name} uri={partner.avatarUri} size={44} />}
      <View style={styles.tileBody}>
        <View style={styles.tileTop}>
          {chat.pinned && <Ionicons name="pin" size={14} color={theme.accent} accessibilityLabel="Pinned" />}
          {chat.parentId && <Ionicons name="git-branch-outline" size={14} color={theme.textSecondary} accessibilityLabel="Branch of another chat" />}
          <ThemedText type="smallBold" numberOfLines={1} style={{ flex: 1 }}>
            {partner?.name}
          </ThemedText>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {when(chat.updatedAt)}
          </ThemedText>
        </View>
        {chat.named ? (
          <ThemedText type="small" numberOfLines={2}>
            {chat.title}
          </ThemedText>
        ) : (
          <ThemedText type="small" numberOfLines={2} style={{ color: theme.textSecondary }}>
            {preview(chat.lastMessage) || 'No messages yet'}
          </ThemedText>
        )}
        <ThemedText type="small" style={{ color: modelName ? theme.textSecondary : theme.warning, fontSize: 12 }}>
          {last && <ThemedText style={{ color: theme.accent, fontSize: 12 }}>Last opened · </ThemedText>}
          {modelName ?? 'Model removed'}
        </ThemedText>
      </View>
      {!selection.active && <IconButton icon="ellipsis-vertical" label={`Options for ${chat.title}`} onPress={() => setMenu(true)} />}
      {menu && <ChatMenu chat={chat} onClose={() => setMenu(false)} />}
    </Pressable>
  );
}

const SEARCH_DELAY_MS = 200;

/** The chats that contain `text` in their name or messages, or all of them. */
function useFoundChats(text: string): ChatListItem[] {
  const chats = useLibrary((s) => s.chats);
  const [found, setFound] = useState<{ text: string; ids: Set<string> } | null>(null);
  const query = text.trim();
  useEffect(() => {
    if (!query) return;
    let current = true;
    const timer = setTimeout(() => {
      void (async () => {
        const ids = await repo.searchChats(await getDb(), query);
        if (current) setFound({ text: query, ids });
      })().catch((e) => console.warn('[search]', e));
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, chats]);
  return query && found ? chats.filter((c) => found.ids.has(c.id)) : chats;
}

export default function ChatsScreen() {
  const onboarded = useLibrary((s) => s.onboarded);
  useResume();
  return onboarded ? <ChatList /> : <Redirect href="/welcome" />;
}

let started = false;

/** If the user turned it on: when the app opens, go on to the chat that was open last (PRD 35). "Back" leads to the list. */
function useResume() {
  useFocusEffect(
    useCallback(() => {
      const { resume, lastChatId } = useLibrary.getState();
      if (!started && resume && lastChatId) router.push({ pathname: '/chat/[id]', params: { id: lastChatId } });
      started = true;
    }, []),
  );
}

function ChatList() {
  const theme = useTheme();
  const chats = useLibrary((s) => s.chats);
  const models = useLibrary((s) => s.models);
  const defaultModelId = useLibrary((s) => s.defaultModelId);
  const setDefaultModel = useLibrary((s) => s.setDefaultModel);
  const generating = useEngine((s) => s.generating && !s.stopping);
  // The character last picked here, remembered across restarts.
  const partnerId = useLibrary((s) => s.lastPartnerId);
  const setPartnerId = useLibrary((s) => s.setLastPartner);
  const scenarioId = useLibrary((s) => s.scenarioId);
  const setScenario = useLibrary((s) => s.setScenario);
  const ownScenario = useLibrary((s) => !!characterOf(s.characters, partnerId, 'assistant')?.scenario);
  const characters = useLibrary((s) => s.characters);
  const [search, setSearch] = useState('');
  const modelName = (id: string | null) => models.find((m) => m.id === id)?.name ?? null;
  const { shown, tools } = useList(
    'chats',
    useFoundChats(search),
    (c) => ({ ...c, name: c.title, usedAt: c.updatedAt, character: characterOf(characters, c.partnerId, 'assistant')?.name }),
    undefined,
    chatFilters(chats, characters, modelName),
  );
  const [pinnedOpen, setPinnedOpen] = useState(true);
  const pinned = shown.filter((c) => c.pinned);
  // A search looks inside a closed section too.
  const showPinned = pinnedOpen || !!search.trim() || tools.filter !== null;
  const others = shown.filter((c) => !c.pinned);
  const selection = useSelection([...(showPinned ? pinned : []), ...others].map((c) => c.id));
  const [working, setWorking] = useState(false);

  const onDelete = () =>
    confirmDeleteMany(selection.ids.length, 'chat', 'chats', 'All their messages go.', async () => {
      selection.ids.forEach(useChat.getState().abort);
      await useLibrary.getState().deleteChats(selection.ids);
      selection.clear();
    });
  const onExport = () => {
    const picked = shown.filter((c) => selection.has(c.id));
    const save = (format: ChatFormat) => {
      setWorking(true);
      void exportChats(picked, format)
        .then((saved) => {
          if (!saved) return;
          selection.clear();
          Alert.alert(picked.length > 1 ? 'Chats exported' : 'Chat exported', picked.length > 1 ? 'They are in one ZIP file.' : undefined);
        })
        .catch(explain("Couldn't export them"))
        .finally(() => setWorking(false));
    };
    Alert.alert(
      `Export ${picked.length === 1 ? 'this chat' : `${picked.length} chats`}?`,
      `They are for reading: the app can't import them again. For that, make a backup in Settings. The ${picked.length === 1 ? 'file is' : 'files are'} not encrypted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'As text', onPress: () => save('text') },
        { text: 'As PDF', onPress: () => save('pdf') },
      ],
    );
  };

  const start = async (text: string) => {
    if (!defaultModelId) return;
    const chat = await repo.createChat(await getDb(), { modelId: defaultModelId, partnerId, scenarioId });
    await useLibrary.getState().refresh(); // so the chat page finds its partner at once
    await useChat.getState().open(chat.id);
    router.push({ pathname: '/chat/[id]', params: { id: chat.id } });
    void useChat.getState().send(text); // waits for the model to load if needed
  };

  const header = (
    <View>
      <View style={[styles.composer, { borderColor: theme.border }]}>
        <ChatBox
          onSend={(text) => void start(text).catch(explain("Couldn't start the chat"))}
          onStop={() => {}}
          generating={false}
          disabledReason={
            !defaultModelId
              ? 'Get a model in the Models tab to start chatting.'
              : generating
                ? 'The model is busy with another chat or app.'
                : null
          }
          placeholder="Start a new chat…"
          insetBottom={false}
          accessory={
            <View style={styles.pickers}>
              <CharacterPicker selectedId={partnerId} onSelect={setPartnerId} />
              <ModelPicker selectedId={defaultModelId} onSelect={setDefaultModel} />
              <TextPicker
                kind="scenarios"
                selectedId={scenarioId}
                onSelect={setScenario}
                noneLabel={ownScenario ? "Character's scene" : 'No scenario'}
              />
            </View>
          }
        />
      </View>
      {chats.length > 0 && (
        <>
          <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
            Or continue…
          </ThemedText>
          <View style={styles.search}>
            <ListTools {...tools} search={search} onSearch={setSearch} label="Search your chats" />
          </View>
          {shown.length === 0 && <NothingFound what="chat" />}
          {!search.trim() && !tools.filter && pinned.length === 0 && (
            <View style={styles.nothing}>
              <Hint text="Pin a chat from its ⋮ menu to keep it at the top." />
            </View>
          )}
          {pinned.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showPinned }}
              accessibilityLabel={`Pinned chats, ${pinned.length}`}
              onPress={() => setPinnedOpen((o) => !o)}
              style={styles.pinnedHeader}>
              <Ionicons name={showPinned ? 'chevron-down' : 'chevron-forward'} size={16} color={theme.textSecondary} />
              <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
                Pinned ({pinned.length})
              </ThemedText>
            </Pressable>
          )}
        </>
      )}
    </View>
  );

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      {selection.active ? (
        <SelectionBar selection={selection} onDelete={onDelete} onExport={onExport} working={working} insetTop />
      ) : (
        <ScreenHeader
          title="My Chats"
          right={<IconButton icon="settings-outline" label="Settings" size={24} onPress={() => router.push('/settings')} />}
        />
      )}
      <WithToTop bottom={BottomTabInset + Spacing.three}>
        {(list) => (
          <SectionList
            {...list}
            sections={[
              { key: 'pinned', data: showPinned ? pinned : [] },
              { key: 'others', data: others },
            ]}
            renderSectionHeader={({ section }) =>
              section.key === 'others' && pinned.length > 0 && section.data.length > 0 ? <View style={styles.gap} /> : null
            }
            stickySectionHeadersEnabled={false}
            keyExtractor={(c) => c.id}
            ListHeaderComponent={header}
            renderItem={({ item }) => <ChatTile chat={item} modelName={modelName(item.modelId)} selection={selection} />}
            contentContainerStyle={{ paddingBottom: BottomTabInset + Spacing.three }}
            keyboardShouldPersistTaps="handled"
          />
        )}
      </WithToTop>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  composer: { marginHorizontal: Spacing.three, borderWidth: 1, borderRadius: 28, overflow: 'hidden', paddingBottom: Spacing.two },
  section: { marginHorizontal: Spacing.three, marginTop: Spacing.four, marginBottom: Spacing.two },
  search: { marginHorizontal: Spacing.three, marginBottom: Spacing.two },
  pinnedHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 48, marginHorizontal: Spacing.three },
  gap: { height: Spacing.three },
  nothing: { marginHorizontal: Spacing.three, marginVertical: Spacing.two },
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
  tick: { marginRight: Spacing.two },
  pickers: { flexDirection: 'row', gap: 6, flexShrink: 1, flexWrap: 'wrap' },
  tileTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
});
