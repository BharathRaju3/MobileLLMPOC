/**
 * App lock: the phone's own fingerprint, face or PIN before anything is shown,
 * when the app opens and when it comes back after a while. It covers the
 * screens; the app goes on underneath, so a reply is still written.
 *
 * It keeps out someone holding the unlocked phone. The data itself is
 * protected by the encrypted database (src/db/index.ts).
 */
import { requireOptionalNativeModule } from 'expo';
import { authenticateAsync, getEnrolledLevelAsync, SecurityLevel } from 'expo-local-authentication';
import { AppState, Keyboard } from 'react-native';
import { create } from 'zustand';

import { getDb } from '@/db';
import * as repo from '@/db/repo';

/** Seconds away before the app locks. */
export const LOCK_TIMES = [0, 60, 300, 900] as const;
export type LockTime = (typeof LOCK_TIMES)[number];

interface LockState {
  /** Null: no lock. */
  after: LockTime | null;
  /** Show an empty preview in the recent apps. */
  hideInRecents: boolean;
  /** covered: the app is in the background, and may have to lock when it returns. */
  status: 'open' | 'covered' | 'locked';
  load: () => Promise<void>;
  unlock: () => Promise<void>;
  /** Asks for the fingerprint or PIN first. Throws, with a message for the user, if the phone has none. */
  setAfter: (after: LockTime | null) => Promise<void>;
  setHideInRecents: (hide: boolean) => Promise<void>;
}

/** modules/phone: Android only. */
const phone = requireOptionalNativeModule<{ hideInRecents(hide: boolean): Promise<void> }>('Phone');

const applyHiding = (hide: boolean) =>
  void phone?.hideInRecents(hide).catch((e) => console.warn('[lock] recents', e instanceof Error ? e.message : e));

/** The system's own screen is in front: that isn't leaving the app. */
let asking = false;

async function confirmOwner(promptMessage: string): Promise<boolean> {
  if (asking) return false;
  asking = true;
  try {
    return (await authenticateAsync({ promptMessage, requireConfirmation: false })).success;
  } finally {
    asking = false;
  }
}

const phoneHasLock = async () => (await getEnrolledLevelAsync()) !== SecurityLevel.NONE;

export const useLock = create<LockState>((set, get) => ({
  after: null,
  hideInRecents: false,
  status: 'open',

  load: async () => {
    const db = await getDb();
    const saved = await repo.getPref(db, repo.PREF_APP_LOCK);
    const after = saved === null ? null : (LOCK_TIMES.find((t) => String(t) === saved) ?? 0);
    const hideInRecents = (await repo.getPref(db, repo.PREF_HIDE_IN_RECENTS)) !== null;
    set({ after, hideInRecents, status: after === null ? 'open' : 'locked' });
    applyHiding(hideInRecents);
  },

  unlock: async () => {
    if (get().status !== 'locked') return;
    // Removing the phone's screen lock takes its PIN, so whoever did that may come in.
    if (!(await phoneHasLock()) || (await confirmOwner('Unlock MobileLLM'))) set({ status: 'open' });
  },

  setAfter: async (after) => {
    if (after === get().after) return;
    const secure = await phoneHasLock();
    if (!secure && after !== null) {
      throw new Error("Your phone has no screen lock. Set a PIN, pattern or fingerprint in the phone's settings first.");
    }
    if (secure && !(await confirmOwner(after === null ? 'Turn off the app lock' : 'Confirm it is you'))) return;
    const first = get().after === null;
    await repo.setPref(await getDb(), repo.PREF_APP_LOCK, after === null ? null : String(after));
    set({ after });
    // A lock is worth little while the recent apps still show the chat.
    if (first && after !== null) await get().setHideInRecents(true);
  },

  setHideInRecents: async (hide) => {
    await repo.setPref(await getDb(), repo.PREF_HIDE_IN_RECENTS, hide ? '1' : null);
    set({ hideInRecents: hide });
    applyHiding(hide);
  },
}));

/** Follow the app into the background and back. Returns a function that stops it. */
export function watchLock(): () => void {
  let leftAt = 0;
  const subscription = AppState.addEventListener('change', (state) => {
    const { after, status, hideInRecents } = useLock.getState();
    if (state === 'active') {
      applyHiding(hideInRecents); // Android may have made a new window
      if (status !== 'covered') return;
      const away = Date.now() - leftAt;
      // A clock that was set back proves nothing.
      const locked = after !== null && (away < 0 || away >= after * 1000);
      if (locked) Keyboard.dismiss();
      useLock.setState({ status: locked ? 'locked' : 'open' });
    } else if (after !== null && status === 'open' && !asking) {
      leftAt = Date.now();
      useLock.setState({ status: 'covered' });
    }
  });
  return () => subscription.remove();
}
