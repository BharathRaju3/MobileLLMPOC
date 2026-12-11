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
  /* 5: roleplay (V2). Scenarios, system prompts, saved prompts and lorebooks;
     greetings and card data on characters; summaries and pins on chats; and
     models behind an API. Only adds: nothing existing is rebuilt. */ `
  CREATE TABLE system_prompts (
    id          TEXT PRIMARY KEY NOT NULL,
    name        TEXT NOT NULL,
    content     TEXT NOT NULL,
    builtin     INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );
  INSERT INTO system_prompts (id, name, content, builtin, created_at, updated_at) VALUES
    ('default', 'Default', '{{character}}

{{scenario}}

{{lorebook}}

{{persona}}

{{summary}}

{{pinned}}

{{instructions}}', 1, 0, 0),
    ('roleplay', 'Roleplay', 'This is a roleplay. Write only {{char}}''s words and actions, never {{user}}''s. Stay in character, stay true to what has happened so far, and move the scene forward. Put actions between *asterisks*.

{{character}}

{{scenario}}

{{lorebook}}

{{persona}}

{{summary}}

{{pinned}}

{{instructions}}', 1, 1, 1);

  CREATE TABLE scenarios (
    id          TEXT PRIMARY KEY NOT NULL,
    name        TEXT NOT NULL,
    content     TEXT NOT NULL,
    builtin     INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );
  CREATE TABLE prompts (
    id          TEXT PRIMARY KEY NOT NULL,
    name        TEXT NOT NULL,
    content     TEXT NOT NULL,
    builtin     INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );

  CREATE TABLE lorebooks (
    id          TEXT PRIMARY KEY NOT NULL,
    name        TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );
  CREATE TABLE lore_entries (
    id           TEXT PRIMARY KEY NOT NULL,
    lorebook_id  TEXT NOT NULL REFERENCES lorebooks(id) ON DELETE CASCADE,
    name         TEXT NOT NULL DEFAULT '',
    keys_json    TEXT NOT NULL DEFAULT '[]',
    content      TEXT NOT NULL,
    enabled      INTEGER NOT NULL DEFAULT 1,
    always       INTEGER NOT NULL DEFAULT 0,
    position     INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX lore_entries_book ON lore_entries(lorebook_id, position);
  CREATE TABLE character_lorebooks (
    character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    lorebook_id  TEXT NOT NULL REFERENCES lorebooks(id) ON DELETE CASCADE,
    PRIMARY KEY (character_id, lorebook_id)
  );
  CREATE TABLE chat_lorebooks (
    chat_id      TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    lorebook_id  TEXT NOT NULL REFERENCES lorebooks(id) ON DELETE CASCADE,
    PRIMARY KEY (chat_id, lorebook_id)
  );

  ALTER TABLE characters ADD COLUMN greeting TEXT NOT NULL DEFAULT '';
  ALTER TABLE characters ADD COLUMN scenario TEXT NOT NULL DEFAULT '';
  ALTER TABLE characters ADD COLUMN examples TEXT NOT NULL DEFAULT '';
  ALTER TABLE characters ADD COLUMN system_prompt_id TEXT REFERENCES system_prompts(id) ON DELETE SET NULL;
  -- The card it was imported from, so exporting keeps fields this app doesn't use.
  ALTER TABLE characters ADD COLUMN card_json TEXT;

  ALTER TABLE chats ADD COLUMN scenario_id TEXT REFERENCES scenarios(id) ON DELETE SET NULL;
  ALTER TABLE chats ADD COLUMN summary TEXT;
  -- The last turn the summary covers: the model reads the summary instead of it and everything before.
  ALTER TABLE chats ADD COLUMN summary_until TEXT;
  ALTER TABLE chats ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE messages ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;

  -- Set: a model behind an API, not a file. Its source is stored as 'imported' and
  -- its file_path as 'api:<id>', since the CHECK on source can't change in place.
  ALTER TABLE models ADD COLUMN api_json TEXT;
  `,
  /* 6: where things came from, and an order that doesn't depend on the phone's clock. */ `
  -- The chat this one was branched from.
  ALTER TABLE chats ADD COLUMN parent_id TEXT REFERENCES chats(id) ON DELETE SET NULL;
  -- The model that wrote it. Its name, not its id: that outlives a deleted model.
  ALTER TABLE messages ADD COLUMN model_name TEXT;
  -- Imported fields this app doesn't use (such as secondary keywords), kept for export.
  ALTER TABLE lore_entries ADD COLUMN extra_json TEXT;

  -- A turn's place in its chat, from 1. Ids sort by the clock, which can be set back.
  ALTER TABLE turns ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
  UPDATE turns SET position = n.position FROM
    (SELECT id, row_number() OVER (PARTITION BY chat_id ORDER BY id) AS position FROM turns) AS n
    WHERE n.id = turns.id;
  DROP INDEX turns_chat;
  CREATE UNIQUE INDEX turns_chat ON turns(chat_id, position);
  -- The summary covers every turn up to this position (was: a turn's id, which can be deleted).
  ALTER TABLE chats ADD COLUMN summary_position INTEGER;
  UPDATE chats SET summary_position = (SELECT count(*) FROM turns WHERE chat_id = chats.id AND id <= summary_until)
    WHERE summary_until IS NOT NULL;
  ALTER TABLE chats DROP COLUMN summary_until;
  `,
  /* 7: who made a lorebook, replies to one message, and chats with a name of their own. */ `
  ALTER TABLE lorebooks ADD COLUMN author TEXT NOT NULL DEFAULT '';
  ALTER TABLE lorebooks ADD COLUMN info TEXT NOT NULL DEFAULT '';

  -- The earlier turn this one answers. The index is for deleting turns; it only holds replies.
  ALTER TABLE turns ADD COLUMN reply_to TEXT REFERENCES turns(id) ON DELETE SET NULL;
  CREATE INDEX turns_reply ON turns(reply_to) WHERE reply_to IS NOT NULL;

  -- 1: the user chose the title. 0: it is the start of the first message.
  ALTER TABLE chats ADD COLUMN named INTEGER NOT NULL DEFAULT 0;
  UPDATE chats SET named = 1 FROM (
    SELECT c.id, rtrim(replace(replace(c.title, ' (branch)', ''), ' (copy)', ''), '…') AS stem,
      COALESCE((SELECT ltrim(m.content, char(9, 10, 13, 32)) FROM turns t JOIN messages m ON m.turn_id = t.id
        WHERE t.chat_id = c.id AND t.role = 'user' ORDER BY t.position, m.id LIMIT 1), '') AS first
    FROM chats c) AS t
    WHERE t.id = chats.id AND t.stem <> 'New chat' AND substr(t.first, 1, length(t.stem)) <> t.stem;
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
