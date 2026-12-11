/** The backup's SQL, on real files. The encryption itself is SQLCipher's, and needs a phone. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkBackup, copyIn, copyOut, readPictures, type Picture } from '@/db/backup';
import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import * as rp from '@/db/roleplay';
import { migrate, SCHEMA_VERSION } from '@/db/schema';
import { activeMessage } from '@/types/ChatTypes';

import { fileDb } from './helpers/memoryDb';

let folder: string;
let open: (() => void)[];
let files = 0;

function openFile(path: string) {
  const { db, close } = fileDb(path);
  open.push(close);
  return { db, close: () => (open.splice(open.indexOf(close), 1), close()) };
}
async function phone() {
  const path = join(folder, `phone${files++}.db`);
  const { db } = openFile(path);
  await migrate(db);
  return { db, path };
}
/** What withBackup does, without the password. */
async function withFile<P, T>(path: string, from: { path: string }, prepare: (db: Db) => Promise<P>, task: (db: Db, p: P) => Promise<T>) {
  const { db, close } = openFile(path);
  try {
    await db.execAsync('PRAGMA trusted_schema = OFF');
    const prepared = await prepare(db);
    await db.execAsync(`ATTACH DATABASE '${from.path}' AS phone KEY 'x'`);
    return await task(db, prepared);
  } finally {
    close();
  }
}
async function backUp(from: { path: string }, pictures: Picture[] = []) {
  const path = join(folder, `backup${files++}.db`);
  await withFile(path, from, migrate, (db) => copyIn(db, pictures));
  return path;
}
const restore = (path: string, to: { path: string }, avatars = new Map<string, string>()) =>
  withFile(path, to, checkBackup, async (db, found) => {
    await copyOut(db, avatars);
    return found;
  });

const dump = async (db: Db, skip: string[] = []) => {
  const tables = await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name", []);
  const out: Record<string, unknown> = {};
  for (const { name } of tables) if (!skip.includes(name)) out[name] = await db.getAllAsync(`SELECT * FROM ${name} ORDER BY 1, 2`, []);
  return out;
};

const API = { baseUrl: 'https://api.example.com/v1', model: 'big', key: 'sk-very-secret', contextTokens: 32768 };

/** A phone with something in every table. */
async function usedPhone() {
  const p = await phone();
  const { db } = p;
  const local = await repo.addModel(db, { name: 'Imported', source: 'imported', catalogId: null, filePath: '/a/x', sizeBytes: 7 });
  const cloud = await repo.saveApiModel(db, null, 'Cloud', API);
  const prompt = await rp.saveText(db, 'system_prompts', null, 'Mine', 'Be {{char}}.');
  const scenarioId = await rp.saveText(db, 'scenarios', null, 'Storm', 'A storm.');
  await rp.saveText(db, 'prompts', null, 'Recap', 'Recap this.');
  const mira = await repo.createCharacter(db, { kind: 'assistant', name: 'Mira', greeting: 'Hello.', avatarUri: 'file:///old/mira.jpg', systemPromptId: prompt });
  const book = await rp.saveLorebook(db, null, { name: 'Isles', entries: [{ name: '', keys: ['a'], content: 'b', enabled: true, always: false }] });
  await rp.linkLorebooks(db, 'character', mira.id, [book]);
  await repo.createPreset(db, 'Wild', { temperature: 2, topK: 5, topP: 0.5, length: 'short' });
  const chat = await repo.createChat(db, { modelId: local.id, partnerId: mira.id, scenarioId });
  await rp.linkLorebooks(db, 'chat', chat.id, [book]);
  const turn = await repo.addTurn(db, chat.id, 'user', 'Ahoy "there"; 日本語 🙂');
  await repo.addVariant(db, turn.id, 'complete');
  const branch = await repo.copyChat(db, chat.id, turn.id);
  await repo.setChatModel(db, branch, cloud);
  await repo.setChatSummary(db, chat.id, 'sum', 1);
  await repo.setPref(db, 'appearance', '{"mode":"dark"}');
  await repo.setPref(db, repo.PREF_APP_LOCK, '60');
  await repo.setPref(db, repo.PREF_CONTEXT, '32768');
  return { ...p, local, cloud, mira, chat, branch };
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'mobilellm-')).replace(/\\/g, '/');
  open = [];
});
afterEach(() => {
  for (const close of [...open]) close();
  rmSync(folder, { recursive: true, force: true });
});

it('brings everything back on the same phone, as it was', async () => {
  const p = await usedPhone();
  const before = await dump(p.db);
  const file = await backUp(p, [{ characterId: p.mira.id, base64: 'QUJD' }]);
  await repo.deleteChat(p.db, p.chat.id);
  await repo.deleteCharacter(p.db, p.mira.id);
  await repo.createChat(p.db, { modelId: null, title: 'Later' });
  await repo.updateCharacter(p.db, repo.BUILTIN_ASSISTANT_ID, { name: 'Changed' });
  expect(await restore(file, p, new Map([[p.mira.id, 'file:///old/mira.jpg']]))).toEqual({ chats: 2, characters: 1 });
  expect(await dump(p.db)).toEqual(before); // the API key too: it never left the phone
  expect(await p.db.getAllAsync('PRAGMA foreign_key_check', [])).toEqual([]);
});

it('holds no API key anywhere in the file, and none of the settings of this phone', async () => {
  const p = await usedPhone();
  const file = await backUp(p);
  const bytes = readFileSync(file);
  expect(bytes.includes('A storm.')).toBe(true);
  expect(bytes.includes('sk-very-secret')).toBe(false);
  expect(bytes.includes('app_lock')).toBe(false);
});

it('moves to another phone, which keeps its own models and settings', async () => {
  const old = await usedPhone();
  const file = await backUp(old, [{ characterId: old.mira.id, base64: 'QUJD' }]);
  const p = await phone();
  const same = await repo.addModel(p.db, { name: 'Imported', source: 'imported', catalogId: null, filePath: '/other/y', sizeBytes: 7 });
  const own = await repo.saveApiModel(p.db, null, 'Mine', API);
  await repo.setPref(p.db, repo.PREF_HIDE_IN_RECENTS, '1');
  await repo.createChat(p.db, { modelId: same.id, title: 'Replaced' });

  const pictures = await withFile(file, p, checkBackup, readPictures);
  expect(pictures).toEqual([{ characterId: old.mira.id, base64: 'QUJD' }]);
  await restore(file, p, new Map([[old.mira.id, 'file:///new/mira.jpg']]));

  expect((await repo.listChats(p.db)).map((c) => c.title).sort()).toEqual((await repo.listChats(old.db)).map((c) => c.title).sort());
  expect((await repo.getCharacter(p.db, old.mira.id))!.avatarUri).toBe('file:///new/mira.jpg');
  expect(activeMessage((await repo.loadTurns(p.db, old.branch))[0])!.content).toBe('Hello.');
  // The same file was imported on both phones: the chat goes on with the one here.
  expect((await repo.getChat(p.db, old.chat.id))!.modelId).toBe(same.id);
  expect((await repo.getChat(p.db, old.branch))!.modelId).toBe(old.cloud);
  const models = await repo.listModels(p.db);
  expect(models.map((m) => [m.id, m.filePath, m.api?.key])).toEqual(
    expect.arrayContaining([[same.id, '/other/y', undefined], [own, `api:${own}`, API.key], [old.cloud, `api:${old.cloud}`, '']]),
  );
  expect(models).toHaveLength(3);
  expect(await repo.getPref(p.db, repo.PREF_HIDE_IN_RECENTS)).toBe('1');
  expect(await repo.getPref(p.db, repo.PREF_APP_LOCK)).toBeNull();
  expect(await repo.getPref(p.db, repo.PREF_CONTEXT)).toBeNull();
  expect(await repo.getPref(p.db, 'appearance')).toBe('{"mode":"dark"}');
});

it('a chat whose model is not on this phone asks for another', async () => {
  const old = await usedPhone();
  const p = await phone();
  await restore(await backUp(old), p);
  expect((await repo.getChat(p.db, old.chat.id))!.modelId).toBeNull();
});

it('changes nothing when it fails half way', async () => {
  const p = await usedPhone();
  const file = await backUp(p);
  const { db, close } = openFile(file);
  await db.execAsync("PRAGMA foreign_keys = OFF; UPDATE turns SET chat_id = chat_id || 'x';");
  close();
  const before = await dump(p.db);
  await expect(restore(file, p)).rejects.toThrow('FOREIGN KEY');
  expect(await dump(p.db)).toEqual(before);
});

it('refuses other files and newer versions, and upgrades older ones without touching the phone', async () => {
  const p = await usedPhone();
  const before = await dump(p.db);
  const other = await phone();
  await expect(restore(other.path, p)).rejects.toThrow("isn't a MobileLLM backup");

  const newer = await backUp(p);
  const n = openFile(newer);
  await n.db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
  n.close();
  await expect(restore(newer, p)).rejects.toThrow('newer version');

  // It says it is old, but has no tables to upgrade.
  const empty = join(folder, 'empty.db');
  const e = openFile(empty);
  await e.db.execAsync('CREATE TABLE backup_pictures (character_id TEXT, base64 TEXT); PRAGMA user_version = 5;');
  e.close();
  await expect(restore(empty, p)).rejects.toThrow();
  expect(await dump(p.db)).toEqual(before);

  const older = join(folder, 'older.db');
  const o = openFile(older);
  await migrate(o.db, 5);
  await o.db.execAsync(`CREATE TABLE backup_pictures (character_id TEXT, base64 TEXT);
    INSERT INTO chats (id,title,created_at,updated_at) VALUES ('c','Old chat',1,1);
    INSERT INTO turns (id,chat_id,role,created_at) VALUES ('t','c','user',1);`);
  o.close();
  expect(await restore(older, p)).toEqual({ chats: 1, characters: 0 });
  expect((await repo.loadTurns(p.db, 'c'))[0].position).toBe(1);
});
