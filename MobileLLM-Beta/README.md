# MobileLLM Beta

> V2 of the app. It builds on the alpha in [`../MobileLLM-Alpha`](../MobileLLM-Alpha), which stays
> unchanged as a reference. The beta installs as its own app
> (`com.anonymous.MobileLLM.beta`), so both can be on a phone at once. Chats don't carry over.

Run LLMs entirely on your phone, or connect a bigger one through an API. Expo (SDK 55, React Native 0.83) app with
on-device inference by [LiteRT-LM](https://github.com/google-ai-edge/LiteRT-LM)
through [`react-native-litert-lm`](https://www.npmjs.com/package/react-native-litert-lm).
Roleplay is the core feature. Current state: **Android beta, in progress** (arm64, Android 12+).
Requirements live in [`../Project_Docs/Beta`](../Project_Docs/Beta).

## New since the alpha

Checked on a phone (POCO F7):

- **Stop works at every stage**: while a model loads, while it reads the chat, and
  after leaving the chat and coming back.
- **Chat memory** (Settings): 4K to 32K tokens, or Auto for the phone. A chat that
  outgrows it keeps going without its oldest messages, instead of failing.
- **Longer characters**: definitions up to 12,000 characters, with their memory cost shown.
- **Replies in the background**: a foreground service keeps a reply going with the
  screen off or another app in front.
- **No lost text**: a "Continue" that fails keeps what was already written.
- **Formatted messages**: bold, italics and `*actions*`, headings, lists, quotes and code.
- **App lock** (Settings → Privacy, off by default): the phone's fingerprint, face or PIN when the
  app opens or comes back. Chats can be hidden in the recent apps; on Android 12 that blocks
  screenshots too.
- **Backup and restore**: everything in one file, encrypted with a password of yours. API keys and
  models are left out. A forgotten password can't be recovered.
- **Branches** link to the chat they came from.
- **Card reminders** (post-history instructions).
- **The features of 12 December**, from selecting several items to the double tap on a name. The list is
  below; [KNOWN_ISSUES.md](KNOWN_ISSUES.md) says which parts of them are still to try.

Built and covered by tests, but not tried on a phone yet (see [KNOWN_ISSUES.md](KNOWN_ISSUES.md)):

- **Roleplay**: opening messages, example dialogue, scenarios, lorebooks with keywords,
  and system prompts for the app or one character. Characters import and export as
  V1/V2/V3 cards (JSON or PNG), lorebooks as SillyTavern JSON.
- **Memory that lasts**: chat summaries (offered at 70% full, automatic, or by hand, and
  editable), pinned messages, and a warning at 80% full.
- **Cloud and network models**: anything with an OpenAI-style API, such as OpenRouter,
  OpenAI and Gemini, or LM Studio and Ollama on a computer nearby.
- **Chats**: edit, delete and branch messages, continue a finished reply, rename, pin,
  search, duplicate, clear and export as text, and switch model mid-chat.
- **Prompts**: save, search and insert them, also from a message.
- **Feedback**: "Taking long? Abort" after 10 seconds without new text, and a note that
  closing the app may stop a reply.
- **First-run guide**.
- **Opens on the last chat** if you turn that on in Settings (off by default, so a chat isn't
  shown by accident), and shows which model wrote a reply.
- **Secondary keywords** in lorebooks.

New on 12 December, and tried on the phone except for some parts:

- **Select several** items with a long press (messages: "Select messages" in a message's … menu) to
  delete them, or to export chats, characters and lorebooks. Several become one ZIP file, and the
  app can import a ZIP of characters or lorebooks.
- **HTML** in messages and creator notes, shown the way its maker styled it. Scripts never run, and
  pictures from the internet stay off until you tap.
- **Author and information** for characters and lorebooks: editable, imported and exported, and
  never sent to the model.
- **Share a model** (Models tab, off by default): other apps can use a model on this phone through
  an OpenAI-style API with a key. See [below](#share-a-model-with-other-apps).
- **Find things**: search and sort in every list except models, filters where they help, search inside a chat, and
  a button to jump to the top.
- **Reply to one message** by swiping it or from its menu. The quote leads back to the original.
- **Chat list**: each chat shows the character, then its name (or the latest message), then the
  model. Renaming a chat can suggest a name.
- **PDF**: export a chat as a PDF or as text.
- **Pictures**: tap one in a chat for a floating window you can move, resize and close.
- **Double tap the character's name** in a chat to open its page; Back returns to the chat.

## Build and run

No local Android SDK or JDK is needed: everything builds in Docker.

On Windows, one command does the whole thing:

```bat
scripts\build-apk.bat                 :: release APK
scripts\build-apk.bat debug           :: dev-client APK
scripts\build-apk.bat --install       :: …and install it on the USB-connected phone
```

It starts Docker Desktop if needed, **stops early if a drive is short of
space** (10 GB free needed where Docker's disk image lives, and where the APK
goes), builds, and keeps the APK **outside the repo** in
a `MobileLLM-Builds` folder next to the repo's folder (or `--out DIR`, or the `MOBILELLM_BUILDS`
environment variable) as
`MobileLLM-Beta-<variant>-v<version>-<date>-<commit>.apk`, with a `-latest`
copy, a `.sha256` file and the build log. `--no-mirror` downloads Gradle from
gradle.org instead of the mirror.

The same build by hand:

```bash
# APK with the JS bundled in (no dev server needed) → dist/MobileLLM-Beta-release.apk
docker build --target apk --output type=local,dest=./dist .

# Dev-client APK (loads JS from Metro, hot reload) → dist/MobileLLM-Beta-debug.apk
docker build --target apk --build-arg VARIANT=debug --output type=local,dest=./dist .
```

If downloading Gradle stalls (GitHub's CDN is slow on some networks), add
`--build-arg GRADLE_DIST_BASE=https://mirrors.cloud.tencent.com/gradle`.
The download is checked against Gradle's official SHA-256 either way.

### Docker disk use

A build needs the Android SDK, NDK, two JDKs and Gradle's dependencies, so
Docker's disk grows fast if nothing keeps it in check. On Windows, Docker's
disk is one file (`docker_data.vhdx`) that **grows but never shrinks on its
own**, and a full host drive stops the build mid-way with no clear error (the
engine hangs; Docker's VM log shows `I/O error` on its data disk).

What the Dockerfile does to keep it small:

| Measure | Effect |
|---|---|
| One NDK (27.1, React Native's) for every native module: `plugins/with-android-build.js` sets it for modules that name none (such as `expo-sqlite`), and `react-native-litert-lm` is patched to use it | Toolchain ~3 GB instead of ~5 GB |
| Gradle may not download SDK parts itself (`android.builder.sdkDownload=false`). If a module needs one, the build stops and names it: add it to the toolchain or fix the module's version | Before: a second NDK and Build-Tools, 2.3 GB in every build |
| The Gradle build folders are deleted in the same step that creates them, after the APK is copied out | A build leaves almost nothing behind (before: ~4.7 GB per build) |
| The Gradle and npm caches are cache mounts, kept between builds | Rebuilds take ~5 min instead of downloading everything again |
| docker-compose uses a small `devtools` image (Node + platform-tools) | ~0.3 GB instead of the ~6 GB build toolchain |

Housekeeping, when Docker gets big. **The build cache is shared by every project
on the computer**, so a general `docker builder prune -a` also deletes the other
projects' layers. Look first, then delete single records:

```bash
docker system df                                # what Docker is using
docker buildx du --verbose                      # every cache record: ID, size, command, last use
docker buildx du --filter id=<ID>               # check that the filter matches only that record
docker buildx prune -a -f --filter id=<ID>      # delete it
```

Delete the newest layer of an old build first, then the ones it was built on
(`Parents` in the verbose list). Keep the `exec.cachemount` records: they are the
Gradle and npm caches, and without them the next build downloads everything again.

Pruning frees space *inside* the disk file only. To give it back to Windows,
quit Docker Desktop, then in an **administrator** PowerShell:

```powershell
wsl --shutdown
Optimize-VHD -Path "<Docker disk folder>\docker_data.vhdx" -Mode Full
```

(The disk folder is shown in Docker Desktop → Settings → Resources → Advanced.
Without Hyper-V's `Optimize-VHD`, use `diskpart`: `select vdisk file="…"`,
`attach vdisk readonly`, `compact vdisk`, `detach vdisk`.)

### Docker stuck on "starting"

If the build waits at "Starting Docker Desktop..." for more than a minute or two,
Docker's Linux VM may be left over from a session that was killed. Quit Docker
Desktop, then run this and start Docker Desktop again (images and caches are kept):

```powershell
wsl --terminate docker-desktop
```

Start Docker Desktop yourself before building: if the build script starts it,
killing the build can kill Docker too.

### Install on a phone over Wi-Fi

Phone: Developer options → Wireless debugging → *Pair device with pairing code*.

```bash
docker compose up -d adb            # builds the small devtools image the first time
docker compose exec adb adb pair <phone-ip>:<pairing-port> <code>
docker compose exec adb adb connect <phone-ip>:<debug-port>
docker compose exec adb adb install -r /app/dist/MobileLLM-Beta-release.apk
docker compose exec adb adb logcat -s ReactNativeJS   # app logs, incl. [perf] lines
```

For the debug APK, also run Metro: `docker compose up -d metro`, then
`docker compose exec adb adb reverse tcp:8081 tcp:8081`.

Models run only on real ARM phones; x86 emulators can show the UI but can't load a model.

### Share a model with other apps

Models tab → Share a model. Other apps use the address and key shown there like OpenAI's:

```bash
adb forward tcp:8642 tcp:8642      # to try it from a computer over USB
curl http://127.0.0.1:8642/v1/chat/completions -H "Authorization: Bearer <key>" \
  -H "Content-Type: application/json" \
  -d '{"messages": [{"role": "user", "content": "Hello"}], "stream": true}'
```

`GET /v1/models` and `POST /v1/chat/completions` are there, for text only. Other devices can connect
only if "Allow devices on the same Wi-Fi" is on too.

### Checks

```bash
npm test          # unit tests (Jest; SQL runs on Node's built-in sqlite)
npm run typecheck
npm run lint
```

## How the code is organised

```
src/
  app/                    screens (expo-router)
    _layout.tsx           boot: open DB, reconcile model files, load library
    (tabs)/index.tsx      My Chats: "start a new chat" box + model picker, then past chats
    (tabs)/characters.tsx Characters, and the way to My personas
    (tabs)/models.tsx     Models: installed (load/unload/delete), catalog download, import
    chat/[id].tsx         a conversation
    chat-settings/[id].tsx  everything about one chat: who, where, model, memory, lorebooks, settings
    start/[id].tsx        start a chat with a character
    character/[id].tsx    create, edit or export a character or persona
    texts/[kind].tsx      scenarios, prompts or system prompts; text/[kind]/[id].tsx edits one
    lorebooks.tsx         lorebooks; lorebook/[id].tsx edits one
    api-model/[id].tsx    connect a cloud or network model
    welcome.tsx           first-run guide
    personas.tsx          My personas
    settings.tsx          appearance, chat defaults, chat memory, app lock, privacy
    server.tsx            share a model with other apps
    backup.tsx            make or restore a backup
  engine/
    types.ts              LLMEngine interface: the only thing the app knows about inference
    litert.ts             LiteRT-LM implementation (backend choice, CPU fallback, error messages)
    api.ts                OpenAI-style APIs, and RoutingEngine, which picks the engine for a model
    mock.ts               test implementation
    manager.ts            the one engine: queue (one load/generation at a time), context tracking
    server.ts             answers other apps' requests: the OpenAI-style API
  chat/
    generate.ts           generate() + respond / answer / regenerate / continueReply / retry, and summarise()
    memory.ts             context window size, and which messages fit in it
    persona.ts            fills in the system prompt template
    lore.ts               which lorebook entries the model sees
    markup.ts             message formatting
    settings.ts           temperature, top-k, top-p, reply length, presets
  db/                     encrypted SQLite (SQLCipher): schema + migrations; repo.ts and roleplay.ts hold all SQL,
                          backup.ts copies it to and from a backup file
  formats/                character cards, lorebooks, PNG text, ZIP, HTML and exported chats, without files or database
  characters/             pictures, and import/export (transfer.ts)
  files.ts                the system's file pickers
  backup.ts               making and restoring a backup: files, pictures, refreshing the app
  models/                 catalog, compatibility + storage rules, download/import/delete
  state/                  zustand stores: engine status, library (chats/models), open chat, theme, app lock, sharing a
                          model; awake.ts keeps the screen on and the app running during a reply; lists.ts sorts and filters
  hooks/                  what the lists share: search and sort, selecting, importing, the Back button
  components/             ChatArea, Chatbubble, MessageBody (text or HTML), ChatBox, pickers, Lists (search bar, selection
                          bar, jump to top), Sheets (pop-ups), ui (buttons, fields, banners)
  types/ChatTypes.ts      domain types
modules/background-work/  Android foreground service (a local Expo module, Kotlin)
modules/phone/            hides the preview in recent apps, and saves big files (the same, Kotlin)
modules/html-view/        the locked-down viewer for HTML (the same, Kotlin)
modules/api-server/       the small web server behind "Share a model" (the same, Kotlin)
__tests__/                unit tests; screens.test.tsx renders every screen with a mock model
```

### Key ideas

- **Swappable engine (NFR #41).** UI, chat logic and DB only see `LLMEngine`.
  `engine/litert.ts` runs models on the phone and `engine/api.ts` talks to a server.
  A llama.cpp engine would be one more class.
- **One `generate()` (Generate.jpg).** Every action builds three things (the
  history the model sees, the prompt, the message to write into) and calls the
  same function. Continue sends a "carry on" instruction and appends to the message.
- **Context replay only when needed.** `EngineManager` remembers which
  conversation the engine holds. Switching chats, regenerating or stopping
  re-seeds it from SQLite (`resetConversation`). Otherwise it just sends the new message.
- **Chats longer than the model's memory.** `fitHistory()` leaves out the oldest
  messages. The cut moves rarely and in big steps, so most replies don't make the
  engine re-read the chat. Token counts are estimates; if the engine still says
  the window is full, the reply is retried with less.
- **Turns have a position.** Ids are made from the clock, and a clock can be set back.
- **A backup is the same database.** It is made by the same migrations, so a backup from an
  older version is brought up to date like the app itself. A restore is one transaction: all or nothing.
- **The system prompt is a template.** `{{character}}`, `{{scenario}}`, `{{lorebook}}`,
  `{{persona}}`, `{{summary}}`, `{{pinned}}` and `{{instructions}}` are filled in before
  each reply. Parts a template leaves out are added at the end.
- **Summaries replace, but don't delete.** The model reads the summary instead of the
  turns up to `chats.summary_position`; the user still sees all of them.
- **Stopping is immediate.** Each reply has an `AbortController`. Aborting returns
  control at once; the engine winds down behind it, and the next request queues.
- **Data model (ER diagram).** `chats 1─* turns 1─* messages`. A turn's
  `active_message_id` is the version shown (`< i/n >`). IDs are UUIDv7, so
  `ORDER BY id` is chronological. Replies that were mid-generation when the app
  died become `stopped` on the next start.
- **State outside the page (Truns Updates.jpg).** `state/chat.ts` holds the open
  chat. ChatArea subscribes to turns, ChatBox to `busy`, and only the streaming
  bubble subscribes to the token stream (flushed every 50 ms).
- **Honest expectations (charter risk).** `models/compatibility.ts` rates each
  model against the phone's RAM (Optimal / Good / Poor / Unsupported) and
  checks storage before downloading. Unsupported models can't be downloaded.
- **Integrity.** Catalog downloads are SHA-256 verified and resume after
  interruptions. Imports are inspected and rejected unless they are a chat model.
- **HTML is somebody else's.** It is shown in a WebView with scripts, files and storage off, and with
  no internet until the user taps for pictures. While a reply is being written it is plain text.
- **The API server trusts nobody.** The key is checked before the body of a request is read, only this phone (or,
  if allowed, the local network) may connect, websites can't use it, and it can't reach the database.
- **Privacy.** Logs carry timings only (`[perf] ttft_ms=… tps=…`), never chat text.

## Not built yet

Image and voice input, background downloads, live performance figures, mascot, ads and
payments, the web app and the iOS build. The
[PRD](../Project_Docs/Beta/PRD.xlsx) has the status of every story.
