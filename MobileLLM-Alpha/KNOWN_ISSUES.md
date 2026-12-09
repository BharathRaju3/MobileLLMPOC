# Known issues

Found while testing on a POCO F7 (HyperOS, Android 15). Not fixed yet.

## Generation stops when the screen sleeps or a pop-up appears

**Seen:** while a reply is being written, it stops if the screen turns off or
something covers the app (a notification pop-up, a system dialog).

**Expected:** the reply keeps going, or at least resumes cleanly.

**Notes for whoever fixes it:**
- `useChat.run()` keeps the screen awake only while generating
  (`expo-keep-awake`), which should prevent screen sleep caused by the
  timeout; check whether the keep-awake actually takes effect on HyperOS.
- When the app is paused (screen off, overlays that take focus), Android and
  HyperOS's battery saver may throttle or freeze the process. Long
  generations would need a foreground service to survive this.
- Check whether the GPU backend reacts differently from the CPU one to the
  app being paused.
- Reproduce with `adb logcat -s ReactNativeJS HybridLiteRTLM` running, and
  look for `stopped=true` or an error right after the screen turns off.
