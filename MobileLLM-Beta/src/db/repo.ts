/**
 * All SQL lives here. Functions take the Db so they run the same against
 * expo-sqlite on the phone and node:sqlite in the unit tests.
 */
import { uuidv7 } from 'uuidv7';

import { DEFAULT_SETTINGS, parseSettings, type ChatSettings, type Preset } from '@/chat/settings';
import type { GenerationStats } from '@/engine/types';
import type {
  Character,
  CharacterKind,
  Chat,
  ChatListItem,
  ChatMembers,
  InstalledModel,
  Message,
  MemberRole,
  MessageStatus,
  ModelSource,
  Role,
  Turn,
} from '@/types/ChatTypes';

import type { Db } from './db';

const now = () => Date.now();

// ---------------------------------------------------------------- rows -----

interface ChatRow {
  id: string;
  title: string;
  model_id: string | null;
  system_prompt: string | null;
  settings_json: string | null;
  accent: string | null;
  created_at: number;
  updated_at: number;
}
interface TurnRow {
  id: string;
  chat_id: string;
  role: Role;
  active_message_id: string | null;
  character_id: string | null;
  created_at: number;
}
interface MessageRow {
  id: string;
  turn_id: string;
  content: string;
  status: MessageStatus;
  error: string | null;
  stats_json: string | null;
  created_at: number;
  updated_at: number;
}
interface ModelRow {
  id: string;
  name: string;
  source: ModelSource;
  catalog_id: string | null;
  file_path: string;
  size_bytes: number;
  created_at: number;
}

interface CharacterRow {
  id: string;
  kind: CharacterKind;
  name: string;
  definition: string;
  avatar_uri: string | null;
  builtin: number;
  created_at: number;
  updated_at: number;
}

const toCharacter = (r: CharacterRow): Character => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  definition: r.definition,
  avatarUri: r.avatar_uri,
  builtin: r.builtin === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toChat = (r: ChatRow): Chat => ({
  id: r.id,
  title: r.title,
  modelId: r.model_id,
  systemPrompt: r.system_prompt,
  settings: parseSettings(r.settings_json),
  accent: r.accent ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toMessage = (r: MessageRow): Message => ({
  id: r.id,
  turnId: r.turn_id,
  content: r.content,
  status: r.status,
  error: r.error,
  stats: r.stats_json ? (JSON.parse(r.stats_json) as GenerationStats) : null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toModel = (r: ModelRow): InstalledModel => ({
  id: r.id,
  name: r.name,
  source: r.source,
  catalogId: r.catalog_id,
  filePath: r.file_path,
  sizeBytes: r.size_bytes,
  createdAt: r.created_at,
});

// --------------------------------------------------------------- chats -----

export const NEW_CHAT_TITLE = 'New chat';

/** Title from the first message: its first line, at most 40 characters. */
export function titleFrom(text: string): string {
  const line = text.trim().split('\n')[0].trim();
  if (!line) return NEW_CHAT_TITLE;
  return line.length > 40 ? `${line.slice(0, 39).trimEnd()}…` : line;
}

export async function createChat(
  db: Db,
  opts: { modelId: string | null; title?: string; partnerId?: string; personaId?: string },
): Promise<Chat> {
  const t = now();
  const chat: Chat = {
    id: uuidv7(),
    title: opts.title ?? NEW_CHAT_TITLE,
    modelId: opts.modelId,
    systemPrompt: null,
    settings: null,
    accent: null,
    createdAt: t,
    updatedAt: t,
  };
  const personaId = opts.personaId ?? (await getPref(db, PREF_DEFAULT_PERSONA)) ?? BUILTIN_USER_ID;
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'INSERT INTO chats (id, title, model_id, system_prompt, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [chat.id, chat.title, chat.modelId, chat.systemPrompt, chat.createdAt, chat.updatedAt],
    );
    await setMember(db, chat.id, 'partner', opts.partnerId ?? BUILTIN_ASSISTANT_ID);
    await setMember(db, chat.id, 'user', personaId);
  });
  return chat;
}

export async function getChat(db: Db, id: string): Promise<Chat | null> {
  const row = await db.getFirstAsync<ChatRow>('SELECT * FROM chats WHERE id = ?', [id]);
  return row ? toChat(row) : null;
}

/** Most recently used first, with the last shown message as a preview. */
export async function listChats(db: Db): Promise<ChatListItem[]> {
  const rows = await db.getAllAsync<ChatRow & { last_message: string | null; partner_id: string | null }>(
    `SELECT c.*,
       (SELECT m.content FROM turns t JOIN messages m ON m.id = t.active_message_id
         WHERE t.chat_id = c.id ORDER BY t.id DESC LIMIT 1) AS last_message,
       (SELECT character_id FROM chat_members WHERE chat_id = c.id AND role = 'partner') AS partner_id
     FROM chats c ORDER BY c.updated_at DESC, c.id DESC`,
    [],
  );
  return rows.map((r) => ({
    ...toChat(r),
    lastMessage: r.last_message,
    partnerId: r.partner_id ?? BUILTIN_ASSISTANT_ID,
  }));
}

export async function deleteChat(db: Db, id: string): Promise<void> {
  await db.runAsync('DELETE FROM chats WHERE id = ?', [id]);
}

export async function setChatModel(db: Db, chatId: string, modelId: string): Promise<void> {
  await db.runAsync('UPDATE chats SET model_id = ?, updated_at = ? WHERE id = ?', [modelId, now(), chatId]);
}

/** The chat's own settings; null makes it follow the app defaults again. */
export async function setChatSettings(db: Db, chatId: string, settings: ChatSettings | null): Promise<void> {
  await db.runAsync('UPDATE chats SET settings_json = ? WHERE id = ?', [
    settings ? JSON.stringify(settings) : null,
    chatId,
  ]);
}

/** The chat's own accent colour id; null follows the app theme. */
export async function setChatAccent(db: Db, chatId: string, accent: string | null): Promise<void> {
  await db.runAsync('UPDATE chats SET accent = ? WHERE id = ?', [accent, chatId]);
}

export async function setChatSystemPrompt(db: Db, chatId: string, prompt: string | null): Promise<void> {
  await db.runAsync('UPDATE chats SET system_prompt = ? WHERE id = ?', [prompt?.trim() || null, chatId]);
}

/**
 * Delete chats nobody wrote in (opened from a character and left). `keep`
 * spares the chat on screen. Resolves to how many were deleted.
 */
export async function deleteEmptyChats(db: Db, keep?: string): Promise<number> {
  const result = await db.runAsync(
    'DELETE FROM chats WHERE id != ? AND NOT EXISTS (SELECT 1 FROM turns WHERE turns.chat_id = chats.id)',
    [keep ?? ''],
  );
  return result.changes;
}

async function touchChat(db: Db, chatId: string): Promise<void> {
  await db.runAsync('UPDATE chats SET updated_at = ? WHERE id = ?', [now(), chatId]);
}

// ------------------------------------------------------ turns & messages -----

export async function loadTurns(db: Db, chatId: string): Promise<Turn[]> {
  const turns = await db.getAllAsync<TurnRow>('SELECT * FROM turns WHERE chat_id = ? ORDER BY id', [chatId]);
  const messages = await db.getAllAsync<MessageRow>(
    'SELECT m.* FROM messages m JOIN turns t ON t.id = m.turn_id WHERE t.chat_id = ? ORDER BY m.id',
    [chatId],
  );
  const byTurn = new Map<string, Message[]>();
  for (const row of messages) {
    const list = byTurn.get(row.turn_id) ?? [];
    list.push(toMessage(row));
    byTurn.set(row.turn_id, list);
  }
  return turns.map((t) => ({
    id: t.id,
    chatId: t.chat_id,
    role: t.role,
    characterId: t.character_id,
    activeMessageId: t.active_message_id,
    createdAt: t.created_at,
    messages: byTurn.get(t.id) ?? [],
  }));
}

/**
 * A new turn holding one message, which becomes its active message. Its
 * character is the chat's current member for that role.
 */
export async function addTurn(
  db: Db,
  chatId: string,
  role: Role,
  content: string,
  status: MessageStatus = 'complete',
): Promise<Turn> {
  const t = now();
  const turnId = uuidv7();
  const message: Message = {
    id: uuidv7(),
    turnId,
    content,
    status,
    error: null,
    stats: null,
    createdAt: t,
    updatedAt: t,
  };
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO turns (id, chat_id, role, active_message_id, created_at, character_id)
       VALUES (?, ?, ?, ?, ?, (SELECT character_id FROM chat_members WHERE chat_id = ? AND role = ?))`,
      [turnId, chatId, role, message.id, t, chatId, role === 'user' ? 'user' : 'partner'],
    );
    await insertMessage(db, message);
    // Title a new chat after its first user message.
    if (role === 'user') {
      await db.runAsync('UPDATE chats SET title = ? WHERE id = ? AND title = ?', [
        titleFrom(content),
        chatId,
        NEW_CHAT_TITLE,
      ]);
    }
    await touchChat(db, chatId);
  });
  const row = await db.getFirstAsync<{ character_id: string | null }>('SELECT character_id FROM turns WHERE id = ?', [turnId]);
  return {
    id: turnId,
    chatId,
    role,
    characterId: row?.character_id ?? null,
    activeMessageId: message.id,
    createdAt: t,
    messages: [message],
  };
}

async function insertMessage(db: Db, m: Message): Promise<void> {
  await db.runAsync(
    'INSERT INTO messages (id, turn_id, content, status, error, stats_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [m.id, m.turnId, m.content, m.status, m.error, m.stats ? JSON.stringify(m.stats) : null, m.createdAt, m.updatedAt],
  );
}

/** A new variant on an existing turn (regenerate). It becomes the active one. */
export async function addVariant(db: Db, turnId: string, status: MessageStatus = 'generating'): Promise<Message> {
  const t = now();
  const message: Message = { id: uuidv7(), turnId, content: '', status, error: null, stats: null, createdAt: t, updatedAt: t };
  await db.withTransactionAsync(async () => {
    await insertMessage(db, message);
    await db.runAsync('UPDATE turns SET active_message_id = ? WHERE id = ?', [message.id, turnId]);
  });
  return message;
}

export async function updateMessage(
  db: Db,
  id: string,
  patch: { content: string; status: MessageStatus; error?: string | null; stats?: GenerationStats | null },
): Promise<void> {
  await db.runAsync('UPDATE messages SET content = ?, status = ?, error = ?, stats_json = ?, updated_at = ? WHERE id = ?', [
    patch.content,
    patch.status,
    patch.error ?? null,
    patch.stats ? JSON.stringify(patch.stats) : null,
    now(),
    id,
  ]);
}

export async function setActiveMessage(db: Db, turnId: string, messageId: string): Promise<void> {
  await db.runAsync('UPDATE turns SET active_message_id = ? WHERE id = ?', [messageId, turnId]);
}

/**
 * Delete one message variant. The turn falls back to its newest remaining
 * variant, or is deleted when none remain.
 */
export async function deleteMessage(db: Db, messageId: string): Promise<void> {
  const msg = await db.getFirstAsync<{ turn_id: string }>('SELECT turn_id FROM messages WHERE id = ?', [messageId]);
  if (!msg) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM messages WHERE id = ?', [messageId]);
    const next = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM messages WHERE turn_id = ? ORDER BY id DESC LIMIT 1',
      [msg.turn_id],
    );
    if (next) {
      await db.runAsync('UPDATE turns SET active_message_id = ? WHERE id = ? AND active_message_id = ?', [
        next.id,
        msg.turn_id,
        messageId,
      ]);
    } else {
      await db.runAsync('DELETE FROM turns WHERE id = ?', [msg.turn_id]);
    }
  });
}

// ----------------------------------------------------------- characters -----

export const BUILTIN_ASSISTANT_ID = 'assistant';
export const BUILTIN_USER_ID = 'you';

/** Built-ins first, then by name. */
export async function listCharacters(db: Db, kind?: CharacterKind): Promise<Character[]> {
  const rows = kind
    ? await db.getAllAsync<CharacterRow>(
        'SELECT * FROM characters WHERE kind = ? ORDER BY builtin DESC, name COLLATE NOCASE, id',
        [kind],
      )
    : await db.getAllAsync<CharacterRow>('SELECT * FROM characters ORDER BY builtin DESC, name COLLATE NOCASE, id', []);
  return rows.map(toCharacter);
}

export async function getCharacter(db: Db, id: string): Promise<Character | null> {
  const row = await db.getFirstAsync<CharacterRow>('SELECT * FROM characters WHERE id = ?', [id]);
  return row ? toCharacter(row) : null;
}

export async function createCharacter(
  db: Db,
  c: { kind: CharacterKind; name: string; definition?: string; avatarUri?: string | null },
): Promise<Character> {
  const t = now();
  const character: Character = {
    id: uuidv7(),
    kind: c.kind,
    name: c.name.trim(),
    definition: (c.definition ?? '').trim(),
    avatarUri: c.avatarUri ?? null,
    builtin: false,
    createdAt: t,
    updatedAt: t,
  };
  await db.runAsync(
    'INSERT INTO characters (id, kind, name, definition, avatar_uri, builtin, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)',
    [character.id, character.kind, character.name, character.definition, character.avatarUri, t, t],
  );
  return character;
}

export async function updateCharacter(
  db: Db,
  id: string,
  patch: { name: string; definition: string; avatarUri: string | null },
): Promise<void> {
  await db.runAsync('UPDATE characters SET name = ?, definition = ?, avatar_uri = ?, updated_at = ? WHERE id = ?', [
    patch.name.trim(),
    patch.definition.trim(),
    patch.avatarUri,
    now(),
    id,
  ]);
}

/**
 * Delete a character or persona; built-ins can't be deleted. Chats it was in
 * switch to the built-in one, and its past turns show the built-in (their
 * character_id becomes NULL).
 */
export async function deleteCharacter(db: Db, id: string): Promise<void> {
  const c = await getCharacter(db, id);
  if (!c || c.builtin) return;
  const fallback = c.kind === 'user' ? BUILTIN_USER_ID : BUILTIN_ASSISTANT_ID;
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE chat_members SET character_id = ? WHERE character_id = ?', [fallback, id]);
    await db.runAsync('DELETE FROM characters WHERE id = ?', [id]);
    if ((await getPref(db, PREF_DEFAULT_PERSONA)) === id) await setPref(db, PREF_DEFAULT_PERSONA, null);
  });
}

async function setMember(db: Db, chatId: string, role: MemberRole, characterId: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO chat_members (chat_id, role, character_id) VALUES (?, ?, ?)
     ON CONFLICT(chat_id, role) DO UPDATE SET character_id = excluded.character_id`,
    [chatId, role, characterId],
  );
}

/** Switch who the user chats with, or who they are, in a chat. Earlier turns keep their author. */
export async function setChatMember(db: Db, chatId: string, role: MemberRole, characterId: string): Promise<void> {
  await setMember(db, chatId, role, characterId);
  await touchChat(db, chatId);
}

export async function getChatMembers(db: Db, chatId: string): Promise<ChatMembers> {
  const rows = await db.getAllAsync<CharacterRow & { member_role: MemberRole }>(
    `SELECT c.*, cm.role AS member_role FROM chat_members cm JOIN characters c ON c.id = cm.character_id
     WHERE cm.chat_id = ?`,
    [chatId],
  );
  const find = async (role: MemberRole, fallback: string) => {
    const row = rows.find((r) => r.member_role === role);
    if (row) return toCharacter(row);
    const builtin = await getCharacter(db, fallback);
    if (!builtin) throw new Error(`Built-in character "${fallback}" is missing.`);
    return builtin;
  };
  return { partner: await find('partner', BUILTIN_ASSISTANT_ID), user: await find('user', BUILTIN_USER_ID) };
}

// -------------------------------------------------------------- presets -----

interface PresetRow {
  id: string;
  name: string;
  settings_json: string;
  builtin: number;
}

const toPreset = (r: PresetRow): Preset => ({
  id: r.id,
  name: r.name,
  settings: parseSettings(r.settings_json) ?? DEFAULT_SETTINGS,
  builtin: r.builtin === 1,
});

/** Built-ins in their order (Precise, Balanced, Creative), then yours by name. */
export async function listPresets(db: Db): Promise<Preset[]> {
  const rows = await db.getAllAsync<PresetRow>(
    'SELECT * FROM presets ORDER BY builtin DESC, CASE builtin WHEN 1 THEN created_at END, name COLLATE NOCASE',
    [],
  );
  return rows.map(toPreset);
}

export async function createPreset(db: Db, name: string, settings: ChatSettings): Promise<Preset> {
  const preset: Preset = { id: uuidv7(), name: name.trim(), settings, builtin: false };
  await db.runAsync('INSERT INTO presets (id, name, settings_json, builtin, created_at) VALUES (?, ?, ?, 0, ?)', [
    preset.id,
    preset.name,
    JSON.stringify(settings),
    now(),
  ]);
  return preset;
}

/** Built-ins can't be deleted. Chats keep their own copy of the values. */
export async function deletePreset(db: Db, id: string): Promise<void> {
  await db.runAsync('DELETE FROM presets WHERE id = ? AND builtin = 0', [id]);
}

/** Settings for chats without their own. */
export async function getDefaultSettings(db: Db): Promise<ChatSettings> {
  return parseSettings(await getPref(db, PREF_CHAT_DEFAULTS)) ?? DEFAULT_SETTINGS;
}

export async function setDefaultSettings(db: Db, settings: ChatSettings): Promise<void> {
  await setPref(db, PREF_CHAT_DEFAULTS, JSON.stringify(settings));
}

// --------------------------------------------------------------- models -----

export async function listModels(db: Db): Promise<InstalledModel[]> {
  const rows = await db.getAllAsync<ModelRow>('SELECT * FROM models ORDER BY created_at', []);
  return rows.map(toModel);
}

export async function getModel(db: Db, id: string): Promise<InstalledModel | null> {
  const row = await db.getFirstAsync<ModelRow>('SELECT * FROM models WHERE id = ?', [id]);
  return row ? toModel(row) : null;
}

export async function addModel(
  db: Db,
  m: { name: string; source: ModelSource; catalogId: string | null; filePath: string; sizeBytes: number },
): Promise<InstalledModel> {
  const model: InstalledModel = { id: m.catalogId ?? uuidv7(), createdAt: now(), ...m };
  await db.runAsync(
    'INSERT INTO models (id, name, source, catalog_id, file_path, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [model.id, model.name, model.source, model.catalogId, model.filePath, model.sizeBytes, model.createdAt],
  );
  return model;
}

export async function removeModel(db: Db, id: string): Promise<void> {
  await db.runAsync('DELETE FROM models WHERE id = ?', [id]);
}

// ---------------------------------------------------------- preferences -----

export const PREF_DEFAULT_MODEL = 'default_model_id';
/** The persona new chats start with. */
export const PREF_DEFAULT_PERSONA = 'default_persona_id';
/** The character last picked on the home screen. */
export const PREF_LAST_PARTNER = 'last_partner_id';
/** ChatSettings JSON for chats without their own. */
export const PREF_CHAT_DEFAULTS = 'chat_defaults';
/** Context window in tokens; unset: chosen for the phone. */
export const PREF_CONTEXT = 'context_tokens';

export async function getPref(db: Db, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM preferences WHERE key = ?', [key]);
  return row?.value ?? null;
}

export async function setPref(db: Db, key: string, value: string | null): Promise<void> {
  if (value === null) {
    await db.runAsync('DELETE FROM preferences WHERE key = ?', [key]);
  } else {
    await db.runAsync(
      'INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, value],
    );
  }
}
