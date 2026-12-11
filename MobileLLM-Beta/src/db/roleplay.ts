/**
 * SQL for the things a roleplay is made of: scenarios, system prompts, saved
 * prompts and lorebooks. Like repo.ts, it runs on the phone and in the tests.
 */
import { uuidv7 } from 'uuidv7';

import type { LorebookDraft, LoreDraft } from '@/formats/cards';
import type { Lorebook, LoreEntry, TextItem, TextKind } from '@/types/ChatTypes';

import type { Db } from './db';

// -------------------------------- scenarios, system prompts and prompts -----

interface TextRow {
  id: string;
  name: string;
  content: string;
  builtin: number;
  created_at: number;
  updated_at: number;
}
const toText = (r: TextRow): TextItem => ({
  id: r.id,
  name: r.name,
  content: r.content,
  builtin: r.builtin === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** The three tables have the same columns. `kind` is never user input, so it is safe in the SQL. */
export async function listTexts(db: Db, kind: TextKind): Promise<TextItem[]> {
  const rows = await db.getAllAsync<TextRow>(
    `SELECT * FROM ${kind} ORDER BY builtin DESC, CASE builtin WHEN 1 THEN created_at END, name COLLATE NOCASE, id`,
    [],
  );
  return rows.map(toText);
}

export async function getText(db: Db, kind: TextKind, id: string | null): Promise<TextItem | null> {
  if (!id) return null;
  const row = await db.getFirstAsync<TextRow>(`SELECT * FROM ${kind} WHERE id = ?`, [id]);
  return row ? toText(row) : null;
}

/** Create (id null) or change one; built-ins can't be changed. Resolves to its id. */
export async function saveText(db: Db, kind: TextKind, id: string | null, name: string, content: string): Promise<string> {
  const t = Date.now();
  if (id) {
    await db.runAsync(`UPDATE ${kind} SET name = ?, content = ?, updated_at = ? WHERE id = ? AND builtin = 0`, [
      name.trim(),
      content.trim(),
      t,
      id,
    ]);
    return id;
  }
  const newId = uuidv7();
  await db.runAsync(`INSERT INTO ${kind} (id, name, content, builtin, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)`, [
    newId,
    name.trim(),
    content.trim(),
    t,
    t,
  ]);
  return newId;
}

export async function deleteText(db: Db, kind: TextKind, id: string): Promise<void> {
  await db.runAsync(`DELETE FROM ${kind} WHERE id = ? AND builtin = 0`, [id]);
}

// ------------------------------------------------------------ lorebooks -----

interface EntryRow {
  id: string;
  name: string;
  keys_json: string;
  content: string;
  enabled: number;
  always: number;
  extra_json: string | null;
}
const toEntry = (r: EntryRow): LoreEntry => ({
  id: r.id,
  name: r.name,
  keys: JSON.parse(r.keys_json) as string[],
  content: r.content,
  enabled: r.enabled === 1,
  always: r.always === 1,
  extraJson: r.extra_json,
});

export async function listLorebooks(db: Db): Promise<Lorebook[]> {
  return db.getAllAsync<Lorebook>(
    `SELECT b.id, b.name, b.author, b.info, b.created_at AS createdAt, b.updated_at AS updatedAt,
       (SELECT count(*) FROM lore_entries e WHERE e.lorebook_id = b.id) AS entryCount
     FROM lorebooks b ORDER BY b.name COLLATE NOCASE, b.id`,
    [],
  );
}

export async function getLorebook(db: Db, id: string): Promise<(LorebookDraft & { entries: LoreEntry[] }) | null> {
  const book = await db.getFirstAsync<{ name: string; author: string; info: string }>('SELECT name, author, info FROM lorebooks WHERE id = ?', [id]);
  if (!book) return null;
  const rows = await db.getAllAsync<EntryRow>('SELECT * FROM lore_entries WHERE lorebook_id = ? ORDER BY position, id', [id]);
  return { name: book.name, author: book.author, info: book.info, entries: rows.map(toEntry) };
}

/** Create (id null) or replace a lorebook and all its entries. Resolves to its id. */
export async function saveLorebook(db: Db, id: string | null, book: LorebookDraft): Promise<string> {
  const t = Date.now();
  const bookId = id ?? uuidv7();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO lorebooks (id, name, author, info, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, author = excluded.author, info = excluded.info, updated_at = excluded.updated_at`,
      [bookId, book.name.trim(), (book.author ?? '').trim(), (book.info ?? '').trim(), t, t],
    );
    await db.runAsync('DELETE FROM lore_entries WHERE lorebook_id = ?', [bookId]);
    for (const [i, e] of book.entries.entries()) await insertEntry(db, bookId, e, i);
  });
  return bookId;
}

async function insertEntry(db: Db, bookId: string, e: LoreDraft, position: number): Promise<void> {
  await db.runAsync(
    'INSERT INTO lore_entries (id, lorebook_id, name, keys_json, content, enabled, always, position, extra_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [uuidv7(), bookId, e.name.trim(), JSON.stringify(e.keys), e.content.trim(), e.enabled ? 1 : 0, e.always ? 1 : 0, position, e.extraJson ?? null],
  );
}

export async function deleteLorebook(db: Db, id: string): Promise<void> {
  await db.runAsync('DELETE FROM lorebooks WHERE id = ?', [id]);
}

/** Lorebooks can belong to a character (every chat with it) or to one chat. */
export type LoreOwner = 'character' | 'chat';

export async function linkedLorebooks(db: Db, owner: LoreOwner, ownerId: string): Promise<string[]> {
  const rows = await db.getAllAsync<{ lorebook_id: string }>(
    `SELECT lorebook_id FROM ${owner}_lorebooks WHERE ${owner}_id = ? ORDER BY lorebook_id`,
    [ownerId],
  );
  return rows.map((r) => r.lorebook_id);
}

export async function linkLorebooks(db: Db, owner: LoreOwner, ownerId: string, bookIds: string[]): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM ${owner}_lorebooks WHERE ${owner}_id = ?`, [ownerId]);
    for (const id of new Set(bookIds)) {
      await db.runAsync(`INSERT INTO ${owner}_lorebooks (${owner}_id, lorebook_id) VALUES (?, ?)`, [ownerId, id]);
    }
  });
}

/** Every entry a chat can use: its character's lorebooks, then its own, each book once. */
export async function loreForChat(db: Db, chatId: string): Promise<LoreEntry[]> {
  const rows = await db.getAllAsync<EntryRow>(
    `SELECT e.* FROM lore_entries e WHERE e.lorebook_id IN (
       SELECT lorebook_id FROM chat_lorebooks WHERE chat_id = ?
       UNION
       SELECT cl.lorebook_id FROM character_lorebooks cl
         JOIN chat_members m ON m.character_id = cl.character_id AND m.role = 'partner' WHERE m.chat_id = ?)
     ORDER BY e.lorebook_id, e.position, e.id`,
    [chatId, chatId],
  );
  return rows.map(toEntry);
}
