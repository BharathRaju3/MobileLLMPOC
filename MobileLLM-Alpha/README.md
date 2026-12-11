# MobileLLM Alpha

> The alpha builds on the Android POC in [`../MobileLLM`](../MobileLLM), which stays
> unchanged as a reference. The alpha installs as its own app
> (`com.anonymous.MobileLLM.alpha`), so both can be on a phone at once.

Run LLMs entirely on your phone. Expo (SDK 55, React Native 0.83) app with
on-device inference by [LiteRT-LM](https://github.com/google-ai-edge/LiteRT-LM)
through [`react-native-litert-lm`](https://www.npmjs.com/package/react-native-litert-lm).
Current state: **V1, the alpha, finished** (Android, arm64, Android 12+). Work continues in
the beta (V2). Requirements as of this version live in [`../Project_Docs/Alpha`](../Project_Docs/Alpha).

## New since the POC

- **Characters and personas**: who the model plays and who you are, with pictures.
- **Chat settings**: creativity, top-k, top-p and reply length, with presets, per chat or for the whole app.
- **Instructions for a chat** (its own system prompt).
- **Themes**: System, Light, Dark and Midnight, accent colours, and a colour per chat.
- **Encrypted storage**: SQLCipher (AES-256), with the key in the Android Keystore.
- **Mobile-data warning** before a model download.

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
`MobileLLM-Alpha-<variant>-v<version>-<date>-<commit>.apk`, with a `-latest`
copy, a `.sha256` file and the build log. `--no-mirror` downloads Gradle from
gradle.org instead of the mirror.

The same build by hand:

```bash
# APK with the JS bundled in (no dev server needed) → dist/MobileLLM-Alpha-release.apk
docker build --target apk --output type=local,dest=./dist .

# Dev-client APK (loads JS from Metro, hot reload) → dist/MobileLLM-Alpha-debug.apk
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

### Install on a phone over Wi-Fi

Phone: Developer options → Wireless debugging → *Pair device with pairing code*.

```bash
docker compose up -d adb            # builds the small devtools image the first time
docker compose exec adb adb pair <phone-ip>:<pairing-port> <code>
docker compose exec adb adb connect <phone-ip>:<debug-port>
docker compose exec adb adb install -r /app/dist/MobileLLM-Alpha-release.apk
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
    settings.tsx          appearance, chat defaults, privacy
  engine/
    types.ts              LLMEngine interface: the only thing the app knows about inference
    litert.ts             LiteRT-LM implementation (backend choice, CPU fallback, error messages)
    mock.ts               test implementation
    manager.ts            the one engine: queue (one load/generation at a time), context tracking
  chat/generate.ts        generate() + respond / regenerate / continueReply / retry
  db/                     encrypted SQLite (SQLCipher): schema + migrations, repo.ts holds all SQL
  models/                 catalog, compatibility + storage rules, download/import/delete
  state/                  zustand stores: engine status, library (chats/models), open chat
  components/             ChatArea, Chatbubble, ChatBox, ModelPicker, ui (buttons, banners)
  types/ChatTypes.ts      domain types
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

## Known bugs

Fixed in the beta, not here:

- Retry after a failed "Continue" erases the partial reply.
- Stop does nothing while the model is still loading.
- Leaving a chat mid-reply, opening another and coming back loses the Stop button.
- If Android refuses to keep the screen on, the chat stays "busy".
- A chat longer than the model's memory (4096 tokens) can't continue.

See also [KNOWN_ISSUES.md](KNOWN_ISSUES.md).

## Not in the alpha

Prompt templates, onboarding, mascot, ads/payments, branching, PDF export, markdown
rendering, auto-titling by the model (titles come from the first message), pausing a
download (LiteRT's downloader has no pause; resume works), and the iOS build.
