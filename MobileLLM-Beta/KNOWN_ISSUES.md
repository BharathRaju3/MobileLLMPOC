# Known issues

## Not tried on a phone yet

Everything under "Roleplay", "Cloud and network models" and "Chats" in the
[README](README.md#new-since-the-alpha) was built after the last phone test.
Automated tests cover the logic and render every screen, but not how it looks,
Android's file pickers, the keyboard, or a real API service.

Tried since, on the POCO F7: importing characters (one from SillyTavern, and the
V3 picture in `Imports`) and a SillyTavern lorebook, refusing
bad files, and exporting a character as a picture. All worked.

Tested on 12 December, and worked: backup and restore, the app lock, hiding chats in
the recent apps, a reply going on behind the lock screen, text formatting, branch
links, opening on the last chat, card reminders, and the upgrade to database version 6.

Still to try: secondary keywords, the model name on replies, and two changes made after
that test:

- A line like "* She sighs.*" was shown as a list item with a `*` at the end. It is now
  shown as an action. Found by trying such lines in the code, not from the message that
  showed it, so check that message again. A star that has no partner is still shown: the
  app never leaves out what the model wrote.
- Opening on the last chat is now off until it is turned on in Settings.

The newest features have never run on a phone. Look at these first, because tests can't show them:

- HTML messages and creator notes: their height, scrolling past them, tapping links and pictures.
- Swiping a message to reply, next to scrolling and selecting text.
- Moving and resizing the floating picture, and how the chat's title bar fits.
- Jumping to an old message from a quote or a search result in a long chat.
- Saving a PDF and a ZIP, and importing that ZIP.
- Share a model: from another app on the phone, over Wi-Fi, and with the screen off.
- The upgrade to database version 7, with real chats.

Three fixes for things seen in that test also still need a look on the phone:

- A gap stayed under the message box after the keyboard closed.
- Stop took about a second while the model was reading the chat.
- Replies longer than 1,024 tokens were cut without notice. They now say so and offer Continue.

## Replies in the background

Fixed in the beta. On a POCO F7 (Android 16, HyperOS 3), a reply went on with the
screen off for 34 seconds and behind the home screen. Not tested: several
minutes with the screen off, really unplugged, or with a heavy app in front.

Swiping the app away from the recent apps still ends a reply; the chat says so
while it writes. If a reply stops otherwise, run
`adb logcat -s ReactNativeJS HybridLiteRTLM BackgroundWork` and look for
`stopped=true` or an error. HyperOS may also need the app's battery saver set to
"No restrictions".

## Choosing a bigger chat memory than the phone can hold

The app steps down to a smaller size when the library's estimate says it won't
fit. That estimate is rough. 16K works on a POCO F7; 32K is untested.

## Models on the local network use plain http

LM Studio and Ollama don't offer https, so the app allows http. It does so only
for private addresses (`normalizeBaseUrl` in `src/engine/api.ts`); anything on
the internet must use https. Someone on the same network could read those chats.

## Sharing a model with other apps

- Over Wi-Fi nothing is encrypted, so someone on that network could read the requests and the key.
  The app says so before it is allowed. On the phone itself nothing leaves it.
- One request is answered at a time, and they wait for a chat's reply (and the other way round).
- With the screen off, Android may slow it down or stop it. Closing the app ends it, and it doesn't
  start again by itself.

## Pictures chosen before this build look blurry when enlarged

They were saved at 256 px, new ones at 640 px. Choose the picture again to get the sharper one.

## Exported chats can't be imported

Text and PDF are for reading. To move chats to another phone, use Backup and restore.

## Setting the phone's clock back

Fixed for messages with database version 6: turns have a `position` number.
Versions of one reply ("2/3") are still sorted by id, so after a clock was set
back, a new version can show up before an older one. Nothing is lost.

## What the app lock is for

It stops someone who holds the unlocked phone. If the phone's own screen lock is
removed, which takes its PIN, the app opens without asking. With "At once", the
app also locks after choosing a file or picture, because that is another app.

## A character's reminder takes chat memory

It goes to the model after every new message, and a model on the phone keeps the
ones from earlier messages until it reads the chat again. A reminder over 5% of the
chat memory is put in the system prompt instead, where it counts once.

## "MobileLLM couldn't open its storage" in the test build of 11 December

Seen once on the POCO F7, on the first start after the update, which happened
while the phone was locked; 29 cold starts after it were fine. expo-sqlite lost a
statement object before its SQL ran (`SharedObject ... doesn't contain valid id`).
Why is not known. The chats are fine: close the app and open it again.

In that build, the same glitch one step earlier would look like a lost key and
offer "Erase and start over". Don't tap it. In newer builds such a query
is tried again, and the glitch never leads to that offer.

## Parts of character cards and lorebooks the chat doesn't use yet

Kept for export, but not used.

- Scripts in HTML never run, so cards that need them (buttons, games) only show their text and styling.
- Regular expressions as keywords, nicknames and lorebook decorators (V3).
