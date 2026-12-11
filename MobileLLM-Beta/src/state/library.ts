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
import { engine } from '@/state/engine';
import type { Character, CharacterKind, ChatListItem, InstalledModel } from '@/types/ChatTypes';

export interface CharacterDraft {
  name: string;
  definition: string;
  avatarUri: string | null;
}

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
  refresh: () => Promise<void>;
  setDefaultModel: (id: string | null) => Promise<void>;
  deleteChat: (id: string) => Promise<void>;
  /** Create (id null) or update a character; resolves to its id. */
  saveCharacter: (id: string | null, kind: CharacterKind, draft: CharacterDraft) => Promise<string>;
  deleteCharacter: (id: string) => Promise<void>;
  setDefaultPersona: (id: string) => Promise<void>;
  setLastPartner: (id: string) => Promise<void>;
  setDefaultSettings: (settings: ChatSettings) => Promise<void>;
  setContextChoice: (choice: ContextChoice) => Promise<void>;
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
    });
  },

  setDefaultModel: async (id) => {
    await repo.setPref(await getDb(), repo.PREF_DEFAULT_MODEL, id);
    set({ defaultModelId: id });
  },

  deleteChat: async (id) => {
    await repo.deleteChat(await getDb(), id);
    await get().refresh();
  },

  saveCharacter: async (id, kind, draft) => {
    const db = await getDb();
    let savedId = id;
    if (id) {
      const before = await repo.getCharacter(db, id);
      await repo.updateCharacter(db, id, draft);
      if (before && before.avatarUri !== draft.avatarUri) await deleteAvatar(before.avatarUri);
    } else {
      savedId = (await repo.createCharacter(db, { kind, ...draft })).id;
    }
    await get().refresh();
    return savedId!;
  },

  deleteCharacter: async (id) => {
    const db = await getDb();
    const c = await repo.getCharacter(db, id);
    await repo.deleteCharacter(db, id);
    if (c && !c.builtin) await deleteAvatar(c.avatarUri);
    await get().refresh();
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

  savePreset: async (name, settings) => {
    await repo.createPreset(await getDb(), name, settings);
    await get().refresh();
  },

  deletePreset: async (id) => {
    await repo.deletePreset(await getDb(), id);
    await get().refresh();
  },
}));
