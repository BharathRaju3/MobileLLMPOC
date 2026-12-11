/**
 * The open chat's state.
 *
 * Answers the question in Project_Docs/Beta/Truns Updates.jpg ("the state should be
 * in a common parent ... but that component should not be chatpage"): the
 * state lives in this store, outside every component. ChatArea subscribes to
 * `turns`, ChatBox to `busy`, and only the streaming bubble subscribes to
 * `streaming`, so a new token re-renders one bubble, not the page.
 */
import { create } from 'zustand';

import * as gen from '@/chat/generate';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { keepRunning, keepScreenOn } from '@/state/awake';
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
  /** Oldest messages the model no longer sees, as of the last reply; they don't fit its memory. */
  forgotten: number;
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
  /** Stop the open chat's reply, whatever stage it is at. */
  stop: () => void;
  /** Stop any chat's reply (before deleting it). */
  abort: (chatId: string) => void;
}

/** UI updates while streaming are batched to one per frame-ish (NFR #7: <100 ms). */
const STREAM_FLUSH_MS = 50;

/** A reply being produced, for any chat: it goes on when the user opens another one. */
interface Run {
  abort: AbortController;
  streaming: { messageId: string; text: string } | null;
  forgotten: number;
}

export const useChat = create<ChatState>((set, get) => {
  const runs = new Map<string, Run>();
  /** The latest open(); an older one that finishes late must not replace it. */
  let opening = 0;

  const isOpen = (chatId: string) => get().chat?.id === chatId;

  async function reload(chatId: string) {
    const db = await getDb();
    const [chat, turns] = await Promise.all([repo.getChat(db, chatId), repo.loadTurns(db, chatId)]);
    if (isOpen(chatId)) set({ chat, turns });
  }

  /** Run one generate() wrapper for the open chat. */
  async function run(action: (deps: gen.GenerateDeps, chat: Chat, turns: Turn[]) => Promise<void>) {
    const { chat, turns } = get();
    if (!chat || runs.has(chat.id)) return;
    const status = engine.getState();
    if (status.generating && !status.stopping) {
      set({ error: 'Another chat is still generating. Wait for it to finish or stop it.' });
      return;
    }
    const chatId = chat.id;
    const current: Run = { abort: new AbortController(), streaming: null, forgotten: 0 };
    runs.set(chatId, current);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      if (runs.get(chatId) === current && isOpen(chatId)) set({ streaming: current.streaming });
    };

    set({ busy: true, error: null });
    const releaseScreen = keepScreenOn('generate');
    const releaseApp = keepRunning('Writing a reply');
    let shownNewTurns = false;
    try {
      const deps: gen.GenerateDeps = {
        db: await getDb(),
        engine,
        signal: current.abort.signal,
        onTrim: (forgotten) => {
          current.forgotten = forgotten;
          if (isOpen(chatId)) set({ forgotten });
        },
        onStream: (messageId, text) => {
          current.streaming = { messageId, text };
          // generate() streams first right after the new turns are written:
          // show them (user message, empty reply) before the first token.
          if (!shownNewTurns) {
            shownNewTurns = true;
            void reload(chatId).then(flush);
            return;
          }
          if (!timer) timer = setTimeout(flush, STREAM_FLUSH_MS);
        },
      };
      await action(deps, chat, turns);
    } catch (e) {
      if (isOpen(chatId)) set({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      if (timer) clearTimeout(timer);
      releaseScreen();
      releaseApp();
      await reload(chatId).catch((e) => console.warn('[chat] reload failed', e));
      runs.delete(chatId);
      if (isOpen(chatId)) set({ busy: false, streaming: null });
      void useLibrary.getState().refresh();
    }
  }

  return {
    chat: null,
    turns: [],
    busy: false,
    streaming: null,
    forgotten: 0,
    error: null,

    open: async (chatId) => {
      if (isOpen(chatId)) return reload(chatId);
      const mine = ++opening;
      set({ chat: null, turns: [], busy: false, streaming: null, forgotten: 0, error: null });
      const db = await getDb();
      const [chat, turns] = await Promise.all([repo.getChat(db, chatId), repo.loadTurns(db, chatId)]);
      if (mine !== opening) return;
      if (!chat) {
        set({ error: 'This chat no longer exists.' });
        return;
      }
      // Its reply may still be being written, from before the user left.
      const current = runs.get(chatId);
      set({ chat, turns, busy: !!current, streaming: current?.streaming ?? null, forgotten: current?.forgotten ?? 0 });
      // A reply can finish between reading the turns and here.
      if (!current && turns.some((t) => t.messages.some((m) => m.status === 'generating'))) await reload(chatId);
      // Get the chat's model ready in the background so the first reply is quick.
      const model = chat.modelId ? await repo.getModel(db, chat.modelId) : null;
      if (model) engine.ensureLoaded(model).catch(() => {}); // failure shows via useEngine().loadError
    },

    close: () => {
      opening++;
      set({ chat: null, turns: [], streaming: null, forgotten: 0, error: null, busy: false });
    },

    reload: async () => {
      const chat = get().chat;
      if (chat) await reload(chat.id);
    },

    leave: async (chatId) => {
      if (runs.has(chatId) || !isOpen(chatId) || get().turns.length > 0) return;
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

    stop: () => {
      const chat = get().chat;
      if (chat) get().abort(chat.id);
    },

    abort: (chatId) => runs.get(chatId)?.abort.abort(),
  };
});
