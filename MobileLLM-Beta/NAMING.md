# Names in the code vs. the design docs

The code doesn't always use the names in `Project_Docs/Beta` (ER diagram, PRD,
SiteMap). This file maps one to the other, so either set of names leads to the
right place. Where a name differs, the code's name is the one in use.

## Database (ER diagram → `src/db/schema.ts`)

### character

| ER diagram | Code | Notes |
|---|---|---|
| `character` | table `characters` | Both the model's characters (`kind = 'assistant'`) and your personas (`kind = 'user'`) |
| `charId` | `id` | The table name already says "char" |
| `charName` | `name` | |
| `charDefinition` | `definition` | |
| (picture) | `avatar_uri` | A JPEG of up to 640 px in the app's `avatars/` folder |
| `charRoleInChat` | table `chat_members` (`chat_id`, `role`, `character_id`) | `role` is `partner` (who you chat with) or `user` (who you are) |

### chat

| ER diagram | Code | Notes |
|---|---|---|
| `chatName` | `chats.title` | `chats.named` is 1 when the user chose it, 0 when it is the start of the first message |
| `llmUsed` | `chats.model_id` | |
| (chat preferences) | `chats.settings_json` | NULL: the chat follows the app defaults |
| (chat theme, PRD B30) | `chats.accent` | NULL: the chat follows the app theme |
| `chatIcon` | not built | The chat shows the partner character's picture instead |
| `parentChat` | `chats.parent_id` | Set when a chat is branched; NULL for a plain copy |

### turn and message

| ER diagram | Code | Notes |
|---|---|---|
| `turnID` | `turns.id` | |
| `turnType` | `turns.role` | `user` or `assistant` |
| Partner & User per turn | `turns.character_id` | Who wrote the turn; earlier turns keep their author after a switch |
| `activeMsg` | `turns.active_message_id` | The variant shown when a reply was regenerated |
| `parentTurn` | not stored | A chat is one line of turns, in the order of `turns.position` |
| `replyToMsg` | `turns.reply_to` | Points at a turn, not at one version of it |

### lorebook

Not in the original diagram. `lorebooks.author` and `lorebooks.info` say who made it; a character's are in `characters.card_json`,
where imported cards have them.

### llms

| ER diagram | Code | Notes |
|---|---|---|
| `llms` | table `models` | Installed models only |
| `llmName` | `name` | |
| `llmFileSize` | `size_bytes` | |
| `llmFilePath` | `file_path` | |
| `llmDesc`, `llmIcon`, `llmLink`, `llmDeviceRequirements` | `src/models/catalog.ts` | These describe catalog models, so they ship with the app rather than living in the database |

### userPreferences

The code stores these as rows of a key/value table, `preferences`, so a new
preference doesn't need a schema change.

| ER diagram | Key in `preferences` |
|---|---|
| `preferredLLM` | `default_model_id` |
| `globalChatPref` | `chat_defaults` (JSON: temperature, top-k, top-p, reply length) |
| `bgColor`, `highlightColor` | `appearance` (JSON: `mode` is the background palette, `accent` the highlight colour) |
| (default persona) | `default_persona_id` |
| (last character picked on the home screen) | `last_partner_id` |
| (chat memory size, PRD B69) | `context_tokens` (unset: Auto) |
| (scenario last picked) | `last_scenario_id` |
| (the app's system prompt, PRD B58) | `system_prompt_id` (unset: the built-in Default) |
| (chat summaries, PRD B68) | `summaries` (`auto` or `off`; unset: ask) |
| (chat last opened, PRD 35) | `last_chat_id`; `resume_last_chat` is set when the app should open on it |
| (app lock, NFR) | `app_lock` (seconds away before it locks; unset: off) |
| (hide chats in recent apps) | `hide_in_recents` |
| (how lists are sorted, PRD B37) | `list_sorts` (JSON: only lists not in their default order) |
| (key for other apps, PRD B71) | `server_key` |
| (first-run guide finished, PRD B14) | `onboarded` |

## Screens and labels (SiteMap, PRD → app)

| Docs | App |
|---|---|
| AI Models | Models (tab) |
| Chat Options | Chat settings |
| Setting profiles | Presets (Precise, Balanced, Creative, plus your own) |
| Expose the model as an API | Share a model, under Models |
| User profile / user character | Persona, under Characters → My personas |
