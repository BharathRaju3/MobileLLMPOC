/** Making and restoring a backup as the app does it, with folders on the PC for the phone's storage. */
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeBackup, restoreBackup } from '@/backup';
import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import { migrate } from '@/db/schema';
import { useChat } from '@/state/chat';
import { useEngine } from '@/state/engine';
import { useLibrary } from '@/state/library';

import { fileDb } from './helpers/memoryDb';

const mockPhone = { folder: '', db: undefined as Db | undefined, password: '', failSaving: false, open: (path: string) => fileDb(path) };
jest.mock('@/db', () => ({
  getDb: async () => mockPhone.db,
  backupFile: () => {
    const path = `${mockPhone.folder}/backup.db`;
    return { path, uri: path, remove: async () => jest.requireActual('node:fs').rmSync(path, { force: true }) };
  },
  withBackup: async (password: string, prepare: (db: Db) => Promise<unknown>, task: (db: Db, p: unknown) => Promise<unknown>) => {
    // The password stands in for the encryption: the first one used is the file's.
    if (mockPhone.password && mockPhone.password !== password) return null;
    mockPhone.password = password;
    const { db, close } = mockPhone.open(`${mockPhone.folder}/backup.db`);
    try {
      const prepared = await prepare(db);
      await db.execAsync(`ATTACH DATABASE '${mockPhone.folder}/phone.db' AS phone`);
      return await task(db, prepared);
    } finally {
      close();
    }
  },
}));
jest.mock('@/files', () => ({
  pickCopy: jest.fn(),
  saveCopy: jest.fn(async (name: string, path: string) => {
    if (mockPhone.failSaving) throw new Error('The folder is full.');
    jest.requireActual('node:fs').copyFileSync(path, `${mockPhone.folder}/${name}`);
    return true;
  }),
}));
jest.mock('expo-file-system/legacy', () => ({
  moveAsync: async ({ from, to }: { from: string; to: string }) => jest.requireActual('node:fs').renameSync(from, to),
  deleteAsync: async (path: string) => jest.requireActual('node:fs').rmSync(path, { force: true }),
}));
jest.mock('@/characters/avatar', () => {
  const real = jest.requireActual('node:fs');
  let n = 0;
  return {
    readAvatar: async (uri: string) => real.readFileSync(uri, 'base64'),
    writeAvatar: async (base64: string) => {
      const uri = `${mockPhone.folder}/avatars/new${n++}.jpg`;
      real.writeFileSync(uri, base64, 'base64');
      return uri;
    },
    deleteAvatar: async (uri: string | null) => uri && real.rmSync(uri, { force: true }),
  };
});
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
jest.mock('@/state/engine', () => {
  const { EngineManager, INITIAL_ENGINE_STATE } = jest.requireActual('@/engine/manager');
  const { MockEngine } = jest.requireActual('@/engine/mock');
  return { useEngine: jest.requireActual('zustand').create(() => INITIAL_ENGINE_STATE), engine: new EngineManager(new MockEngine()) };
});

const avatars = () => fs.readdirSync(`${mockPhone.folder}/avatars`);
const saved = () => fs.readdirSync(mockPhone.folder).filter((f) => f.endsWith('.mobilellm'));
let closePhone: () => void;

beforeEach(async () => {
  mockPhone.folder = fs.mkdtempSync(join(tmpdir(), 'mobilellm-')).replace(/\\/g, '/');
  fs.mkdirSync(`${mockPhone.folder}/avatars`);
  Object.assign(mockPhone, { password: '', failSaving: false });
  const { db, close } = fileDb(`${mockPhone.folder}/phone.db`);
  mockPhone.db = db;
  closePhone = close;
  await migrate(db);
  fs.writeFileSync(`${mockPhone.folder}/avatars/mira.jpg`, 'picture of Mira');
  const mira = await repo.createCharacter(db, { kind: 'assistant', name: 'Mira', avatarUri: `${mockPhone.folder}/avatars/mira.jpg` });
  await repo.createCharacter(db, { kind: 'assistant', name: 'Lost picture', avatarUri: `${mockPhone.folder}/avatars/gone.jpg` });
  await repo.createChat(db, { modelId: null, title: 'Voyage', partnerId: mira.id });
  await useLibrary.getState().refresh();
});
afterEach(() => {
  closePhone();
  fs.rmSync(mockPhone.folder, { recursive: true, force: true });
});

it('restores chats and pictures, and leaves no file behind', async () => {
  expect(await makeBackup('correct horse')).toBe(true);
  expect(saved()).toEqual([expect.stringMatching(/^MobileLLM backup \d{4}-\d\d-\d\d\.mobilellm$/)]);
  expect(fs.existsSync(`${mockPhone.folder}/backup.db`)).toBe(false);

  const [chat] = await repo.listChats(mockPhone.db!);
  await useLibrary.getState().deleteChats([chat.id]);
  const later = await repo.createChat(mockPhone.db!, { modelId: null, title: 'Later' });
  await useChat.getState().open(later.id);

  const picked = `${mockPhone.folder}/picked`;
  fs.copyFileSync(`${mockPhone.folder}/${saved()[0]}`, picked);
  expect(await restoreBackup(picked, 'correct horse')).toEqual({ chats: 1, characters: 2 });
  const library = useLibrary.getState();
  expect(library.chats.map((c) => c.title)).toEqual(['Voyage']);
  expect(useChat.getState().chat).toBeNull(); // the chat on screen is gone
  const mira = library.characters.find((c) => c.name === 'Mira')!;
  expect(fs.readFileSync(mira.avatarUri!, 'utf8')).toBe('picture of Mira');
  expect(avatars()).toHaveLength(1); // the old one was removed
  expect(library.characters.find((c) => c.name === 'Lost picture')!.avatarUri).toBeNull();
  expect(fs.existsSync(picked)).toBe(false);
  expect(fs.existsSync(`${mockPhone.folder}/backup.db`)).toBe(false);
});

it('a wrong password changes nothing, and can be tried again', async () => {
  await makeBackup('correct horse');
  const picked = `${mockPhone.folder}/${saved()[0]}`;
  await expect(restoreBackup(picked, 'wrong horse')).rejects.toThrow("doesn't open this file");
  expect(avatars()).toEqual(['mira.jpg']);
  expect(await restoreBackup(picked, 'correct horse')).toMatchObject({ chats: 1 });
});

it('a restore that fails keeps the pictures there are and removes the new ones', async () => {
  await makeBackup('correct horse');
  const picked = `${mockPhone.folder}/${saved()[0]}`;
  const { db, close } = fileDb(picked);
  await db.execAsync("PRAGMA foreign_keys = OFF; UPDATE chat_members SET character_id = 'nobody';");
  close();
  await expect(restoreBackup(picked, 'correct horse')).rejects.toThrow('FOREIGN KEY');
  expect(avatars()).toEqual(['mira.jpg']);
  expect((await repo.listChats(mockPhone.db!)).map((c) => c.title)).toEqual(['Voyage']);
});

it('cleans up when saving fails, and waits for a reply being written', async () => {
  mockPhone.failSaving = true;
  await expect(makeBackup('correct horse')).rejects.toThrow('full');
  expect(fs.existsSync(`${mockPhone.folder}/backup.db`)).toBe(false);
  useEngine.setState({ generating: true });
  await expect(makeBackup('correct horse')).rejects.toThrow('being written');
  useEngine.setState({ generating: false });
  mockPhone.failSaving = false;
  expect(await makeBackup('correct horse')).toBe(true);
});
