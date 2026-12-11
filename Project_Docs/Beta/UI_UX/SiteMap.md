# Site map (as built)

Screens in `MobileLLM-Beta/src/app`, 12 December 2026. `SiteMap.jpg` is the original design.
Every list except models has search, sort, a button to jump to the top, and a long press to select several items.

```mermaid
flowchart LR
    App -->|first run| Welcome[Welcome: what it does, your persona, a model]
    App -->|app lock on| Lock[Locked: fingerprint, face or PIN]
    App -->|opens on the last chat| Chat
    App --> Chats[Chats tab: new chat, search, pinned chats]
    App --> Characters[Characters tab]
    App --> Models[Models tab]

    Chats -->|send a first message| Chat
    Chats -->|open a past chat| Chat
    Chats --> Menu[Chat menu: pin, rename or suggest a name, duplicate, export as text or PDF, delete]
    Chats --> Settings[Settings: appearance, new chats, chat defaults, chat memory and summaries, app lock, privacy]
    Settings --> Backup[Backup and restore]
    Welcome --> Backup
    Chat --> ChatSettings[Chat settings: name, character, persona, scenario, model, memory, lorebooks, instructions, colour, replies]
    Chat --> MessageMenu[Message menu: reply, edit, pin to memory, save as prompt, new chat from here, select messages, delete]
    Chat -->|branched from| Chat
    Chat -->|search button| ChatSearch[Search in this chat]
    Chat -->|tap a picture| Picture[Floating picture: move, resize, close]
    Chat -->|double tap the character's name| Edit
    Chat -->|bookmark button| InsertPrompt[Insert a saved prompt]

    Characters -->|chat button| Start[New chat: persona, scenario, model]
    Start --> Chat
    Characters --> Edit[Create, edit or export a character or persona; author and creator notes]
    Characters -->|import a card| Edit
    Characters --> Personas[My personas]
    Personas --> Edit
    Characters --> Scenarios --> TextEditor[Edit a scenario, prompt or system prompt]
    Characters --> Prompts --> TextEditor
    Characters --> SystemPrompts[System prompts] --> TextEditor
    Settings --> SystemPrompts
    Characters --> Lorebooks[Lorebooks: create, import] --> Lorebook[Edit or export a lorebook, its author and information]

    Models --> Installed[Your models: load, unload, default, delete]
    Models --> Catalog[Catalog: compatibility, download]
    Models --> Import[Import a .litertlm file]
    Models --> Api[Connect a model: cloud, or a computer on the network]
    Models --> Server[Share a model with other apps]
```

Planned in the PRD, with no screen yet: live performance stats, image and voice input, mascot, ads and payments.
