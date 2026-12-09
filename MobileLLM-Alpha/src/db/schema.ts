import type { Db } from './db';

/**
 * Ordered migrations. Each runs once, tracked by PRAGMA user_version.
 * Never edit a shipped migration; append a new one.
 */
const MIGRATIONS: string[] = [
  /* 1: initial schema */ `
  CREATE TABLE models (
    id          TEXT PRIMARY KEY NOT NULL,
    name        TEXT NOT NULL,
    source      TEXT NOT NULL CHECK (source IN ('catalog', 'imported')),
    catalog_id  TEXT UNIQUE,
    file_path   TEXT NOT NULL UNIQUE,
    size_bytes  INTEGER NOT NULL,
    created_at  INTEGER NOT NULL
  );

  CREATE TABLE chats (
    id            TEXT PRIMARY KEY NOT NULL,
    title         TEXT NOT NULL,
    model_id      TEXT REFERENCES models(id) ON DELETE SET NULL,
    system_prompt TEXT,
    created_at    INTEGER NOT NULL,
    updated_at    INTEGER NOT NULL
  );
  CREATE INDEX chats_updated ON chats(updated_at DESC);

  CREATE TABLE turns (
    id                TEXT PRIMARY KEY NOT NULL,
    chat_id           TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    role              TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    active_message_id TEXT,
    created_at        INTEGER NOT NULL
  );
  CREATE INDEX turns_chat ON turns(chat_id, id);

  CREATE TABLE messages (
    id          TEXT PRIMARY KEY NOT NULL,
    turn_id     TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
    content     TEXT NOT NULL,
    status      TEXT NOT NULL CHECK (status IN ('generating', 'complete', 'stopped', 'error')),
    error       TEXT,
    stats_json  TEXT,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );
  CREATE INDEX messages_turn ON messages(turn_id, id);

  CREATE TABLE preferences (
    key   TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export async function migrate(db: Db): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version];
    const next = version + 1;
    await db.withTransactionAsync(async () => {
      await db.execAsync(sql);
      await db.execAsync(`PRAGMA user_version = ${next}`);
    });
    version = next;
  }
  // A generation can't survive the process: anything still "generating" was
  // interrupted (app killed mid-reply). Show it as stopped (NFR #29).
  await db.runAsync("UPDATE messages SET status = 'stopped' WHERE status = 'generating'", []);
}
