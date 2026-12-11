/**
 * Keeps the phone working on something the user is waiting for. Both parts are
 * a bonus: if Android refuses either, the work goes on without it, so neither
 * function here ever throws.
 */
import { requireOptionalNativeModule } from 'expo';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

interface BackgroundWork {
  start(title: string): void;
  stop(): void;
}

/** modules/background-work: Android only. */
const background = requireOptionalNativeModule<BackgroundWork>('BackgroundWork');

const warn = (what: string) => (e: unknown) => console.warn(`[awake] ${what}`, e instanceof Error ? e.message : e);

let holds = 0;
/** What the app is kept running for, oldest first. The notification shows the latest. */
let running: { title: string }[] = [];

/** Keep the screen on until the returned function is called. */
export function keepScreenOn(tag: string): () => void {
  const id = `${tag}-${++holds}`; // two at once must not release each other
  const on = activateKeepAwakeAsync(id).catch(warn('screen'));
  let released = false;
  return () => {
    if (released) return;
    released = true;
    void on.then(() => deactivateKeepAwake(id)).catch(warn('screen'));
  };
}

/** Keep the app running with the screen off or another app in front, until the returned function is called. */
export function keepRunning(title: string): () => void {
  const work = { title };
  running.push(work);
  try {
    background?.start(title);
  } catch (e) {
    warn('background')(e);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    running = running.filter((w) => w !== work);
    try {
      const left = running.at(-1);
      if (left) background?.start(left.title);
      else background?.stop();
    } catch (e) {
      warn('background')(e);
    }
  };
}
