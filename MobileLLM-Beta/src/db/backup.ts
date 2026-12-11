/**
 * A backup is this app's database again, in one file encrypted with the user's
 * password, plus the pictures of the characters. These functions run on a
 * connection to the backup. `copyIn` and `copyOut` also need the phone's own
 * database attached as `phone`. It is attached after the backup was brought up
 * to date, so that can never touch the phone's tables.
 *
 * Left out: API keys, model files, and settings that belong to one phone.
 */
import type { Db } from './db';
import { PREF_APP_LOCK, PREF_CONTEXT, PREF_HIDE_IN_RECENTS, PREF_SERVER_KEY } from './repo';
import { migrate, SCHEMA_VERSION } from './schema';

const PICTURES = 'backup_pictures';
const PHONE_PREFS = [PREF_APP_LOCK, PREF_HIDE_IN_RECENTS, PREF_CONTEXT, PREF_SERVER_KEY].map((k) => `'${k}'`).join(', ');

/** The file can't be restored; `message` is for the user. */
export class BackupError extends Error {}

export interface Picture {
  characterId: string;
  base64: string;
}

// Names of tables and columns come from the phone's own database: the backup can be anyone's file.

/** Every table there is, so a table added later can't be forgotten here. */
async function tables(db: Db): Promise<string[]> {
  const rows = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM phone.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid",
    [],
  );
  return rows.map((r) => r.name);
}

/** Copy a table's rows. `changed`: what to write instead of a column; the row it comes from is `r`. */
async function copyRows(
  db: Db,
  table: string,
  from: 'main' | 'phone',
  to: 'main' | 'phone',
  changed: Record<string, string> = {},
  where = '1',
): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>("SELECT name FROM pragma_table_info(?, 'phone')", [table]);
  const names = columns.map((c) => c.name);
  await db.runAsync(
    `INSERT INTO ${to}.${table} (${names.join(', ')}) SELECT ${names.map((n) => changed[n] ?? `r.${n}`).join(', ')} FROM ${from}.${table} r WHERE ${where}`,
    [],
  );
}

/** Fill a new backup. Call migrate first. */
export async function copyIn(db: Db, pictures: Picture[]): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.execAsync(`PRAGMA defer_foreign_keys = ON; CREATE TABLE main.${PICTURES} (character_id TEXT PRIMARY KEY NOT NULL, base64 TEXT NOT NULL);`);
    const all = await tables(db);
    for (const t of all) await db.runAsync(`DELETE FROM main.${t}`, []); // what a new database starts with
    for (const t of all) {
      if (t === 'models') await copyRows(db, t, 'phone', 'main', { api_json: "json_set(r.api_json, '$.key', '')" });
      else if (t === 'preferences') await copyRows(db, t, 'phone', 'main', {}, `r.key NOT IN (${PHONE_PREFS})`);
      else await copyRows(db, t, 'phone', 'main');
    }
    for (const p of pictures) await db.runAsync(`INSERT INTO main.${PICTURES} VALUES (?, ?)`, [p.characterId, p.base64]);
  });
  // One file, with nothing left in a second one next to it.
  await db.getFirstAsync('PRAGMA main.journal_mode = DELETE', []);
}

export interface BackupContents {
  chats: number;
  characters: number;
}

/** Check that this is a backup this version can read, and bring an older one up to date. */
export async function checkBackup(db: Db): Promise<BackupContents> {
  const version = (await db.getFirstAsync<{ user_version: number }>('PRAGMA main.user_version', []))?.user_version ?? 0;
  const known = await db.getFirstAsync("SELECT 1 FROM main.sqlite_master WHERE type = 'table' AND name = ?", [PICTURES]);
  if (!known || version < 1) throw new BackupError("This file isn't a MobileLLM backup.");
  if (version > SCHEMA_VERSION) throw new BackupError('This backup was made by a newer version of MobileLLM. Update the app, then restore it.');
  await migrate(db);
  const count = async (sql: string) => (await db.getFirstAsync<{ n: number }>(`SELECT count(*) AS n FROM main.${sql}`, []))?.n ?? 0;
  return { chats: await count('chats'), characters: await count('characters WHERE builtin = 0') };
}

export const readPictures = (db: Db): Promise<Picture[]> =>
  db.getAllAsync<Picture>(`SELECT character_id AS characterId, base64 FROM main.${PICTURES}`, []);

/**
 * Replace everything on the phone with the backup, or nothing if any of it
 * fails. The phone keeps its models and its own settings. `avatars`: where
 * each character's picture is now. Call checkBackup first.
 */
export async function copyOut(db: Db, avatars: Map<string, string>): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.execAsync('PRAGMA defer_foreign_keys = ON');
    const all = (await tables(db)).filter((t) => t !== 'models');
    for (const t of all) {
      await db.runAsync(`DELETE FROM phone.${t}${t === 'preferences' ? ` WHERE key NOT IN (${PHONE_PREFS})` : ''}`, []);
    }
    // Models behind an API come along, without their key. One that is still here keeps its own.
    await copyRows(db, 'models', 'main', 'phone', {}, 'r.api_json IS NOT NULL AND r.id NOT IN (SELECT id FROM phone.models)');
    /** The same model on this phone. An imported file has another id on every phone. */
    const modelId = `COALESCE(
      (SELECT id FROM phone.models WHERE id = r.model_id),
      (SELECT p.id FROM phone.models p JOIN main.models b ON b.name = p.name AND b.size_bytes = p.size_bytes
        WHERE b.id = r.model_id AND p.api_json IS NULL AND b.api_json IS NULL LIMIT 1))`;
    for (const t of all) {
      if (t === 'chats') await copyRows(db, t, 'main', 'phone', { model_id: modelId });
      else if (t === 'characters') await copyRows(db, t, 'main', 'phone', { avatar_uri: 'NULL' });
      else if (t === 'preferences') await copyRows(db, t, 'main', 'phone', {}, `r.key NOT IN (${PHONE_PREFS})`);
      else await copyRows(db, t, 'main', 'phone');
    }
    for (const [id, uri] of avatars) await db.runAsync('UPDATE phone.characters SET avatar_uri = ? WHERE id = ?', [uri, id]);
  });
}
