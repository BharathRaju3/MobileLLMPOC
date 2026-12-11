import { respond } from '@/chat/generate';
import { BUILTIN_PRESETS, DEFAULT_SETTINGS, lengthInstruction, matchingPreset, parseSettings } from '@/chat/settings';
import * as repo from '@/db/repo';
import { EngineManager } from '@/engine/manager';
import { MockEngine } from '@/engine/mock';

import { memoryDb } from './helpers/memoryDb';

const MODEL = { id: 'm', name: 'M', filePath: '/models/m.litertlm' };

async function setup() {
  const db = await memoryDb();
  await repo.addModel(db, { name: 'M', source: 'catalog', catalogId: MODEL.id, filePath: MODEL.filePath, sizeBytes: 1 });
  const engine = new MockEngine();
  const manager = new EngineManager(engine);
  await manager.ensureLoaded(MODEL);
  const chat = await repo.createChat(db, { modelId: MODEL.id });
  return { db, engine, chat, deps: { db, engine: manager } };
}

describe('parseSettings', () => {
  it('repairs missing and out-of-range values', () => {
    expect(parseSettings('{"temperature":9,"topK":0.4,"length":"huge"}')).toEqual({
      temperature: 2,
      topK: 1,
      topP: DEFAULT_SETTINGS.topP,
      length: DEFAULT_SETTINGS.length,
    });
  });
  it('treats empty or broken JSON as no settings', () => {
    expect(parseSettings(null)).toBeNull();
    expect(parseSettings('{oops')).toBeNull();
  });
});

describe('presets', () => {
  it('seeds Precise, Balanced, Creative in that order, matching the code', async () => {
    const db = await memoryDb();
    const presets = await repo.listPresets(db);
    expect(presets.map((p) => p.name)).toEqual(['Precise', 'Balanced', 'Creative']);
    expect(presets.map((p) => p.settings)).toEqual(BUILTIN_PRESETS.map((p) => p.settings));
  });

  it('saves your own after the built-ins; built-ins cannot be deleted', async () => {
    const db = await memoryDb();
    const mine = await repo.createPreset(db, 'Code review', { ...DEFAULT_SETTINGS, temperature: 0.1 });
    await repo.deletePreset(db, 'balanced');
    expect((await repo.listPresets(db)).map((p) => p.name)).toEqual(['Precise', 'Balanced', 'Creative', 'Code review']);
    await repo.deletePreset(db, mine.id);
    expect(await repo.listPresets(db)).toHaveLength(3);
  });

  it('finds the preset that settings match', () => {
    expect(matchingPreset(BUILTIN_PRESETS[0].settings, BUILTIN_PRESETS)?.id).toBe('precise');
    expect(matchingPreset({ ...DEFAULT_SETTINGS, topK: 41 }, BUILTIN_PRESETS)).toBeUndefined();
  });
});

describe('settings reach the model', () => {
  it('a chat without its own settings uses the app defaults', async () => {
    const { db, engine, chat, deps } = await setup();
    await repo.setDefaultSettings(db, BUILTIN_PRESETS[0].settings); // Precise
    await respond(deps, chat, [], 'hi');
    expect(engine.sampler).toEqual({ temperature: 0.2, topK: 10, topP: 0.8 });
    expect(engine.systemPrompt).toBe(lengthInstruction('short'));
  });

  it("a chat's own settings win, and changing them re-seeds the engine", async () => {
    const { db, engine, chat, deps } = await setup();
    await respond(deps, chat, [], 'one');
    expect(engine.sampler).toEqual({ temperature: 0.7, topK: 40, topP: 0.95 });
    expect(engine.systemPrompt).toBeUndefined(); // Balanced adds no length line
    const before = engine.setContextCalls;

    await repo.setChatSettings(db, chat.id, { temperature: 1.1, topK: 64, topP: 0.98, length: 'detailed' });
    await respond(deps, chat, await repo.loadTurns(db, chat.id), 'two');
    expect(engine.setContextCalls).toBe(before + 1);
    expect(engine.sampler).toEqual({ temperature: 1.1, topK: 64, topP: 0.98 });
    expect(engine.systemPrompt).toBe(lengthInstruction('detailed'));
  });

  it("the chat's own instructions are added", async () => {
    const { db, engine, chat, deps } = await setup();
    await repo.setChatSystemPrompt(db, chat.id, '  Answer in French. ');
    await respond(deps, chat, [], 'hi');
    expect(engine.systemPrompt).toBe('Answer in French.');
  });
});

describe('deleteEmptyChats', () => {
  it('removes chats with no messages except the one kept', async () => {
    const db = await memoryDb();
    const empty = await repo.createChat(db, { modelId: null });
    const open = await repo.createChat(db, { modelId: null });
    const used = await repo.createChat(db, { modelId: null });
    await repo.addTurn(db, used.id, 'user', 'hi');
    expect(await repo.deleteEmptyChats(db, open.id)).toBe(1);
    expect((await repo.listChats(db)).map((c) => c.id).sort()).toEqual([open.id, used.id].sort());
    expect(await repo.getChat(db, empty.id)).toBeNull();
  });
});
