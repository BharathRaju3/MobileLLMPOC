import { CONTINUE_PROMPT, continueReply, regenerate, respond, retry, transcriptOf } from '@/chat/generate';
import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import { EngineManager } from '@/engine/manager';
import { MockEngine } from '@/engine/mock';
import { activeMessage, type Chat } from '@/types/ChatTypes';

import { memoryDb } from './helpers/memoryDb';

const MODEL = { id: 'm', name: 'M', filePath: '/models/m.litertlm' };

async function setup(reply?: ConstructorParameters<typeof MockEngine>[0]) {
  const db = await memoryDb();
  await repo.addModel(db, { name: MODEL.name, source: 'catalog', catalogId: MODEL.id, filePath: MODEL.filePath, sizeBytes: 1 });
  const engine = new MockEngine(reply);
  const manager = new EngineManager(engine);
  await manager.ensureLoaded(MODEL);
  const chat = await repo.createChat(db, { modelId: MODEL.id });
  const streamed: string[] = [];
  const deps = { db, engine: manager, onStream: (_id: string, text: string) => streamed.push(text) };
  return { db, engine, manager, chat, deps, streamed };
}

const turnsOf = (db: Db, chat: Chat) => repo.loadTurns(db, chat.id);

describe('respond', () => {
  it('stores the prompt, streams the reply and saves it as complete', async () => {
    const { db, chat, deps, streamed } = await setup();
    await respond(deps, chat, [], 'hello there');
    const turns = await turnsOf(db, chat);
    expect(turns.map((t) => [t.role, activeMessage(t)?.content, activeMessage(t)?.status])).toEqual([
      ['user', 'hello there', 'complete'],
      ['assistant', 'echo: hello there', 'complete'],
    ]);
    expect(streamed[streamed.length - 1]).toBe('echo: hello there');
    expect(streamed.length).toBeGreaterThan(2); // streamed in pieces, not one shot
    expect(activeMessage(turns[1])?.stats?.completionTokens).toBeGreaterThan(0);
  });

  it('re-seeds the engine context only when it differs from what the engine holds', async () => {
    const { db, engine, chat, deps } = await setup();
    await respond(deps, chat, [], 'one');
    expect(engine.setContextCalls).toBe(1); // first message of the chat
    await respond(deps, chat, await turnsOf(db, chat), 'two');
    expect(engine.setContextCalls).toBe(1); // engine already holds this chat

    const other = await repo.createChat(db, { modelId: MODEL.id });
    await respond({ ...deps }, other, [], 'elsewhere');
    expect(engine.setContextCalls).toBe(2); // switched chats

    await respond(deps, chat, await turnsOf(db, chat), 'three');
    expect(engine.setContextCalls).toBe(3); // switched back: history replayed
    expect(engine.context.slice(0, 4).map((m) => m.content)).toEqual(['one', 'echo: one', 'two', 'echo: two']);
  });

  it('saves a failed reply as an error with a readable reason', async () => {
    const { db, engine, chat, deps } = await setup();
    engine.failNext = new Error('Your phone does not have enough free memory');
    await respond(deps, chat, [], 'hi');
    const reply = activeMessage((await turnsOf(db, chat))[1]);
    expect(reply?.status).toBe('error');
    expect(reply?.error).toMatch(/memory/);
  });
});

describe('stop and continue', () => {
  it('keeps the partial reply as stopped, then continue appends to it', async () => {
    const { db, engine, manager, chat, deps } = await setup(() => 'alpha beta gamma');
    let open!: () => void;
    engine.gate = new Promise((r) => (open = r));
    const pending = respond(deps, chat, [], 'q');
    await new Promise((r) => setTimeout(r, 0));
    manager.stop();
    open();
    await pending;
    engine.gate = null;

    let turns = await turnsOf(db, chat);
    expect(activeMessage(turns[1])).toMatchObject({ content: 'alpha ', status: 'stopped' });

    engine.setContextCalls = 0;
    await continueReply(deps, chat, turns, turns[1].id);
    expect(engine.setContextCalls).toBe(1); // context was lost by the stop; re-seeded
    expect(engine.sent[engine.sent.length - 1]).toBe(CONTINUE_PROMPT);
    turns = await turnsOf(db, chat);
    expect(turns).toHaveLength(2); // continuing doesn't add turns
    expect(activeMessage(turns[1])).toMatchObject({ content: 'alpha alpha beta gamma', status: 'complete' });
  });
});

describe('regenerate and retry', () => {
  it('adds a variant answering the same prompt with the same history', async () => {
    let n = 0;
    const { db, engine, chat, deps } = await setup((t) => `answer ${++n} to ${t}`);
    await respond(deps, chat, [], 'first');
    await respond(deps, chat, await turnsOf(db, chat), 'second');
    let turns = await turnsOf(db, chat);
    await regenerate(deps, chat, turns, turns[3].id);

    turns = await turnsOf(db, chat);
    expect(turns).toHaveLength(4);
    expect(turns[3].messages.map((m) => m.content)).toEqual(['answer 2 to second', 'answer 3 to second']);
    expect(activeMessage(turns[3])?.content).toBe('answer 3 to second');
    expect(engine.context.slice(0, 2).map((m) => m.content)).toEqual(['first', 'answer 1 to first']);
    expect(engine.sent[engine.sent.length - 1]).toBe('second');
  });

  it('only allows the latest reply', async () => {
    const { db, chat, deps } = await setup();
    await respond(deps, chat, [], 'a');
    await respond(deps, chat, await turnsOf(db, chat), 'b');
    const turns = await turnsOf(db, chat);
    await expect(regenerate(deps, chat, turns, turns[1].id)).rejects.toThrow(/latest/);
  });

  it('retries a failure in place without leaving a failed variant', async () => {
    const { db, engine, chat, deps } = await setup();
    engine.failNext = new Error('boom');
    await respond(deps, chat, [], 'hi');
    let turns = await turnsOf(db, chat);
    await retry(deps, chat, turns, turns[1].id);
    turns = await turnsOf(db, chat);
    expect(turns[1].messages).toHaveLength(1);
    expect(activeMessage(turns[1])).toMatchObject({ content: 'echo: hi', status: 'complete', error: null });
  });

  it('leaves failed and empty replies out of the transcript the model sees', async () => {
    const { db, engine, chat, deps } = await setup();
    engine.failNext = new Error('boom');
    await respond(deps, chat, [], 'lost');
    expect(transcriptOf(await turnsOf(db, chat))).toEqual([{ role: 'user', content: 'lost' }]);
  });
});
