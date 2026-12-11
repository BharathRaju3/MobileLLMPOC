# MobileLLM Beta

> V2 of the app. It builds on the alpha in [`../MobileLLM-Alpha`](../MobileLLM-Alpha), which stays
> unchanged as a reference. The beta installs as its own app
> (`com.anonymous.MobileLLM.beta`), so both can be on a phone at once. Chats don't carry over.

Run LLMs entirely on your phone. Expo (SDK 55, React Native 0.83) app with
on-device inference by [LiteRT-LM](https://github.com/google-ai-edge/LiteRT-LM)
through [`react-native-litert-lm`](https://www.npmjs.com/package/react-native-litert-lm).
Roleplay is the core feature. Current state: **Android beta, in progress** (arm64, Android 12+).
Requirements live in [`../Project_Docs/Beta`](../Project_Docs/Beta).

## New since the alpha

- **Stop works at every stage**: while a model loads, while it reads the chat, and
  after leaving the chat and coming back. After a second without new text, the
  chat offers "Taking long? Abort".
- **Chat memory** (Settings): 4K to 32K tokens, or Auto for the phone. A chat that
  outgrows it keeps going without its oldest messages, instead of failing.
- **Longer characters**: definitions up to 12,000 characters, with their memory cost shown.
- **Replies in the background**: a foreground service keeps a reply going with the
  screen off. Not yet tested on a phone; see [KNOWN_ISSUES.md](KNOWN_ISSUES.md).
- **No lost text**: a "Continue" that fails keeps what was already written.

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
| One NDK (27.1, React Native's) for every native module; `react-native-litert-lm` is patched to use the app's `ndkVersion` instead of its own default | Toolchain ~3 GB instead of ~5 GB |
| The Gradle build folders are deleted in the same step that creates them, after the APK is copied out | A build leaves almost nothing behind (before: ~4.7 GB per build) |
| The Gradle and npm caches are cache mounts, kept between builds | Rebuilds take ~5 min instead of downloading everything again |
| docker-compose uses a small `devtools` image (Node + platform-tools) | ~0.3 GB instead of the ~6 GB build toolchain |

Housekeeping, when Docker gets big:

```bash
docker system df                                        # what Docker is using
docker builder prune -f --filter "type!=exec.cachemount" # old layers; keeps the Gradle/npm caches
docker builder prune -f --filter "type=exec.cachemount"  # also the Gradle/npm caches (next build is slow)
```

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
    chat-settings/[id].tsx  one chat's character, persona, colour, instructions and settings
    character/[id].tsx    create or edit a character or persona
    personas.tsx          My personas
    settings.tsx          appearance, chat defaults, chat memory, privacy
  engine/
    types.ts              LLMEngine interface: the only thing the app knows about inference
    litert.ts             LiteRT-LM implementation (backend choice, CPU fallback, error messages)
    mock.ts               test implementation
    manager.ts            the one engine: queue (one load/generation at a time), context tracking
  chat/
    generate.ts           generate() + respond / regenerate / continueReply / retry
    memory.ts             context window size, and which messages fit in it
    persona.ts            character + persona + instructions → system prompt
    settings.ts           temperature, top-k, top-p, reply length, presets
  db/                     encrypted SQLite (SQLCipher): schema + migrations, repo.ts holds all SQL
  models/                 catalog, compatibility + storage rules, download/import/delete
  state/                  zustand stores: engine status, library (chats/models), open chat, theme; awake.ts keeps
                          the screen on and the app running during a reply
  components/             ChatArea, Chatbubble, ChatBox, ModelPicker, ui (buttons, banners)
  types/ChatTypes.ts      domain types
modules/background-work/  Android foreground service (a local Expo module, Kotlin)
__tests__/                unit tests
```

### Key ideas

- **Swappable engine (NFR #41).** UI, chat logic and DB only see `LLMEngine`.
  A llama.cpp or cloud engine means writing one class like `engine/litert.ts`.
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
- **Privacy.** Logs carry timings only (`[perf] ttft_ms=… tps=…`), never chat text.

## Not built yet

Chat summaries, pinned memories, character import and export, scenarios, lorebooks,
custom system prompts, message editing, branching, cloud and API models, prompt
templates, onboarding, mascot, search, PDF export, markdown, image and voice input,
background downloads, ads and payments, the web app and the iOS build. The
[PRD](../Project_Docs/Beta/PRD.xlsx) has the status of every story.
