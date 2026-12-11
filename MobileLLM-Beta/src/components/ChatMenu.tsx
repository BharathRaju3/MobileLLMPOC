/** What can be done with a whole chat, from the chat list and from its settings. */
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { exportChat } from '@/characters/transfer';
import { MenuSheet, TextSheet } from '@/components/Sheets';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { useChat } from '@/state/chat';
import { useLibrary } from '@/state/library';
import type { Chat } from '@/types/ChatTypes';

export const explain = (what: string) => (e: unknown) => Alert.alert(what, e instanceof Error ? e.message : String(e));

export const MAX_TITLE = 80;

/** Show a change to a chat everywhere it is on screen. */
export async function chatChanged(): Promise<void> {
  await useLibrary.getState().refresh();
  await useChat.getState().reload();
}

export async function renameChat(chat: Chat, title: string): Promise<void> {
  await repo.renameChat(await getDb(), chat.id, title);
  await chatChanged();
}

export function duplicateChat(chat: Chat): void {
  const copy = async () => {
    const id = await repo.copyChat(await getDb(), chat.id);
    await useLibrary.getState().refresh();
    Alert.alert('Chat duplicated', 'The copy is in your chat list. What you change in one does not affect the other.', [
      { text: 'OK', style: 'cancel' },
      {
        text: 'Open it',
        onPress: () => {
          if (router.canDismiss()) router.dismissAll();
          router.push({ pathname: '/chat/[id]', params: { id } });
        },
      },
    ]);
  };
  void copy().catch(explain("Couldn't copy the chat"));
}

export function saveChatAsText(chat: Chat): void {
  Alert.alert('Export this chat?', 'It is saved as a plain text file in a folder you choose. The file is not encrypted.', [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Choose a folder',
      onPress: () =>
        void exportChat(chat.id)
          .then((saved) => saved && Alert.alert('Chat exported'))
          .catch(explain("Couldn't export the chat")),
    },
  ]);
}

export function confirmDeleteChat(chat: Chat, onDeleted?: () => void): void {
  Alert.alert('Delete this chat?', `"${chat.title}" will be deleted. This can't be undone.`, [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Delete',
      style: 'destructive',
      onPress: () => {
        useChat.getState().abort(chat.id);
        void useLibrary
          .getState()
          .deleteChat(chat.id)
          .then(onDeleted)
          .catch(explain("Couldn't delete the chat"));
      },
    },
  ]);
}

export default function ChatMenu({ chat, onClose }: { chat: Chat; onClose: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const pin = async () => {
    await repo.setChatPinned(await getDb(), chat.id, !chat.pinned);
    await chatChanged();
  };
  if (renaming) {
    return (
      <TextSheet
        title="Rename chat"
        initial={chat.title}
        maxLength={MAX_TITLE}
        onSave={(title) => void renameChat(chat, title).catch(explain("Couldn't rename the chat"))}
        onClose={onClose}
      />
    );
  }
  return (
    <MenuSheet
      title={chat.title}
      onClose={onClose}
      items={[
        {
          icon: chat.pinned ? 'pin' : 'pin-outline',
          title: chat.pinned ? 'Unpin' : 'Pin to the top',
          onPress: () => void pin().catch(explain("Couldn't pin the chat")),
        },
        { icon: 'create-outline', title: 'Rename', keepOpen: true, onPress: () => setRenaming(true) },
        { icon: 'copy-outline', title: 'Duplicate', onPress: () => duplicateChat(chat) },
        { icon: 'share-outline', title: 'Export as text', onPress: () => saveChatAsText(chat) },
        { icon: 'trash-outline', title: 'Delete', danger: true, onPress: () => confirmDeleteChat(chat) },
      ]}
    />
  );
}
