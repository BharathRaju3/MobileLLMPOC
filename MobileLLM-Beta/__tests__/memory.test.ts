import { respond } from '@/chat/generate';
import { autoContext, contextTokensFor, estimateTokens, fitHistory, parseContextChoice, REPLY_TOKENS } from '@/chat/memory';
import * as repo from '@/db/repo';
import { EngineManager } from '@/engine/manager';
import { MockEngine } from '@/engine/mock';
import { EngineError, type ChatMessage } from '@/engine/types';
import { activeMessage } from '@/types/ChatTypes';

import { memoryDb } from './helpers/memoryDb';

const GiB = 1024 ** 3;
const MODEL = { id: 'm', name: 'M', filePath: '/m.litertlm' };
/** About `tokens` tokens of text. */
const words = (tokens: number) => 'x'.repeat(Math.floor(tokens * 3.5));
const chatOf = (pairs: number, tokens: number): ChatMessage[] =>
  Array.from({ length: pairs * 2 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `${i} ${words(tokens)}` }));

describe('context size', () => {
  it('grows with the phone and never goes below 4K', () => {
    expect([4, 7.4, 10.7, 15].map((g) => autoContext(g * GiB))).toEqual([4096, 8192, 8192, 16384]);
    expect(autoContext(0)).toBe(4096);
  });
  it('keeps a valid choice and falls back to auto', () => {
    expect(parseContextChoice('16384')).toBe(16384);
    expect([null, '', '123', 'auto'].map(parseContextChoice)).toEqual(['auto', 'auto', 'auto', 'auto']);
    expect(contextTokensFor(32768, 4 * GiB)).toBe(32768);
  });
  it('counts other scripts as heavier than Latin text', () => {
    expect(estimateTokens('a'.repeat(35))).toBe(10);
    expect(estimateTokens('నమస్కారం')).toBeGreaterThanOrEqual(8);
  });
});

describe('fitHistory', () => {
  it('leaves a short chat whole', () => {
    const history = chatOf(3, 50);
    expect(fitHistory(history, 'hi', undefined, 4096)).toEqual({ history, dropped: 0 });
  });
  it('drops the oldest messages, starts with the user, and leaves room to reply', () => {
    const history = chatOf(40, 100);
    const { history: kept, dropped } = fitHistory(history, 'hi', words(500), 4096)!;
    expect(dropped).toBeGreaterThan(0);
    expect(kept).toEqual(history.slice(dropped));
    expect(kept[0].role).toBe('user');
    const used = kept.reduce((n, m) => n + estimateTokens(m.content), 0) + 500;
    expect(used).toBeLessThanOrEqual(4096 - REPLY_TOKENS);
  });
  it('moves the cut rarely, so most replies need no re-reading', () => {
    const all = chatOf(100, 100);
    const cuts = new Set<number>();
    for (let n = 0; n < 100; n++) cuts.add(fitHistory(all.slice(0, n * 2), all[n * 2].content, undefined, 4096)!.dropped);
    expect(cuts.size).toBeGreaterThan(2);
    expect(cuts.size).toBeLessThan(20);
  });
  it('gives up when the character leaves no room to talk', () => {
    expect(fitHistory([], 'hi', words(3500), 4096)).toBeNull();
    expect(fitHistory([], 'hi', words(3500), 8192)).not.toBeNull();
  });
});

describe('a chat longer than the memory', () => {
  async function setup() {
    const db = await memoryDb();
    await repo.addModel(db, { name: 'M', source: 'catalog', catalogId: 'm', filePath: MODEL.filePath, sizeBytes: 1 });
    const engine = new MockEngine(() => 'fine');
    const manager = new EngineManager(engine);
    await manager.ensureLoaded(MODEL);
    const chat = await repo.createChat(db, { modelId: 'm' });
    return { db, engine, manager, chat, turns: () => repo.loadTurns(db, chat.id) };
  }
  it('keeps going on the recent part', async () => {
    const { db, engine, manager, chat, turns } = await setup();
    for (let i = 0; i < 12; i++) await repo.addTurn(db, chat.id, i % 2 ? 'assistant' : 'user', words(400));
    const trims: number[] = [];
    await respond({ db, engine: manager, onTrim: (n) => trims.push(n) }, chat, await turns(), 'still there?');
    expect(trims[0]).toBeGreaterThan(0);
    expect(engine.context.length).toBeLessThan(12);
    const all = await turns();
    expect(all).toHaveLength(14); // nothing is deleted from the chat
    expect(activeMessage(all[13])).toMatchObject({ content: 'fine', status: 'complete' });
  });
  it('retries with less when the engine says the estimate was too low', async () => {
    const { db, engine, manager, chat, turns } = await setup();
    for (let i = 0; i < 12; i++) await repo.addTurn(db, chat.id, i % 2 ? 'assistant' : 'user', words(200));
    engine.failNext = new EngineError('full', 'CONTEXT_FULL');
    const trims: number[] = [];
    await respond({ db, engine: manager, onTrim: (n) => trims.push(n) }, chat, await turns(), 'q');
    expect(trims).toHaveLength(2);
    expect(trims[1]).toBeGreaterThan(trims[0]);
    expect(activeMessage((await turns())[13])!.status).toBe('complete');
  });
  it('reloads the model only when the size changes', async () => {
    const { engine, manager } = await setup();
    manager.setContextTokens(8192);
    expect(await manager.ensureLoaded(MODEL)).toMatchObject({ contextTokens: 8192 });
    expect(engine.contextTokens).toBe(8192);
    expect(await manager.ensureLoaded(MODEL)).toBeNull();
  });
});
