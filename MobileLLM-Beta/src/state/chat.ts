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
import { SUMMARISE_AT } from '@/chat/memory';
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
  /** The running generation is a summary, not a reply. */
  summarising: boolean;
  /** How full the chat memory is (1 = full), or null while the chat's model isn't loaded. */
  memory: number | null;
  /** The chat has grown enough to offer a summary, and the user hasn't just said no. */
  offerSummary: boolean;
  /** Good news to show for a moment. */
  notice: string | null;
  /** An action failed before generation started. */
  error: string | null;
  /** The turn the next message replies to. */
  replyTo: string | null;
  /** A turn to scroll to and point out. A new object each time, so the same one can be asked for twice. */
  focus: { turnId: string } | null;
  /** The turns picked to be deleted; null while not picking. */
  selected: string[] | null;
  /** The character or persona whose picture floats over the chat. */
  pictureOf: string | null;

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
  /** Reply to the user's last message, when it has none. */
  answer: () => Promise<void>;
  regenerate: (turnId: string) => Promise<void>;
  continueReply: (turnId: string) => Promise<void>;
  retry: (turnId: string) => Promise<void>;
  /** Delete one version of a message. */
  discard: (messageId: string) => Promise<void>;
  edit: (messageId: string, content: string) => Promise<void>;
  pin: (messageId: string, pinned: boolean) => Promise<void>;
  /** Fold the older messages into the chat's summary (PRD 67, 68). */
  summarise: () => Promise<void>;
  /** "Not now": ask again after ten more turns. */
  declineSummary: () => void;
  notify: (notice: string | null) => void;
  setReplyTo: (turnId: string | null) => void;
  jumpTo: (turnId: string | null) => void;
  /** Pick or unpick a turn. The first one starts the picking; null ends it. */
  select: (turnId: string | null) => void;
  selectAll: () => void;
  deleteSelected: () => Promise<void>;
  showPicture: (characterId: string | null) => void;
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
  summarising: boolean;
  abort: AbortController;
  streaming: { messageId: string; text: string } | null;
  forgotten: number;
}

const ASK_AGAIN_AFTER_TURNS = 10;
const IDLE = { busy: false, streaming: null, summarising: false } as const;
const NOTHING_OPEN = { ...IDLE, chat: null, turns: [], forgotten: 0, memory: null, offerSummary: false, notice: null, error: null, replyTo: null, focus: null, selected: null, pictureOf: null };

export const useChat = create<ChatState>((set, get) => {
  const runs = new Map<string, Run>();
  /** The latest open(); an older one that finishes late must not replace it. */
  let opening = 0;

  /** By chat: no summary offer before it has this many turns. */
  const askAgainAt = new Map<string, number>();

  const isOpen = (chatId: string) => get().chat?.id === chatId;

  /** Work out how full the open chat's memory is. Only possible once its model is loaded. */
  async function measure(chatId: string) {
    const { chat, turns } = get();
    const { loadedModelId, contextTokens } = engine.getState();
    if (chat?.id !== chatId) return;
    if (!contextTokens || loadedModelId !== chat.modelId) return set({ memory: null, offerSummary: false });
    const memory = await gen.memoryUse(await getDb(), chat, turns, contextTokens);
    if (!isOpen(chatId)) return;
    const worthIt = memory >= SUMMARISE_AT && gen.turnsToSummarise(chat, turns).length > 0;
    // After clearing or summarising, the last reply's "no longer sees" is out of date.
    if (memory < SUMMARISE_AT) set({ forgotten: 0 });
    set({ memory, offerSummary: worthIt && turns.length >= (askAgainAt.get(chatId) ?? 0) });
  }

  /** Load the chat's model in the background, so the first reply is quick. */
  async function prepareModel(chat: Chat) {
    const model = chat.modelId ? await repo.getModel(await getDb(), chat.modelId) : null;
    if (!model) return;
    await engine.ensureLoaded(model).then(
      () => measure(chat.id),
      () => {}, // a failure shows via useEngine().loadError
    );
  }

  async function reload(chatId: string) {
    const db = await getDb();
    const [chat, turns] = await Promise.all([repo.getChat(db, chatId), repo.loadTurns(db, chatId)]);
    if (!isOpen(chatId)) return;
    const exists = (id: string | null) => turns.some((t) => t.id === id);
    const { replyTo, selected } = get();
    set({ chat, turns, replyTo: exists(replyTo) ? replyTo : null, selected: selected?.filter(exists) ?? null });
    if (!runs.has(chatId)) await measure(chatId);
  }

  /** Run one generate() wrapper for the open chat. */
  async function run(action: (deps: gen.GenerateDeps, chat: Chat, turns: Turn[]) => Promise<void>, summarising = false) {
    const { chat, turns } = get();
    if (!chat || runs.has(chat.id)) return;
    const status = engine.getState();
    if (status.generating && !status.stopping) {
      set({ error: 'The model is still busy with another chat or app. Wait for it to finish, or stop it.' });
      return;
    }
    const chatId = chat.id;
    const current: Run = { summarising, abort: new AbortController(), streaming: null, forgotten: 0 };
    runs.set(chatId, current);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      if (runs.get(chatId) === current && isOpen(chatId)) set({ streaming: current.streaming });
    };

    set({ busy: true, summarising, error: null, notice: null, offerSummary: false, selected: null });
    const releaseScreen = keepScreenOn('generate');
    const releaseApp = keepRunning(summarising ? 'Summarising the chat' : 'Writing a reply');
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
      if (isOpen(chatId)) set(IDLE);
      await measure(chatId).catch((e) => console.warn('[chat] measuring failed', e));
      void useLibrary.getState().refresh();
    }
    // "Automatically": right after a reply, while the user reads it.
    const wanted = useLibrary.getState().summaries === 'auto' && isOpen(chatId) && get().offerSummary;
    if (wanted && !summarising && !current.abort.signal.aborted && !get().error) await summarise();
  }

  const summarise = () =>
    run(async (deps, chat, turns) => {
      try {
        if (!(await gen.summarise(deps, chat, turns))) return;
      } catch (e) {
        askAgainAt.set(chat.id, turns.length + ASK_AGAIN_AFTER_TURNS); // don't fail again after every reply
        throw e;
      }
      if (isOpen(chat.id)) set({ notice: 'Summary updated. I’ll remember what matters 🙂', forgotten: 0 });
    }, true);

  /** Change something in the open chat, then show it. Not while a reply is being written. */
  async function change(action: (db: Awaited<ReturnType<typeof getDb>>) => Promise<void>) {
    const chat = get().chat;
    if (!chat || runs.has(chat.id)) return;
    await action(await getDb());
    await reload(chat.id);
    void useLibrary.getState().refresh();
  }

  return {
    ...NOTHING_OPEN,

    open: async (chatId) => {
      if (isOpen(chatId)) return reload(chatId);
      const mine = ++opening;
      set(NOTHING_OPEN);
      const db = await getDb();
      const [chat, turns] = await Promise.all([repo.getChat(db, chatId), repo.loadTurns(db, chatId)]);
      if (mine !== opening) return;
      if (!chat) {
        set({ error: 'This chat no longer exists.' });
        return;
      }
      // Its reply may still be being written, from before the user left.
      const current = runs.get(chatId);
      set({
        chat,
        turns,
        busy: !!current,
        summarising: current?.summarising ?? false,
        streaming: current?.streaming ?? null,
        forgotten: current?.forgotten ?? 0,
      });
      // A reply can finish between reading the turns and here.
      if (!current && turns.some((t) => t.messages.some((m) => m.status === 'generating'))) await reload(chatId);
      void prepareModel(chat);
    },

    close: () => {
      opening++;
      set(NOTHING_OPEN);
    },

    reload: async () => {
      const chat = get().chat;
      if (chat) await reload(chat.id);
    },

    leave: async (chatId) => {
      if (runs.has(chatId) || !isOpen(chatId)) return;
      const db = await getDb();
      // A greeting alone doesn't count, and a name means it was used before.
      const chat = await repo.getChat(db, chatId);
      if (!chat || chat.title !== repo.NEW_CHAT_TITLE) return;
      if ((await repo.loadTurns(db, chatId)).some((t) => t.role === 'user')) return;
      await repo.deleteChat(db, chatId);
      if (isOpen(chatId)) set(NOTHING_OPEN);
      await useLibrary.getState().refresh();
    },

    send: (text) => {
      const { replyTo } = get();
      return run((deps, chat, turns) => {
        if (isOpen(chat.id)) set({ replyTo: null });
        return gen.respond(deps, chat, turns, text, replyTo);
      });
    },
    answer: () => run((deps, chat, turns) => gen.answer(deps, chat, turns)),
    regenerate: (turnId) => run((deps, chat, turns) => gen.regenerate(deps, chat, turns, turnId)),
    continueReply: (turnId) => run((deps, chat, turns) => gen.continueReply(deps, chat, turns, turnId)),
    retry: (turnId) => run((deps, chat, turns) => gen.retry(deps, chat, turns, turnId)),

    discard: (messageId) => change((db) => repo.deleteMessage(db, messageId)),
    edit: (messageId, content) => change((db) => repo.editMessage(db, messageId, content)),
    pin: (messageId, pinned) => change((db) => repo.setMessagePinned(db, messageId, pinned)),

    summarise,
    declineSummary: () => {
      const { chat, turns } = get();
      if (chat) askAgainAt.set(chat.id, turns.length + ASK_AGAIN_AFTER_TURNS);
      set({ offerSummary: false });
    },
    notify: (notice) => set({ notice }),
    setReplyTo: (replyTo) => set({ replyTo }),
    jumpTo: (turnId) => set({ focus: turnId ? { turnId } : null }),
    select: (turnId) => {
      const selected = get().selected ?? [];
      if (!turnId) set({ selected: null });
      else if (!get().busy) set({ selected: selected.includes(turnId) ? selected.filter((id) => id !== turnId) : [...selected, turnId] });
    },
    selectAll: () => set({ selected: get().turns.map((t) => t.id) }),
    deleteSelected: async () => {
      const ids = get().selected ?? [];
      await change((db) => repo.deleteTurns(db, ids));
      set({ selected: null });
    },
    showPicture: (pictureOf) => set({ pictureOf }),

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
      const changed = get().chat;
      if (changed) void prepareModel(changed);
    },

    stop: () => {
      const chat = get().chat;
      if (chat) get().abort(chat.id);
    },

    abort: (chatId) => runs.get(chatId)?.abort.abort(),
  };
});
