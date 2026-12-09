import * as repo from '@/db/repo';
import { migrate, SCHEMA_VERSION } from '@/db/schema';
import { activeMessage } from '@/types/ChatTypes';

import { memoryDb, rawMemoryDb } from './helpers/memoryDb';

describe('schema', () => {
  it('migrates once and is idempotent', async () => {
    const db = rawMemoryDb();
    await migrate(db);
    await migrate(db);
    const v = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
    expect(v?.user_version).toBe(SCHEMA_VERSION);
  });

  it('marks replies interrupted by an app kill as stopped (crash recovery)', async () => {
    const db = await memoryDb();
    const chat = await repo.createChat(db, { modelId: null });
    await repo.addTurn(db, chat.id, 'assistant', 'half a repl', 'generating');
    await migrate(db); // next app start
    const [turn] = await repo.loadTurns(db, chat.id);
    expect(activeMessage(turn)?.status).toBe('stopped');
    expect(activeMessage(turn)?.content).toBe('half a repl');
  });
});

describe('chats', () => {
  it('titles a new chat from its first user message only', async () => {
    const db = await memoryDb();
    const chat = await repo.createChat(db, { modelId: null });
    expect(chat.title).toBe(repo.NEW_CHAT_TITLE);
    await repo.addTurn(db, chat.id, 'user', '  Plan my groceries for the week\nwith a budget  ');
    await repo.addTurn(db, chat.id, 'user', 'something else');
    expect((await repo.getChat(db, chat.id))?.title).toBe('Plan my groceries for the week');
  });

  it('truncates long titles', () => {
    expect(repo.titleFrom('a'.repeat(100))).toHaveLength(40);
    expect(repo.titleFrom('   ')).toBe(repo.NEW_CHAT_TITLE);
  });

  it('lists most recent first with the last shown message', async () => {
    const db = await memoryDb();
    const a = await repo.createChat(db, { modelId: null });
    const b = await repo.createChat(db, { modelId: null });
    await repo.addTurn(db, b.id, 'user', 'hello b');
    await new Promise((r) => setTimeout(r, 2));
    await repo.addTurn(db, a.id, 'user', 'hello a');
    await repo.addTurn(db, a.id, 'assistant', 'reply a');
    const list = await repo.listChats(db);
    expect(list.map((c) => c.id)).toEqual([a.id, b.id]);
    expect(list[0].lastMessage).toBe('reply a');
    expect(list[1].lastMessage).toBe('hello b');
  });

  it('deleting a chat deletes its turns and messages', async () => {
    const db = await memoryDb();
    const chat = await repo.createChat(db, { modelId: null });
    await repo.addTurn(db, chat.id, 'user', 'x');
    await repo.deleteChat(db, chat.id);
    expect(await repo.getChat(db, chat.id)).toBeNull();
    const n = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM messages', []);
    expect(n?.n).toBe(0);
  });
});

describe('turns and variants', () => {
  it('keeps turns in order and the active variant', async () => {
    const db = await memoryDb();
    const chat = await repo.createChat(db, { modelId: null });
    await repo.addTurn(db, chat.id, 'user', 'q');
    const reply = await repo.addTurn(db, chat.id, 'assistant', 'v1');
    const v2 = await repo.addVariant(db, reply.id);
    await repo.updateMessage(db, v2.id, { content: 'v2', status: 'complete', stats: { ttftMs: 5, totalMs: 9, completionTokens: 3, tokensPerSecond: 2 } });

    let turns = await repo.loadTurns(db, chat.id);
    expect(turns.map((t) => t.role)).toEqual(['user', 'assistant']);
    expect(turns[1].messages.map((m) => m.content)).toEqual(['v1', 'v2']);
    expect(activeMessage(turns[1])?.content).toBe('v2');
    expect(activeMessage(turns[1])?.stats?.ttftMs).toBe(5);

    await repo.setActiveMessage(db, reply.id, reply.messages[0].id);
    turns = await repo.loadTurns(db, chat.id);
    expect(activeMessage(turns[1])?.content).toBe('v1');
  });

  it('deleting the active variant falls back to the newest one left, then removes the turn', async () => {
    const db = await memoryDb();
    const chat = await repo.createChat(db, { modelId: null });
    const reply = await repo.addTurn(db, chat.id, 'assistant', 'v1');
    const v2 = await repo.addVariant(db, reply.id, 'complete');
    await repo.deleteMessage(db, v2.id);
    let [turn] = await repo.loadTurns(db, chat.id);
    expect(turn.activeMessageId).toBe(reply.messages[0].id);
    await repo.deleteMessage(db, reply.messages[0].id);
    expect(await repo.loadTurns(db, chat.id)).toEqual([]);
  });
});

describe('models and preferences', () => {
  it('rejects a duplicate catalog model and unlinks chats when a model is removed', async () => {
    const db = await memoryDb();
    const m = await repo.addModel(db, { name: 'G', source: 'catalog', catalogId: 'g', filePath: '/m/g', sizeBytes: 10 });
    await expect(
      repo.addModel(db, { name: 'G', source: 'catalog', catalogId: 'g', filePath: '/m/g2', sizeBytes: 10 }),
    ).rejects.toThrow();
    const chat = await repo.createChat(db, { modelId: m.id });
    await repo.removeModel(db, m.id);
    expect((await repo.getChat(db, chat.id))?.modelId).toBeNull();
  });

  it('stores, overwrites and clears preferences', async () => {
    const db = await memoryDb();
    expect(await repo.getPref(db, 'k')).toBeNull();
    await repo.setPref(db, 'k', 'a');
    await repo.setPref(db, 'k', 'b');
    expect(await repo.getPref(db, 'k')).toBe('b');
    await repo.setPref(db, 'k', null);
    expect(await repo.getPref(db, 'k')).toBeNull();
  });
});
