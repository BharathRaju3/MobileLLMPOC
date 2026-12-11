# Site map (as built)

Screens in `MobileLLM-Beta/src/app`, 11 December 2026. `SiteMap.jpg` is the original design.

```mermaid
flowchart LR
    App --> Chats[Chats tab]
    App --> Characters[Characters tab]
    App --> Models[Models tab]

    Chats -->|send a first message| Chat
    Chats -->|open a past chat| Chat
    Chats --> Settings[Settings: appearance, chat defaults, chat memory, privacy]
    Chat --> ChatSettings[Chat settings: character, persona, colour, instructions, presets]

    Characters -->|chat button| Chat
    Characters --> Edit[Create or edit a character or persona]
    Characters --> Personas[My personas]
    Personas --> Edit

    Models --> Installed[Installed: load, unload, default, delete]
    Models --> Catalog[Catalog: compatibility, download]
    Models --> Import[Import a .litertlm file]
```

Planned in the PRD, with no screen yet: onboarding, prompts, scenarios, lorebooks,
chat summary, search, performance stats, cloud and API connections, backend host.
