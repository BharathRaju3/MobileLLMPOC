/**
 * All SQL lives here. Functions take the Db so they run the same against
 * expo-sqlite on the phone and node:sqlite in the unit tests.
 */
import { uuidv7 } from 'uuidv7';

import type { GenerationStats } from '@/engine/types';
import type {
  Chat,
  ChatListItem,
  InstalledModel,
  Message,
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
  created_at: number;
  updated_at: number;
}
interface TurnRow {
  id: string;
  chat_id: string;
  role: Role;
  active_message_id: string | null;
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

const toChat = (r: ChatRow): Chat => ({
  id: r.id,
  title: r.title,
  modelId: r.model_id,
  systemPrompt: r.system_prompt,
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

export async function createChat(db: Db, opts: { modelId: string | null; title?: string }): Promise<Chat> {
  const t = now();
  const chat: Chat = {
    id: uuidv7(),
    title: opts.title ?? NEW_CHAT_TITLE,
    modelId: opts.modelId,
    systemPrompt: null,
    createdAt: t,
    updatedAt: t,
  };
  await db.runAsync(
    'INSERT INTO chats (id, title, model_id, system_prompt, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    [chat.id, chat.title, chat.modelId, chat.systemPrompt, chat.createdAt, chat.updatedAt],
  );
  return chat;
}

export async function getChat(db: Db, id: string): Promise<Chat | null> {
  const row = await db.getFirstAsync<ChatRow>('SELECT * FROM chats WHERE id = ?', [id]);
  return row ? toChat(row) : null;
}

/** Most recently used first, with the last shown message as a preview. */
export async function listChats(db: Db): Promise<ChatListItem[]> {
  const rows = await db.getAllAsync<ChatRow & { last_message: string | null }>(
    `SELECT c.*,
       (SELECT m.content FROM turns t JOIN messages m ON m.id = t.active_message_id
         WHERE t.chat_id = c.id ORDER BY t.id DESC LIMIT 1) AS last_message
     FROM chats c ORDER BY c.updated_at DESC, c.id DESC`,
    [],
  );
  return rows.map((r) => ({ ...toChat(r), lastMessage: r.last_message }));
}

export async function deleteChat(db: Db, id: string): Promise<void> {
  await db.runAsync('DELETE FROM chats WHERE id = ?', [id]);
}

export async function setChatModel(db: Db, chatId: string, modelId: string): Promise<void> {
  await db.runAsync('UPDATE chats SET model_id = ?, updated_at = ? WHERE id = ?', [modelId, now(), chatId]);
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
    activeMessageId: t.active_message_id,
    createdAt: t.created_at,
    messages: byTurn.get(t.id) ?? [],
  }));
}

/** A new turn holding one message, which becomes its active message. */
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
    await db.runAsync('INSERT INTO turns (id, chat_id, role, active_message_id, created_at) VALUES (?, ?, ?, ?, ?)', [
      turnId,
      chatId,
      role,
      message.id,
      t,
    ]);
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
  return { id: turnId, chatId, role, activeMessageId: message.id, createdAt: t, messages: [message] };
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
