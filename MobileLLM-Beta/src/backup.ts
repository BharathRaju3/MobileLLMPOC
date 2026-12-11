/** Making and restoring backups: the files, the pictures and what the app does around src/db/backup.ts. */
import { deleteAsync, moveAsync } from 'expo-file-system/legacy';

import { deleteAvatar, readAvatar, writeAvatar } from '@/characters/avatar';
import { backupFile, getDb, withBackup } from '@/db';
import { BackupError, checkBackup, copyIn, copyOut, readPictures, type BackupContents, type Picture } from '@/db/backup';
import * as repo from '@/db/repo';
import { migrate } from '@/db/schema';
import { pickCopy, saveCopy } from '@/files';
import { useAppearance } from '@/state/appearance';
import { keepScreenOn } from '@/state/awake';
import { useChat } from '@/state/chat';
import { useEngine } from '@/state/engine';
import { useLibrary } from '@/state/library';

export const MIN_PASSWORD = 8;

/** One at a time, and the file is always cleaned up. */
let working = false;
async function alone<T>(task: () => Promise<T>): Promise<T> {
  if (working) throw new BackupError('A backup is already being made or restored.');
  if (useEngine.getState().generating) throw new BackupError('A reply is being written. Wait for it, or stop it, and try again.');
  working = true;
  const release = keepScreenOn('backup');
  try {
    await backupFile().remove(); // left from a run that was cut off
    return await task();
  } finally {
    await backupFile().remove().catch((e) => console.warn('[backup] cleaning up failed', e));
    release();
    working = false;
  }
}

const today = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};

/** Resolves to false when the user cancels choosing a folder. */
export const makeBackup = (password: string): Promise<boolean> =>
  alone(async () => {
    const pictures: Picture[] = [];
    for (const c of await repo.listCharacters(await getDb())) {
      const base64 = c.avatarUri ? await readAvatar(c.avatarUri).catch(() => null) : null; // a lost picture is no reason to have no backup
      if (base64) pictures.push({ characterId: c.id, base64 });
    }
    await withBackup(password, migrate, (db) => copyIn(db, pictures));
    // Opened again from the file, as a restore would: better to find out now.
    const contents = await withBackup(password, checkBackup, async (_, found) => found);
    if (contents?.chats !== (await repo.listChats(await getDb())).length) throw new Error("The backup didn't pass its check. Try again.");
    return saveCopy(`MobileLLM backup ${today()}.mobilellm`, backupFile().path);
  });

/** Let the user pick a backup. Resolves to null when they cancel; discard it when done. */
export const pickBackup = pickCopy;
export const discardBackup = (uri: string) => deleteAsync(uri, { idempotent: true }).catch(() => {});

/** Replace everything in the app with the backup. If anything fails, nothing has changed. */
export const restoreBackup = (uri: string, password: string): Promise<BackupContents> =>
  alone(async () => {
    const before = (await repo.listCharacters(await getDb())).map((c) => c.avatarUri);
    const avatars = new Map<string, string>();
    let restored = false;
    // Moved, not copied: a long backup needs no second lot of space. Back again for another try at the password.
    await moveAsync({ from: uri, to: backupFile().uri });
    try {
      const contents = await withBackup(password, checkBackup, async (db, found) => {
        for (const p of await readPictures(db)) avatars.set(p.characterId, await writeAvatar(p.base64));
        await copyOut(db, avatars);
        return found;
      });
      if (!contents) throw new BackupError("That password doesn't open this file. Check the password, and that the file is a MobileLLM backup.");
      restored = true;
      for (const old of before) await deleteAvatar(old).catch(() => {});
      useChat.getState().close();
      await useAppearance.getState().load();
      await useLibrary.getState().finishOnboarding();
      await useLibrary.getState().refresh();
      return contents;
    } finally {
      if (!restored) {
        for (const unused of avatars.values()) await deleteAvatar(unused).catch(() => {});
        await moveAsync({ from: backupFile().uri, to: uri }).catch(() => {});
      }
    }
  });
