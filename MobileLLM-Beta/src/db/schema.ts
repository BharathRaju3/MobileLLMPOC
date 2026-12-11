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

  /* 2: characters (ER diagram: character, charRoleInChat, Partner & User) */ `
  CREATE TABLE characters (
    id          TEXT PRIMARY KEY NOT NULL,
    kind        TEXT NOT NULL CHECK (kind IN ('assistant', 'user')),
    name        TEXT NOT NULL,
    definition  TEXT NOT NULL DEFAULT '',
    avatar_uri  TEXT,
    builtin     INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );
  INSERT INTO characters (id, kind, name, builtin, created_at, updated_at) VALUES
    ('assistant', 'assistant', 'Assistant', 1, 0, 0),
    ('you',       'user',      'You',       1, 0, 0);

  CREATE TABLE chat_members (
    chat_id      TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    role         TEXT NOT NULL CHECK (role IN ('partner', 'user')),
    character_id TEXT NOT NULL REFERENCES characters(id),
    PRIMARY KEY (chat_id, role)
  );
  CREATE INDEX chat_members_character ON chat_members(character_id);
  INSERT INTO chat_members (chat_id, role, character_id) SELECT id, 'partner', 'assistant' FROM chats;
  INSERT INTO chat_members (chat_id, role, character_id) SELECT id, 'user', 'you' FROM chats;

  ALTER TABLE turns ADD COLUMN character_id TEXT REFERENCES characters(id) ON DELETE SET NULL;
  UPDATE turns SET character_id = CASE role WHEN 'user' THEN 'you' ELSE 'assistant' END;
  `,

  /* 3: chat settings (PRD: setting profiles, per chat or global). Literal SQL on
     purpose: a shipped migration must not change if src/chat/settings.ts does. */ `
  CREATE TABLE presets (
    id            TEXT PRIMARY KEY NOT NULL,
    name          TEXT NOT NULL,
    settings_json TEXT NOT NULL,
    builtin       INTEGER NOT NULL DEFAULT 0,
    created_at    INTEGER NOT NULL
  );
  INSERT INTO presets (id, name, settings_json, builtin, created_at) VALUES
    ('precise',  'Precise',  '{"temperature":0.2,"topK":10,"topP":0.8,"length":"short"}',     1, 0),
    ('balanced', 'Balanced', '{"temperature":0.7,"topK":40,"topP":0.95,"length":"normal"}',   1, 1),
    ('creative', 'Creative', '{"temperature":1.1,"topK":64,"topP":0.98,"length":"detailed"}', 1, 2);

  -- NULL: the chat follows the app defaults (preferences.chat_defaults).
  ALTER TABLE chats ADD COLUMN settings_json TEXT;
  `,
  // 4: a chat's own accent colour (B30: a theme per chat); NULL follows the app.
  `
  ALTER TABLE chats ADD COLUMN accent TEXT;
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

/** Bring the database up to date. `to` stops at an older version (tests of upgrades). */
export async function migrate(db: Db, to: number = MIGRATIONS.length): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  let version = row?.user_version ?? 0;
  while (version < to) {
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
