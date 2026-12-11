/** The open chat's store with a mock engine: stopping at every stage, and switching chats mid-reply. */
import * as repo from '@/db/repo';
import { EngineManager } from '@/engine/manager';
import { MockEngine } from '@/engine/mock';
import { useChat } from '@/state/chat';
import { activeMessage } from '@/types/ChatTypes';

import { memoryDb } from './helpers/memoryDb';

const mockRefs: { db?: unknown; manager?: EngineManager; screenFails?: boolean } = {};
jest.mock('@/db', () => ({ getDb: async () => mockRefs.db }));
jest.mock('@/state/engine', () => ({
  engine: new Proxy({}, {
    get: (_t, name: string) => (...args: unknown[]) =>
      (mockRefs.manager as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args),
  }),
}));
jest.mock('@/state/library', () => ({ useLibrary: { getState: () => ({ refresh: async () => {} }) } }));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: async () => {
    if (mockRefs.screenFails) throw new Error('The current activity is no longer available');
  },
  deactivateKeepAwake: async () => {},
}));

const MODEL = { id: 'm', name: 'M', filePath: '/m.litertlm' };
const tick = (ms = 80) => new Promise((r) => setTimeout(r, ms));
const gate = () => {
  let open!: () => void;
  const wait = new Promise<void>((r) => (open = r));
  return { open, wait };
};

async function setup() {
  const db = await memoryDb();
  await repo.addModel(db, { name: 'M', source: 'catalog', catalogId: 'm', filePath: MODEL.filePath, sizeBytes: 1 });
  const engine = new MockEngine(() => 'alpha beta gamma');
  const manager = new EngineManager(engine);
  Object.assign(mockRefs, { db, manager, screenFails: false });
  useChat.getState().close();
  const chat = await repo.createChat(db, { modelId: 'm' });
  const reply = async () => activeMessage((await repo.loadTurns(db, chat.id))[1])!;
  return { db, engine, manager, chat, reply };
}
const store = () => useChat.getState();

beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

it('stops while the model is still loading, without waiting for it', async () => {
  const { engine, chat, reply } = await setup();
  const g = gate();
  const load = engine.load.bind(engine);
  engine.load = async (path, options) => {
    await g.wait;
    return load(path, options);
  };
  await store().open(chat.id);
  const sending = store().send('q');
  await tick();
  store().stop();
  await sending; // resolves although the load has not finished
  expect(store().busy).toBe(false);
  expect(await reply()).toMatchObject({ status: 'stopped', content: '' });
  g.open();
  await tick();
  expect(engine.sent).toEqual([]); // and it never ran afterwards
});

it('stops at once when the engine is slow to let go, then takes the next message', async () => {
  const { db, engine, manager, chat, reply } = await setup();
  await manager.ensureLoaded(MODEL);
  const g = gate();
  engine.gate = g.wait;
  await store().open(chat.id);
  const sending = store().send('q');
  await tick();
  store().stop();
  await sending;
  expect(await reply()).toMatchObject({ status: 'stopped', content: 'alpha ' });
  expect(manager.getState()).toMatchObject({ generating: true, stopping: true });
  const next = store().send('again');
  await tick();
  engine.gate = null;
  g.open();
  await next;
  const turns = await repo.loadTurns(db, chat.id);
  expect(activeMessage(turns[1])!.content).toBe('alpha '); // late words are not added
  expect(activeMessage(turns[3])).toMatchObject({ status: 'complete', content: 'alpha beta gamma' });
});

it('a chat left mid-reply is still busy, and can be stopped, when reopened', async () => {
  const { db, engine, manager, chat, reply } = await setup();
  await manager.ensureLoaded(MODEL);
  const other = await repo.createChat(db, { modelId: 'm' });
  const g = gate();
  engine.gate = g.wait;
  await store().open(chat.id);
  const sending = store().send('q');
  await tick();
  await store().open(other.id);
  expect(store().busy).toBe(false);
  await store().open(chat.id);
  expect(store()).toMatchObject({ busy: true, streaming: { text: 'alpha ' } });
  store().stop();
  g.open();
  await sending;
  expect(store().busy).toBe(false);
  expect((await reply()).status).toBe('stopped');
});

it('replies even when the screen cannot be kept on', async () => {
  const { manager, chat, reply } = await setup();
  await manager.ensureLoaded(MODEL);
  mockRefs.screenFails = true;
  await store().open(chat.id);
  await store().send('q');
  expect(store().busy).toBe(false);
  expect((await reply()).status).toBe('complete');
});

it('a failed "continue" keeps the text and can be continued again', async () => {
  const { engine, manager, chat, reply } = await setup();
  await manager.ensureLoaded(MODEL);
  const g = gate();
  engine.gate = g.wait;
  await store().open(chat.id);
  const sending = store().send('q');
  await tick();
  store().stop();
  g.open();
  await sending;
  await tick();
  engine.gate = null;
  engine.failNext = new Error('crashed');
  const turnId = store().turns[1].id;
  await store().continueReply(turnId);
  expect(await reply()).toMatchObject({ status: 'stopped', content: 'alpha ', error: 'crashed' });
  await store().continueReply(turnId);
  expect(await reply()).toMatchObject({ status: 'complete', content: 'alpha alpha beta gamma', error: null });
});

it('continuing a reply stopped before its first word writes it in place', async () => {
  const { db, manager, chat } = await setup();
  await manager.ensureLoaded(MODEL);
  await repo.addTurn(db, chat.id, 'user', 'q');
  const turn = await repo.addTurn(db, chat.id, 'assistant', '', 'stopped');
  await store().open(chat.id);
  await store().continueReply(turn.id);
  const turns = await repo.loadTurns(db, chat.id);
  expect(turns[1].messages).toHaveLength(1);
  expect(activeMessage(turns[1])!.content).toBe('alpha beta gamma');
});
