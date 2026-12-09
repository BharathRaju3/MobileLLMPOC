/**
 * Chats list, installed models and the preferred model, shared by all screens.
 */
import { create } from 'zustand';

import { getDb } from '@/db';
import * as repo from '@/db/repo';
import type { ChatListItem, InstalledModel } from '@/types/ChatTypes';

interface LibraryState {
  ready: boolean;
  chats: ChatListItem[];
  models: InstalledModel[];
  defaultModelId: string | null;
  refresh: () => Promise<void>;
  setDefaultModel: (id: string | null) => Promise<void>;
  deleteChat: (id: string) => Promise<void>;
}

export const useLibrary = create<LibraryState>((set, get) => ({
  ready: false,
  chats: [],
  models: [],
  defaultModelId: null,

  refresh: async () => {
    const db = await getDb();
    const [chats, models, preferred] = await Promise.all([
      repo.listChats(db),
      repo.listModels(db),
      repo.getPref(db, repo.PREF_DEFAULT_MODEL),
    ]);
    // Preferred model: the saved one if still installed, else the first installed.
    const defaultModelId = models.some((m) => m.id === preferred) ? preferred : (models[0]?.id ?? null);
    set({ ready: true, chats, models, defaultModelId });
  },

  setDefaultModel: async (id) => {
    await repo.setPref(await getDb(), repo.PREF_DEFAULT_MODEL, id);
    set({ defaultModelId: id });
  },

  deleteChat: async (id) => {
    await repo.deleteChat(await getDb(), id);
    await get().refresh();
  },
}));
