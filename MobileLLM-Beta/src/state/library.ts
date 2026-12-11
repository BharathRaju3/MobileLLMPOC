/**
 * Chats list, installed models, characters and personas, and the user's
 * defaults, shared by all screens.
 */
import * as Device from 'expo-device';
import { create } from 'zustand';

import { deleteAvatar } from '@/characters/avatar';
import { contextTokensFor, parseContextChoice, type ContextChoice } from '@/chat/memory';
import { DEFAULT_SETTINGS, type ChatSettings, type Preset } from '@/chat/settings';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import * as rp from '@/db/roleplay';
import type { ApiConfig } from '@/engine/types';
import type { LorebookDraft } from '@/formats/cards';
import { engine } from '@/state/engine';
import { parseSorts, type ListName, type Sort, type Sorts } from '@/state/lists';
import type {
  Character,
  CharacterKind,
  ChatListItem,
  InstalledModel,
  Lorebook,
  TextItem,
  TextKind,
} from '@/types/ChatTypes';

export type CharacterDraft = Partial<repo.CharacterFields> & { name: string };

/** What to do when a chat grows: offer a summary, write one unasked, or neither. */
export type SummaryMode = 'ask' | 'auto' | 'off';

interface LibraryState {
  ready: boolean;
  chats: ChatListItem[];
  models: InstalledModel[];
  defaultModelId: string | null;
  /** Assistant characters and user personas, built-ins first. */
  characters: Character[];
  defaultPersonaId: string;
  /** The character last picked on the home screen. */
  lastPartnerId: string;
  presets: Preset[];
  /** Settings for chats without their own. */
  defaultSettings: ChatSettings;
  /** How much of a chat the model can see. */
  contextChoice: ContextChoice;
  /** Scenarios, system prompts and saved prompts. */
  texts: Record<TextKind, TextItem[]>;
  lorebooks: Lorebook[];
  /** The scenario for new chats; null uses the character's own. */
  scenarioId: string | null;
  /** The system prompt for characters without their own. */
  systemPromptId: string;
  summaries: SummaryMode;
  /** The chat last opened, if it still exists. */
  lastChatId: string | null;
  /** Open the app on that chat. Off until asked for: someone else may be looking. */
  resume: boolean;
  /** The first-run guide was finished or skipped. */
  onboarded: boolean;
  /** How each list is sorted, where that isn't its default. */
  sorts: Sorts;
  refresh: () => Promise<void>;
  setDefaultModel: (id: string | null) => Promise<void>;
  deleteChats: (ids: string[]) => Promise<void>;
  /** Create (id null) or update a character; resolves to its id. */
  saveCharacter: (id: string | null, kind: CharacterKind, draft: CharacterDraft) => Promise<string>;
  /** Built-in ones stay. */
  deleteCharacters: (ids: string[]) => Promise<void>;
  setDefaultPersona: (id: string) => Promise<void>;
  setLastPartner: (id: string) => Promise<void>;
  setDefaultSettings: (settings: ChatSettings) => Promise<void>;
  setContextChoice: (choice: ContextChoice) => Promise<void>;
  setScenario: (id: string | null) => Promise<void>;
  setSystemPrompt: (id: string) => Promise<void>;
  setSummaries: (mode: SummaryMode) => Promise<void>;
  setLastChat: (id: string) => Promise<void>;
  setResume: (resume: boolean) => Promise<void>;
  finishOnboarding: () => Promise<void>;
  setSort: (list: ListName, sort: Sort) => Promise<void>;
  saveText: (kind: TextKind, id: string | null, name: string, content: string) => Promise<string>;
  deleteTexts: (kind: TextKind, ids: string[]) => Promise<void>;
  saveLorebook: (id: string | null, book: LorebookDraft) => Promise<string>;
  deleteLorebooks: (ids: string[]) => Promise<void>;
  /** Add (id null) or change a model behind an API. */
  saveApiModel: (id: string | null, name: string, api: ApiConfig) => Promise<string>;
  savePreset: (name: string, settings: ChatSettings) => Promise<void>;
  deletePreset: (id: string) => Promise<void>;
}

/** Look up a character by id, falling back to the built-in for `kind`. */
export function characterOf(characters: Character[], id: string | null, kind: CharacterKind): Character | undefined {
  const builtin = kind === 'user' ? repo.BUILTIN_USER_ID : repo.BUILTIN_ASSISTANT_ID;
  return characters.find((c) => c.id === id) ?? characters.find((c) => c.id === builtin);
}

/** The context window in tokens that `choice` means on this phone. */
export const contextSize = (choice: ContextChoice) => contextTokensFor(choice, Device.totalMemory ?? 0);

/** The built-in system prompt, from migration 5. */
export const BUILTIN_SYSTEM_PROMPT_ID = 'default';

export const useLibrary = create<LibraryState>((set, get) => ({
  ready: false,
  chats: [],
  models: [],
  defaultModelId: null,
  characters: [],
  defaultPersonaId: repo.BUILTIN_USER_ID,
  lastPartnerId: repo.BUILTIN_ASSISTANT_ID,
  presets: [],
  defaultSettings: DEFAULT_SETTINGS,
  contextChoice: 'auto',
  texts: { scenarios: [], system_prompts: [], prompts: [] },
  lorebooks: [],
  scenarioId: null,
  systemPromptId: BUILTIN_SYSTEM_PROMPT_ID,
  summaries: 'ask',
  lastChatId: null,
  resume: false,
  onboarded: true,
  sorts: {},

  refresh: async () => {
    const db = await getDb();
    const [chats, models, preferred, characters, persona, lastPartner, presets, defaultSettings, context] = await Promise.all([
      repo.listChats(db),
      repo.listModels(db),
      repo.getPref(db, repo.PREF_DEFAULT_MODEL),
      repo.listCharacters(db),
      repo.getPref(db, repo.PREF_DEFAULT_PERSONA),
      repo.getPref(db, repo.PREF_LAST_PARTNER),
      repo.listPresets(db),
      repo.getDefaultSettings(db),
      repo.getPref(db, repo.PREF_CONTEXT),
    ]);
    const [scenarios, systemPrompts, prompts, lorebooks, scenario, systemPrompt, summaries, onboarded, lastChat, resume, sorts] = await Promise.all([
      rp.listTexts(db, 'scenarios'),
      rp.listTexts(db, 'system_prompts'),
      rp.listTexts(db, 'prompts'),
      rp.listLorebooks(db),
      repo.getPref(db, repo.PREF_LAST_SCENARIO),
      repo.getPref(db, repo.PREF_SYSTEM_PROMPT),
      repo.getPref(db, repo.PREF_SUMMARIES),
      repo.getPref(db, repo.PREF_ONBOARDED),
      repo.getPref(db, repo.PREF_LAST_CHAT),
      repo.getPref(db, repo.PREF_RESUME),
      repo.getPref(db, repo.PREF_SORTS),
    ]);
    const contextChoice = parseContextChoice(context);
    engine.setContextTokens(contextSize(contextChoice));
    // Preferred model: the saved one if still installed, else the first installed.
    const defaultModelId = models.some((m) => m.id === preferred) ? preferred : (models[0]?.id ?? null);
    const defaultPersonaId = characters.some((c) => c.id === persona && c.kind === 'user') ? persona! : repo.BUILTIN_USER_ID;
    const lastPartnerId = characters.some((c) => c.id === lastPartner && c.kind === 'assistant')
      ? lastPartner!
      : repo.BUILTIN_ASSISTANT_ID;
    set({
      ready: true,
      chats,
      models,
      defaultModelId,
      characters,
      defaultPersonaId,
      lastPartnerId,
      presets,
      defaultSettings,
      contextChoice,
      texts: { scenarios, system_prompts: systemPrompts, prompts },
      lorebooks,
      scenarioId: scenarios.some((s) => s.id === scenario) ? scenario : null,
      systemPromptId: systemPrompts.some((s) => s.id === systemPrompt) ? systemPrompt! : BUILTIN_SYSTEM_PROMPT_ID,
      summaries: summaries === 'auto' || summaries === 'off' ? summaries : 'ask',
      lastChatId: chats.some((c) => c.id === lastChat) ? lastChat : null,
      resume: resume === '1',
      // Someone who already has chats or models doesn't need the guide.
      onboarded: onboarded !== null || chats.length > 0 || models.length > 0,
      sorts: parseSorts(sorts),
    });
  },

  setDefaultModel: async (id) => {
    await repo.setPref(await getDb(), repo.PREF_DEFAULT_MODEL, id);
    set({ defaultModelId: id });
  },

  deleteChats: async (ids) => {
    await repo.deleteChats(await getDb(), ids);
    await get().refresh();
  },

  saveCharacter: async (id, kind, draft) => {
    const db = await getDb();
    let savedId = id;
    if (id) {
      const before = await repo.getCharacter(db, id);
      await repo.updateCharacter(db, id, draft);
      if (before && draft.avatarUri !== undefined && before.avatarUri !== draft.avatarUri) await deleteAvatar(before.avatarUri);
    } else {
      savedId = (await repo.createCharacter(db, { kind, ...draft })).id;
    }
    await get().refresh();
    return savedId!;
  },

  deleteCharacters: async (ids) => {
    const db = await getDb();
    try {
      for (const id of ids) {
        const c = await repo.getCharacter(db, id);
        if (!c || c.builtin) continue;
        await repo.deleteCharacter(db, id);
        await deleteAvatar(c.avatarUri);
      }
    } finally {
      await get().refresh(); // also shows how far it got
    }
  },

  setDefaultPersona: async (id) => {
    await repo.setPref(await getDb(), repo.PREF_DEFAULT_PERSONA, id === repo.BUILTIN_USER_ID ? null : id);
    set({ defaultPersonaId: id });
  },

  setLastPartner: async (id) => {
    set({ lastPartnerId: id });
    await repo.setPref(await getDb(), repo.PREF_LAST_PARTNER, id === repo.BUILTIN_ASSISTANT_ID ? null : id);
  },

  setDefaultSettings: async (settings) => {
    set({ defaultSettings: settings });
    await repo.setDefaultSettings(await getDb(), settings);
  },

  setContextChoice: async (choice) => {
    set({ contextChoice: choice });
    await repo.setPref(await getDb(), repo.PREF_CONTEXT, choice === 'auto' ? null : String(choice));
    engine.setContextTokens(contextSize(choice));
    // The window is fixed when a model loads, so load it again (after any reply in progress).
    const loaded = get().models.find((m) => m.id === engine.getState().loadedModelId);
    if (loaded) await engine.ensureLoaded(loaded).catch(() => {}); // failure shows via useEngine().loadError
  },

  setScenario: async (id) => {
    set({ scenarioId: id });
    await repo.setPref(await getDb(), repo.PREF_LAST_SCENARIO, id);
  },

  setSystemPrompt: async (id) => {
    set({ systemPromptId: id });
    await repo.setPref(await getDb(), repo.PREF_SYSTEM_PROMPT, id === BUILTIN_SYSTEM_PROMPT_ID ? null : id);
  },

  setSummaries: async (mode) => {
    set({ summaries: mode });
    await repo.setPref(await getDb(), repo.PREF_SUMMARIES, mode === 'ask' ? null : mode);
  },

  setLastChat: async (id) => {
    if (id === get().lastChatId) return;
    set({ lastChatId: id });
    await repo.setPref(await getDb(), repo.PREF_LAST_CHAT, id);
  },

  setResume: async (resume) => {
    set({ resume });
    await repo.setPref(await getDb(), repo.PREF_RESUME, resume ? '1' : null);
  },

  finishOnboarding: async () => {
    set({ onboarded: true });
    await repo.setPref(await getDb(), repo.PREF_ONBOARDED, '1');
  },

  setSort: async (list, sort) => {
    const sorts = { ...get().sorts, [list]: sort };
    set({ sorts });
    await repo.setPref(await getDb(), repo.PREF_SORTS, JSON.stringify(sorts));
  },

  saveText: async (kind, id, name, content) => {
    const saved = await rp.saveText(await getDb(), kind, id, name, content);
    await get().refresh();
    return saved;
  },

  deleteTexts: async (kind, ids) => {
    const db = await getDb();
    try {
      for (const id of ids) await rp.deleteText(db, kind, id);
    } finally {
      await get().refresh();
    }
  },

  saveLorebook: async (id, book) => {
    const saved = await rp.saveLorebook(await getDb(), id, book);
    await get().refresh();
    return saved;
  },

  deleteLorebooks: async (ids) => {
    const db = await getDb();
    try {
      for (const id of ids) await rp.deleteLorebook(db, id);
    } finally {
      await get().refresh();
    }
  },

  saveApiModel: async (id, name, api) => {
    const saved = await repo.saveApiModel(await getDb(), id, name, api);
    // The engine still has the old address and key.
    if (engine.getState().loadedModelId === saved) await engine.unload();
    await get().refresh();
    return saved;
  },

  savePreset: async (name, settings) => {
    await repo.createPreset(await getDb(), name, settings);
    await get().refresh();
  },

  deletePreset: async (id) => {
    await repo.deletePreset(await getDb(), id);
    await get().refresh();
  },
}));
