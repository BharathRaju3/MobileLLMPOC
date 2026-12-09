/**
 * The open chat's state.
 *
 * Answers the question in Project_Docs/Truns Updates.jpg ("the state should be
 * in a common parent ... but that component should not be chatpage"): the
 * state lives in this store, outside every component. ChatArea subscribes to
 * `turns`, ChatBox to `busy`, and only the streaming bubble subscribes to
 * `streaming`, so a new token re-renders one bubble, not the page.
 */
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { create } from 'zustand';

import * as gen from '@/chat/generate';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { engine } from '@/state/engine';
import { useLibrary } from '@/state/library';
import type { Chat, Turn } from '@/types/ChatTypes';

interface ChatState {
  chat: Chat | null;
  turns: Turn[];
  /** A generation for this chat is running. */
  busy: boolean;
  /** The reply being streamed. */
  streaming: { messageId: string; text: string } | null;
  /** An action failed before generation started. */
  error: string | null;

  open: (chatId: string) => Promise<void>;
  close: () => void;
  /** Re-read the open chat (after its settings or members change). */
  reload: () => Promise<void>;
  /**
   * The chat screen was left. A chat nobody wrote in is deleted (opened from
   * a character and abandoned); everything else stays as is, so a reply
   * still being written carries on.
   */
  leave: (chatId: string) => Promise<void>;
  send: (text: string) => Promise<void>;
  regenerate: (turnId: string) => Promise<void>;
  continueReply: (turnId: string) => Promise<void>;
  retry: (turnId: string) => Promise<void>;
  discard: (messageId: string) => Promise<void>;
  showVariant: (turnId: string, step: -1 | 1) => Promise<void>;
  setModel: (modelId: string) => Promise<void>;
  stop: () => void;
}

/** UI updates while streaming are batched to one per frame-ish (NFR #7: <100 ms). */
const STREAM_FLUSH_MS = 50;

export const useChat = create<ChatState>((set, get) => {
  async function reload(chatId: string) {
    const db = await getDb();
    const [chat, turns] = await Promise.all([repo.getChat(db, chatId), repo.loadTurns(db, chatId)]);
    if (get().chat?.id === chatId) set({ chat, turns });
  }

  /** Run one generate() wrapper for the open chat. */
  async function run(action: (deps: gen.GenerateDeps, chat: Chat, turns: Turn[]) => Promise<void>) {
    const { chat, turns, busy } = get();
    if (!chat || busy) return;
    if (engine.getState().generating) {
      set({ error: 'Another chat is still generating. Wait for it to finish or stop it.' });
      return;
    }
    const chatId = chat.id;
    let pending: { messageId: string; text: string } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      if (pending && get().chat?.id === chatId) set({ streaming: pending });
    };

    set({ busy: true, error: null });
    await activateKeepAwakeAsync('generate');
    let shownNewTurns = false;
    try {
      const deps: gen.GenerateDeps = {
        db: await getDb(),
        engine,
        onStream: (messageId, text) => {
          // generate() streams first right after the new turns are written:
          // show them (user message, empty reply) before the first token.
          if (!shownNewTurns) {
            shownNewTurns = true;
            pending = { messageId, text };
            void reload(chatId).then(flush);
            return;
          }
          pending = { messageId, text };
          if (!timer) timer = setTimeout(flush, STREAM_FLUSH_MS);
        },
      };
      await action(deps, chat, turns);
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      if (timer) clearTimeout(timer);
      deactivateKeepAwake('generate');
      await reload(chatId);
      if (get().chat?.id === chatId) set({ busy: false, streaming: null });
      void useLibrary.getState().refresh();
    }
  }

  return {
    chat: null,
    turns: [],
    busy: false,
    streaming: null,
    error: null,

    open: async (chatId) => {
      if (get().chat?.id === chatId) return reload(chatId);
      set({ chat: null, turns: [], busy: false, streaming: null, error: null });
      const db = await getDb();
      const chat = await repo.getChat(db, chatId);
      if (!chat) {
        set({ error: 'This chat no longer exists.' });
        return;
      }
      set({ chat, turns: await repo.loadTurns(db, chatId) });
      // Get the chat's model ready in the background so the first reply is quick.
      const model = chat.modelId ? await repo.getModel(db, chat.modelId) : null;
      if (model) engine.ensureLoaded(model).catch(() => {}); // failure shows via useEngine().loadError
    },

    close: () => set({ chat: null, turns: [], streaming: null, error: null, busy: false }),

    reload: async () => {
      const chat = get().chat;
      if (chat) await reload(chat.id);
    },

    leave: async (chatId) => {
      const { chat, turns, busy } = get();
      if (busy || chat?.id !== chatId || turns.length > 0) return;
      const db = await getDb();
      if ((await repo.loadTurns(db, chatId)).length > 0) return;
      await repo.deleteChat(db, chatId);
      set({ chat: null, turns: [] });
      await useLibrary.getState().refresh();
    },

    send: (text) => run((deps, chat, turns) => gen.respond(deps, chat, turns, text)),
    regenerate: (turnId) => run((deps, chat, turns) => gen.regenerate(deps, chat, turns, turnId)),
    continueReply: (turnId) => run((deps, chat, turns) => gen.continueReply(deps, chat, turns, turnId)),
    retry: (turnId) => run((deps, chat, turns) => gen.retry(deps, chat, turns, turnId)),

    discard: async (messageId) => {
      const chat = get().chat;
      if (!chat || get().busy) return;
      await repo.deleteMessage(await getDb(), messageId);
      await reload(chat.id);
    },

    showVariant: async (turnId, step) => {
      const { chat, turns, busy } = get();
      const turn = turns.find((t) => t.id === turnId);
      if (!chat || !turn || busy) return;
      const i = turn.messages.findIndex((m) => m.id === turn.activeMessageId);
      const next = turn.messages[i + step];
      if (!next) return;
      // Optimistic: flip it now, persist after.
      set({ turns: turns.map((t) => (t.id === turnId ? { ...t, activeMessageId: next.id } : t)) });
      await repo.setActiveMessage(await getDb(), turnId, next.id);
    },

    setModel: async (modelId) => {
      const chat = get().chat;
      if (!chat) return;
      const db = await getDb();
      await repo.setChatModel(db, chat.id, modelId);
      await reload(chat.id);
      const model = await repo.getModel(db, modelId);
      if (model) engine.ensureLoaded(model).catch(() => {});
    },

    stop: () => engine.stop(),
  };
});
