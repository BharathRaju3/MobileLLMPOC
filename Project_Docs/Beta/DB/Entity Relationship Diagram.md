# Entity relationship diagram (as built)

Matches schema version 4 in `MobileLLM-Beta/src/db/schema.ts`, 11 December 2026 (same as the alpha).
It replaces `Entity Relationship Diagram.jpg` as the current reference; the JPG is
the original design. `MobileLLM-Beta/NAMING.md` maps the old names to these.

```mermaid
erDiagram
    models     |o--o{ chats        : "model_id (SET NULL)"
    chats      ||--o{ chat_members : "chat_id (CASCADE)"
    characters ||--o{ chat_members : "character_id"
    chats      ||--o{ turns        : "chat_id (CASCADE)"
    characters |o--o{ turns        : "character_id (SET NULL)"
    turns      ||--o{ messages     : "turn_id (CASCADE)"

    models {
        TEXT id PK
        TEXT name
        TEXT source "catalog | imported"
        TEXT catalog_id UK "null for imports"
        TEXT file_path UK
        INTEGER size_bytes
        INTEGER created_at
    }
    chats {
        TEXT id PK
        TEXT title
        TEXT model_id FK "nullable"
        TEXT system_prompt "nullable: this chat's instructions"
        TEXT settings_json "null: app defaults"
        TEXT accent "null: app theme"
        INTEGER created_at
        INTEGER updated_at
    }
    characters {
        TEXT id PK
        TEXT kind "assistant | user (persona)"
        TEXT name
        TEXT definition
        TEXT avatar_uri "nullable"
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
        TEXT id PK "UUIDv7: sorts by time"
        TEXT chat_id FK
        TEXT role "user | assistant"
        TEXT active_message_id "nullable: the variant shown"
        TEXT character_id FK "nullable: who wrote it"
        INTEGER created_at
    }
    messages {
        TEXT id PK
        TEXT turn_id FK
        TEXT content
        TEXT status "generating | complete | stopped | error"
        TEXT error "nullable"
        TEXT stats_json "nullable: speed figures"
        INTEGER created_at
        INTEGER updated_at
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
- `presets` and `preferences` stand alone. Applying a preset copies its values.
- `preferences` keys: `default_model_id`, `default_persona_id`, `last_partner_id`, `chat_defaults`, `appearance`, `context_tokens`.

## In the PRD, not in the schema yet

Prompt templates, scenarios, lorebooks, system prompts, chat summaries, pinned
messages, pinned chats, reply-to links, chat branches (`parentChat`), chat icons
and API connections.
