# Entity relationship diagram (as built)

Matches schema version 7 in `MobileLLM-Beta/src/db/schema.ts`, 12 December 2026. The alpha has version 4;
version 5 only adds tables and columns. The test build of 11 December has version 5. Version 6 adds
`chats.parent_id`, `messages.model_name`, `lore_entries.extra_json` and `turns.position`, and replaces
`chats.summary_until` (a turn's id) with `chats.summary_position`.
Version 7 adds `lorebooks.author`, `lorebooks.info`, `turns.reply_to` and `chats.named`.
It replaces `Entity Relationship Diagram.jpg` as the current reference; the JPG is
the original design. `MobileLLM-Beta/NAMING.md` maps the old names to these.

```mermaid
erDiagram
    models     |o--o{ chats        : "model_id (SET NULL)"
    chats      |o--o{ chats        : "parent_id (SET NULL)"
    chats      ||--o{ chat_members : "chat_id (CASCADE)"
    characters ||--o{ chat_members : "character_id"
    chats      ||--o{ turns        : "chat_id (CASCADE)"
    characters |o--o{ turns        : "character_id (SET NULL)"
    turns      |o--o{ turns        : "reply_to (SET NULL)"
    turns      ||--o{ messages     : "turn_id (CASCADE)"
    scenarios      |o--o{ chats      : "scenario_id (SET NULL)"
    system_prompts |o--o{ characters : "system_prompt_id (SET NULL)"
    lorebooks      ||--o{ lore_entries        : "lorebook_id (CASCADE)"
    lorebooks      ||--o{ character_lorebooks : "lorebook_id (CASCADE)"
    characters     ||--o{ character_lorebooks : "character_id (CASCADE)"
    lorebooks      ||--o{ chat_lorebooks      : "lorebook_id (CASCADE)"
    chats          ||--o{ chat_lorebooks      : "chat_id (CASCADE)"

    models {
        TEXT id PK
        TEXT name
        TEXT source "catalog | imported"
        TEXT catalog_id UK "null for imports"
        TEXT file_path UK
        INTEGER size_bytes
        TEXT api_json "set: a model behind an API, not a file"
        INTEGER created_at
    }
    chats {
        TEXT id PK
        TEXT title
        INTEGER named "1: the user chose the title"
        TEXT model_id FK "nullable"
        TEXT system_prompt "nullable: this chat's instructions"
        TEXT settings_json "null: app defaults"
        TEXT accent "null: app theme"
        TEXT scenario_id FK "null: the character's own"
        TEXT summary "nullable: what happened so far"
        INTEGER summary_position "nullable: the summary covers turns up to here"
        TEXT parent_id FK "nullable: the chat it was branched from"
        INTEGER pinned
        INTEGER created_at
        INTEGER updated_at
    }
    characters {
        TEXT id PK
        TEXT kind "assistant | user (persona)"
        TEXT name
        TEXT definition
        TEXT avatar_uri "nullable"
        TEXT greeting "opening message"
        TEXT scenario
        TEXT examples "example dialogue"
        TEXT system_prompt_id FK "null: the app's"
        TEXT card_json "nullable: the imported card"
        INTEGER builtin "1: Assistant, You"
        INTEGER created_at
        INTEGER updated_at
    }
    chat_members {
        TEXT chat_id PK, FK
        TEXT role PK "partner | user"
        TEXT character_id FK
    }
    turns {
        TEXT id PK "UUIDv7"
        TEXT chat_id FK
        INTEGER position "order in the chat, unique per chat"
        TEXT role "user | assistant"
        TEXT active_message_id "nullable: the variant shown"
        TEXT character_id FK "nullable: who wrote it"
        TEXT reply_to FK "nullable: the earlier turn it answers"
        INTEGER created_at
    }
    messages {
        TEXT id PK
        TEXT turn_id FK
        TEXT content
        TEXT status "generating | complete | stopped | error"
        TEXT error "nullable"
        TEXT stats_json "nullable: speed figures"
        TEXT model_name "nullable: the model that wrote it"
        INTEGER pinned "1: always remembered"
        INTEGER created_at
        INTEGER updated_at
    }
    system_prompts {
        TEXT id PK
        TEXT name
        TEXT content "a template"
        INTEGER builtin "1: Default, Roleplay"
        INTEGER created_at
        INTEGER updated_at
    }
    scenarios {
        TEXT id PK
        TEXT name
        TEXT content
        INTEGER builtin
        INTEGER created_at
        INTEGER updated_at
    }
    prompts {
        TEXT id PK
        TEXT name
        TEXT content
        INTEGER builtin
        INTEGER created_at
        INTEGER updated_at
    }
    lorebooks {
        TEXT id PK
        TEXT name
        TEXT author
        TEXT info
        INTEGER created_at
        INTEGER updated_at
    }
    lore_entries {
        TEXT id PK
        TEXT lorebook_id FK
        TEXT name
        TEXT keys_json "words that bring it up"
        TEXT content
        INTEGER enabled
        INTEGER always "1: in every reply"
        INTEGER position
        TEXT extra_json "nullable: secondary keywords, and imported fields the app does not use"
    }
    character_lorebooks {
        TEXT character_id PK, FK
        TEXT lorebook_id PK, FK
    }
    chat_lorebooks {
        TEXT chat_id PK, FK
        TEXT lorebook_id PK, FK
    }
    presets {
        TEXT id PK
        TEXT name
        TEXT settings_json
        INTEGER builtin
        INTEGER created_at
    }
    preferences {
        TEXT key PK
        TEXT value
    }
```

- `turns.active_message_id` points at a message, but the database doesn't enforce it as a foreign key.
- `presets`, `prompts` and `preferences` stand alone. Applying a preset copies its values.
- The model reads the summary instead of every turn up to `chats.summary_position`. That turn may be deleted; new turns always get a higher position.
- `turns.position` rises through a chat. Deleted turns leave gaps. The index on `(chat_id, position)` is unique.
- A character's reminder (post-history instructions) is in `card_json`, where imported cards have it.
- A character's author and creator notes are in `card_json` too. Neither they nor a lorebook's `author` and `info` go to the model.
- A model behind an API has source `imported` and the file path `api:<id>` in the table; `api_json` tells it apart. Its key is safe there because the whole database is encrypted.
- `messages.model_name` is a copy of the name, so it stays when the model is deleted. Replies from before version 6 have none.
- Only a branch has a `parent_id`; a plain copy of a chat has none.
- `preferences` keys: `default_model_id`, `default_persona_id`, `last_partner_id`, `chat_defaults`, `appearance`, `context_tokens`, `last_scenario_id`, `system_prompt_id`, `summaries`, `last_chat_id`, `resume_last_chat`, `list_sorts`, `server_key`, `app_lock`, `hide_in_recents`, `onboarded`.
- A backup file is this same database with another password, plus a table `backup_pictures` (`character_id`, `base64`). It holds no API keys, and not `server_key`, `context_tokens`, `app_lock` or `hide_in_recents`.

## In the PRD, not in the schema yet

Chat icons. They were skipped on 12 December: a chat shows its character's picture.
