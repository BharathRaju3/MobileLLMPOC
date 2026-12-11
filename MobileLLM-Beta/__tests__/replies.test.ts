/** Replies to one message, suggested names, deleting many, and the move to database version 7. */
import { cleanName, respond, suggestName } from '@/chat/generate';
import * as repo from '@/db/repo';
import * as rp from '@/db/roleplay';
import { migrate } from '@/db/schema';
import { EngineManager } from '@/engine/manager';
import { MockEngine } from '@/engine/mock';
import { activeMessage } from '@/types/ChatTypes';

import { memoryDb, rawMemoryDb } from './helpers/memoryDb';

beforeEach(() => void jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

async function setup(reply?: ConstructorParameters<typeof MockEngine>[0]) {
  const db = await memoryDb();
  const model = await repo.addModel(db, { name: 'M', source: 'catalog', catalogId: null, filePath: '/m', sizeBytes: 1 });
  const mock = new MockEngine(reply);
  const engine = new EngineManager(mock);
  await engine.ensureLoaded(model);
  const chat = await repo.createChat(db, { modelId: model.id });
  return { db, mock, engine, chat, deps: { db, engine } };
}

it('version 7 tells chosen names from first messages, and keeps everything', async () => {
  const db = rawMemoryDb();
  await migrate(db, 6);
  const add = async (id: string, title: string, first: string | null) => {
    await db.runAsync('INSERT INTO chats (id, title, created_at, updated_at) VALUES (?, ?, 1, 1)', [id, title]);
    if (first === null) return;
    await db.runAsync("INSERT INTO turns (id, chat_id, position, role, active_message_id, created_at) VALUES (?, ?, 1, 'user', ?, 1)", [`t${id}`, id, `m${id}`]);
    await db.runAsync("INSERT INTO messages (id, turn_id, content, status, created_at, updated_at) VALUES (?, ?, ?, 'complete', 1, 1)", [`m${id}`, `t${id}`, first]);
  };
  const long = 'Tell me everything there is to know about the sea and what lives in it';
  await add('a', repo.titleFrom(long), long);
  await add('b', 'The voyage', long);
  await add('c', `${repo.titleFrom(long)} (branch)`, long);
  await add('d', 'New chat', null);
  await add('e', 'Plans', null);
  await add('f', repo.titleFrom('  Dear\n\nMira,  how are you'), '  Dear\n\nMira,  how are you');
  await migrate(db);
  const named = Object.fromEntries((await repo.listChats(db)).map((c) => [c.id, c.named]));
  expect(named).toEqual({ a: false, b: true, c: false, d: false, e: true, f: false });
  expect((await repo.loadTurns(db, 'a'))[0]).toMatchObject({ replyTo: null, role: 'user' });
});

it('the model reads what a reply replies to, also later, and the link survives a copy and a deletion', async () => {
  const { db, mock, chat, deps } = await setup(() => 'Aye.');
  await respond(deps, chat, [], 'Where do we sail?');
  let turns = await repo.loadTurns(db, chat.id);
  await respond(deps, chat, turns, 'Really?', turns[1].id);
  expect(mock.sent.at(-1)).toBe('[Replying to your earlier message: "Aye."]\n\nReally?');
  turns = await repo.loadTurns(db, chat.id);
  expect(turns[2].replyTo).toBe(turns[1].id);
  expect(activeMessage(turns[2])!.content).toBe('Really?'); // stored as written
  const setups = mock.setContextCalls;
  await respond(deps, chat, turns, 'And then?');
  expect(mock.setContextCalls).toBe(setups); // the engine still holds the same conversation

  const copy = await repo.loadTurns(db, await repo.copyChat(db, chat.id));
  expect(copy[2].replyTo).toBe(copy[1].id);
  await repo.deleteTurns(db, [turns[1].id]);
  expect((await repo.loadTurns(db, chat.id))[1]).toMatchObject({ id: turns[2].id, replyTo: null });
  // Something from another chat can't be replied to.
  expect((await repo.addTurn(db, chat.id, 'user', 'x', 'complete', copy[1].id)).replyTo).toBeNull();
});

it('a suggested name is a name, whatever the model puts around it', async () => {
  expect(cleanName('Title: "The Long Voyage."')).toBe('The Long Voyage');
  expect(cleanName('<think>Hmm, a title</think>\n\n**Storm at Sea**')).toBe('Storm at Sea');
  expect(cleanName('Sure, here is a title:\nStorm at Sea\nI hope you like it')).toBe('Storm at Sea');
  expect(cleanName('“Sturm auf See”')).toBe('Sturm auf See');
  expect(cleanName('  \n ')).toBe('');
  expect(cleanName('word '.repeat(40)).length).toBeLessThanOrEqual(60);

  const { db, mock, chat, deps } = await setup(() => '"Where to sail"');
  await expect(suggestName(deps, chat)).rejects.toThrow('nothing to name');
  await respond(deps, chat, [], 'Where do we sail?');
  expect(await suggestName(deps, chat)).toBe('Where to sail');
  expect(mock.sent.at(-1)).toContain('Where do we sail?');
  // Only a suggestion, and not part of the chat.
  expect(await repo.getChat(db, chat.id)).toMatchObject({ title: 'Where do we sail?', named: false });
  expect(await repo.loadTurns(db, chat.id)).toHaveLength(2);
  await repo.renameChat(db, chat.id, 'Where to sail');
  expect((await repo.getChat(db, chat.id))!.named).toBe(true);
  const stopped = new AbortController();
  stopped.abort();
  expect(await suggestName({ ...deps, signal: stopped.signal }, chat)).toBeNull();
});

it('deletes many chats at once, and a search finds the character', async () => {
  const { db, chat } = await setup();
  const mira = await repo.createCharacter(db, { kind: 'assistant', name: 'Mira' });
  const b = await repo.createChat(db, { modelId: null, partnerId: mira.id });
  const c = await repo.createChat(db, { modelId: null });
  expect(await repo.searchChats(db, 'mira')).toEqual(new Set([b.id]));
  await repo.deleteChats(db, [chat.id, b.id]);
  expect((await repo.listChats(db)).map((x) => x.id)).toEqual([c.id]);
});

it('a lorebook keeps its author and information', async () => {
  const { db } = await setup();
  const id = await rp.saveLorebook(db, null, { name: 'Isles', author: 'Sam', info: '<b>Hi</b>', entries: [] });
  expect(await rp.getLorebook(db, id)).toMatchObject({ author: 'Sam', info: '<b>Hi</b>' });
  expect((await rp.listLorebooks(db))[0]).toMatchObject({ author: 'Sam', entryCount: 0 });
});

it('stops the engine without a timer while nobody is looking: Android pauses them', async () => {
  const mock = new MockEngine(() => 'one two three');
  let open = () => {};
  mock.gate = new Promise((r) => (open = r));
  const engine = new EngineManager(mock, undefined, () => false);
  await engine.ensureLoaded({ id: 'm', name: 'M', filePath: '/m' });
  const abort = new AbortController();
  const stop = jest.spyOn(mock, 'stop');
  const timer = jest.spyOn(globalThis, 'setTimeout');
  const result = engine.generate('k', [], 'hi', () => abort.abort(), undefined, abort.signal);
  expect(await result).toMatchObject({ stopped: true });
  await Promise.resolve();
  expect(stop).toHaveBeenCalledTimes(1);
  expect(timer).not.toHaveBeenCalled();
  open();
  await engine.unload();
});
