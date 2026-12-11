# Known issues

## To verify on a phone: replies with the screen off or a pop-up in front

**Seen in the alpha** (POCO F7, HyperOS, Android 15): a reply stopped when the
screen turned off or something covered the app.

**Changed in the beta:** `modules/background-work` runs a foreground service with
a wake lock while a reply is written, so Android shouldn't freeze the app.
The cause was never confirmed on the phone, so this needs a test:

1. Ask for a long reply, turn the screen off for 30 seconds, and turn it on again.
2. Ask for another, and pull down the notifications or open another app.

If a reply still stops, run `adb logcat -s ReactNativeJS HybridLiteRTLM BackgroundWork`
and look for `stopped=true` or an error. HyperOS may also need the app's battery
saver set to "No restrictions".

## Choosing a bigger chat memory than the phone can hold

The app steps down to a smaller size when the library's estimate says it won't
fit. That estimate is rough, so 16K and 32K need testing on real phones.
