/** Greetings, scenarios, lorebooks, system prompts, pins, summaries, copies and branches. */
import { CUT_NOTE, continueReply, KEEP_TURNS, memoryUse, respond, summarise, turnsToSummarise } from '@/chat/generate';
import { activeLore, mentions } from '@/chat/lore';
import { looksCut } from '@/chat/memory';
import { DEFAULT_TEMPLATE, systemPromptFor } from '@/chat/persona';
import { reliable } from '@/db/db';
import * as repo from '@/db/repo';
import * as rp from '@/db/roleplay';
import { migrate, SCHEMA_VERSION } from '@/db/schema';
import { EngineManager } from '@/engine/manager';
import { MockEngine } from '@/engine/mock';
import { EngineError } from '@/engine/types';
import { withReminder } from '@/formats/cards';
import { activeMessage, type LoreEntry } from '@/types/ChatTypes';

import { memoryDb, rawMemoryDb } from './helpers/memoryDb';

const MODEL = { id: 'm', name: 'M', filePath: '/m.litertlm' };

async function setup(reply: ConstructorParameters<typeof MockEngine>[0] = (t) => `re: ${t}`) {
  const db = await memoryDb();
  await repo.addModel(db, { name: 'M', source: 'catalog', catalogId: 'm', filePath: MODEL.filePath, sizeBytes: 1 });
  const engine = new MockEngine(reply);
  const manager = new EngineManager(engine);
  await manager.ensureLoaded(MODEL);
  const mira = await repo.createCharacter(db, {
    kind: 'assistant',
    name: 'Mira',
    definition: '{{char}} captains the Grey Heron.',
    greeting: 'Welcome aboard, {{user}}.',
    scenario: 'An airship at dusk.',
  });
  const sam = await repo.createCharacter(db, { kind: 'user', name: 'Sam' });
  return { db, engine, manager, deps: { db, engine: manager }, mira, sam };
}
type Setup = Awaited<ReturnType<typeof setup>>;
const say = async ({ db, deps }: Setup, chatId: string, text: string) =>
  respond(deps, (await repo.getChat(db, chatId))!, await repo.loadTurns(db, chatId), text);

beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

it('upgrades a version 5 database (the test build of 11 December)', async () => {
  const db = rawMemoryDb();
  await migrate(db, 5);
  await db.execAsync(`
    INSERT INTO chats (id,title,created_at,updated_at) VALUES ('c','Old chat',1,1);
    INSERT INTO turns (id,chat_id,role,active_message_id,created_at) VALUES ('t','c','assistant','x',1);
    INSERT INTO messages (id,turn_id,content,status,created_at,updated_at) VALUES ('x','t','hello','complete',1,1);
    INSERT INTO lorebooks VALUES ('b','World',1,1);
    INSERT INTO lore_entries (id,lorebook_id,content) VALUES ('e','b','fact');
    INSERT INTO chats (id,title,summary,summary_until,created_at,updated_at) VALUES ('s','Summarised','sum','2b',1,1);
    INSERT INTO turns (id,chat_id,role,created_at) VALUES ('3','s','user',1),('1','s','user',1),('2','s','assistant',1),('4','s','assistant',1);
  `);
  await migrate(db);
  // Turn '2b' was deleted: the summary still covers the two before it.
  expect((await repo.loadTurns(db, 's')).map((t) => [t.id, t.position])).toEqual([['1', 1], ['2', 2], ['3', 3], ['4', 4]]);
  expect((await repo.getChat(db, 's'))!.summaryUntil).toBe(2);
  expect((await repo.getChat(db, 'c'))!.summaryUntil).toBeNull();
  expect(await repo.getChat(db, 'c')).toMatchObject({ title: 'Old chat', parentId: null });
  expect(activeMessage((await repo.loadTurns(db, 'c'))[0])).toMatchObject({ content: 'hello', modelName: null });
  expect((await rp.getLorebook(db, 'b'))!.entries).toMatchObject([{ content: 'fact', extraJson: null }]);
});

it('upgrades a database with chats in it, keeping everything', async () => {
  const db = rawMemoryDb();
  await migrate(db, 4);
  await db.execAsync(`
    INSERT INTO models VALUES ('m','Gemma','catalog','m','/m.litertlm',5,1);
    INSERT INTO chats (id,title,model_id,created_at,updated_at) VALUES ('c','Old chat','m',1,1);
    INSERT INTO chat_members VALUES ('c','partner','assistant'),('c','user','you');
    INSERT INTO turns (id,chat_id,role,active_message_id,created_at) VALUES ('t','c','user','x',1);
    INSERT INTO messages VALUES ('x','t','hello','complete',NULL,NULL,1,1);`);
  await migrate(db);
  expect((await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []))!.user_version).toBe(SCHEMA_VERSION);
  expect(await repo.getChat(db, 'c')).toMatchObject({ title: 'Old chat', modelId: 'm', summary: null, pinned: false, scenarioId: null });
  expect(await repo.getModel(db, 'm')).toMatchObject({ source: 'catalog', api: null });
  expect(activeMessage((await repo.loadTurns(db, 'c'))[0])).toMatchObject({ content: 'hello', pinned: false });
  expect((await rp.getText(db, 'system_prompts', 'default'))!.content).toBe(DEFAULT_TEMPLATE);
});

describe('order', () => {
  it('a phone whose clock is set back still adds messages at the end', async () => {
    const s = await setup();
    const chat = await repo.createChat(s.db, { modelId: 'm' });
    await say(s, chat.id, 'first');
    // As if it had been written next year.
    await s.db.execAsync('PRAGMA foreign_keys = OFF');
    await s.db.execAsync(`UPDATE turns SET id = 'ffff' || id; UPDATE messages SET turn_id = 'ffff' || turn_id;`);
    await s.db.execAsync('PRAGMA foreign_keys = ON');
    await say(s, chat.id, 'second');
    const shown = (await repo.loadTurns(s.db, chat.id)).map((t) => activeMessage(t)!.content);
    expect(shown).toEqual(['first', 're: first', 'second', 're: second']);
    expect((await repo.listChats(s.db))[0].lastMessage).toBe('re: second');
  });

  it('a message added after the summarised ones were deleted is not hidden by the summary', async () => {
    const s = await setup();
    const chat = await repo.createChat(s.db, { modelId: 'm' });
    await say(s, chat.id, 'one');
    const turns = await repo.loadTurns(s.db, chat.id);
    await repo.setChatSummary(s.db, chat.id, 'sum', turns[1].position);
    for (const t of turns) await repo.deleteMessage(s.db, t.messages[0].id);
    await say(s, chat.id, 'two');
    await say(s, chat.id, 'three');
    expect(s.engine.context.map((m) => m.content)).toEqual(['two', 're: two', 'three', 're: three']);
  });
});

describe('reminder', () => {
  it('follows every new message, fills in names, and does not make the engine start over', async () => {
    const s = await setup();
    await repo.updateCharacter(s.db, s.mira.id, { cardJson: withReminder(null, '{{original}} {{char}} is brief.') });
    const chat = await repo.createChat(s.db, { modelId: 'm', partnerId: s.mira.id });
    await say(s, chat.id, 'one');
    await say(s, chat.id, 'two');
    expect(s.engine.sent).toEqual(['one\n\n[Mira is brief.]', 'two\n\n[Mira is brief.]']);
    expect(s.engine.setContextCalls).toBe(1);
    const turns = await repo.loadTurns(s.db, chat.id);
    expect(activeMessage(turns[1])!.content).toBe('one');
    await continueReply(s.deps, (await repo.getChat(s.db, chat.id))!, turns, turns[4].id);
    expect(s.engine.sent[2]).not.toContain('brief');
  });

  it('is read once, with the system prompt, when it is long', async () => {
    const s = await setup();
    await repo.updateCharacter(s.db, s.mira.id, { cardJson: withReminder('{"tags":["x"]}', 'Be brief. '.repeat(100)) });
    const chat = await repo.createChat(s.db, { modelId: 'm', partnerId: s.mira.id });
    await say(s, chat.id, 'one');
    expect(s.engine.sent).toEqual(['one']);
    expect(s.engine.systemPrompt).toContain('Be brief. Be brief.');
  });
});

describe('greetings', () => {
  it('opens the chat with every greeting as a version, and tells the model about it', async () => {
    const s = await setup();
    await repo.updateCharacter(s.db, s.mira.id, { cardJson: JSON.stringify({ alternate_greetings: ['Mind the ropes, {{user}}!'] }) });
    const chat = await repo.createChat(s.db, { modelId: 'm', partnerId: s.mira.id, personaId: s.sam.id });
    const [opening] = await repo.loadTurns(s.db, chat.id);
    expect(opening.messages.map((m) => m.content)).toEqual(['Welcome aboard, Sam.', 'Mind the ropes, Sam!']);
    expect(activeMessage(opening)!.content).toBe('Welcome aboard, Sam.');

    await say(s, chat.id, 'hi');
    expect(s.engine.context[0]).toEqual({ role: 'user', content: 'hi' }); // never starts with the assistant
    expect(s.engine.systemPrompt).toContain('You opened the conversation with:\nWelcome aboard, Sam.');
    expect(s.engine.systemPrompt).toContain('Mira captains the Grey Heron.');
    expect(s.engine.systemPrompt).toContain('Scenario:\nAn airship at dusk.');
  });

  it('a chat with only a greeting is swept, a cleared one is kept and greets again', async () => {
    const s = await setup();
    const unused = await repo.createChat(s.db, { modelId: 'm', partnerId: s.mira.id });
    const used = await repo.createChat(s.db, { modelId: 'm', partnerId: s.mira.id });
    await say(s, used.id, 'hello');
    await repo.clearChat(s.db, used.id);
    expect((await repo.loadTurns(s.db, used.id)).map((t) => activeMessage(t)!.content)).toEqual(['Welcome aboard, User.']);
    expect(await repo.deleteEmptyChats(s.db)).toBe(1);
    expect(await repo.getChat(s.db, unused.id)).toBeNull();
    expect((await repo.getChat(s.db, used.id))!.title).toBe('hello');
  });

  it('switching character before writing switches the greeting; after writing it stays', async () => {
    const s = await setup();
    const chat = await repo.createChat(s.db, { modelId: 'm', partnerId: s.mira.id });
    await repo.setChatMember(s.db, chat.id, 'partner', 'assistant');
    expect(await repo.loadTurns(s.db, chat.id)).toEqual([]);
    await repo.setChatMember(s.db, chat.id, 'partner', s.mira.id);
    await say(s, chat.id, 'hi');
    await repo.setChatMember(s.db, chat.id, 'partner', 'assistant');
    expect(await repo.loadTurns(s.db, chat.id)).toHaveLength(3);
  });
});

describe('system prompt', () => {
  it('uses the chosen scenario, and the character its own system prompt', async () => {
    const s = await setup();
    const prompt = await rp.saveText(s.db, 'system_prompts', null, 'Noir', 'Write like a noir film. {{character}}');
    const scene = await rp.saveText(s.db, 'scenarios', null, 'Storm', '{{user}} and {{char}} in a storm.');
    await repo.updateCharacter(s.db, s.mira.id, { systemPromptId: prompt });
    const chat = await repo.createChat(s.db, { modelId: 'm', partnerId: s.mira.id, personaId: s.sam.id, scenarioId: scene });
    await say(s, chat.id, 'hi');
    expect(s.engine.systemPrompt).toMatch(/^Write like a noir film\. You are Mira\./);
    expect(s.engine.systemPrompt).toContain('Scenario:\nSam and Mira in a storm.'); // not in the template: added
    expect(s.engine.systemPrompt).not.toContain('airship at dusk');
    await rp.deleteText(s.db, 'system_prompts', prompt);
    await rp.deleteText(s.db, 'scenarios', scene);
    await say(s, chat.id, 'again'); // both fall back
    expect(s.engine.systemPrompt).toMatch(/^You are Mira\./);
    expect(s.engine.systemPrompt).toContain('An airship at dusk.');
  });

  it('built-ins cannot be changed or deleted', async () => {
    const { db } = await setup();
    await rp.saveText(db, 'system_prompts', 'default', 'x', 'x');
    await rp.deleteText(db, 'system_prompts', 'default');
    expect((await rp.listTexts(db, 'system_prompts')).map((t) => t.name)).toEqual(['Default', 'Roleplay']);
  });

  it('does not expand parts written inside a character, or use one twice', async () => {
    const { mira, sam } = await setup();
    const members = { partner: { ...mira, definition: 'Says {{scenario}} $& a lot.' }, user: sam };
    const text = systemPromptFor(members, null, null, { template: '{{character}}{{character}}', scenario: 'S' })!;
    expect(text.match(/You are Mira/g)).toHaveLength(1);
    expect(text).toContain('Says {{scenario}} $& a lot.');
  });
});

describe('lorebooks', () => {
  const entry = (p: Partial<LoreEntry>): LoreEntry => ({ id: 'e', name: '', keys: [], content: 'fact', enabled: true, always: false, ...p });

  it('finds keys as whole words, and anywhere in scripts without spaces', () => {
    expect(mentions('The Heron lands', 'heron')).toBe(true);
    expect(mentions('cathedral', 'cat')).toBe(false);
    expect(mentions('cathedral cat.', 'cat')).toBe(true);
    expect(mentions('私は東京に住む', '東京')).toBe(true);
    expect(mentions('anything', ' ')).toBe(false);
  });

  it('gives "always" entries room first and keeps to its share of the memory', () => {
    const big = 'word '.repeat(700); // ~1000 tokens; the share of 4096 is ~819
    const entries = [entry({ keys: ['a'], content: 'x '.repeat(1000) }), entry({ keys: ['a'], content: 'small' }), entry({ always: true, content: 'base' }), entry({ always: true, content: big })];
    expect(activeLore(entries, ['a'], 4096).map((e) => e.content.slice(0, 5).trim())).toEqual(['x x x', 'small', 'base']);
    expect(activeLore([entry({ keys: ['a'], enabled: false })], ['a'], 4096)).toEqual([]);
  });

  it('follows the four rules for secondary keywords', () => {
    const extraJson = (selectiveLogic: number, selective = true) => JSON.stringify({ world: { keysecondary: ['night', 'storm'], selective, selectiveLogic } });
    const used = (text: string, logic: number, selective?: boolean) =>
      activeLore([entry({ keys: ['port'], extraJson: extraJson(logic, selective) })], [text], 4096).length === 1;
    const texts = ['port', 'port at night', 'port, night, storm', 'night storm'];
    expect(texts.map((t) => used(t, 0))).toEqual([false, true, true, false]); // any
    expect(texts.map((t) => used(t, 1))).toEqual([true, true, false, false]); // not all
    expect(texts.map((t) => used(t, 2))).toEqual([true, false, false, false]); // none
    expect(texts.map((t) => used(t, 3))).toEqual([false, false, true, false]); // all
    expect(texts.map((t) => used(t, 3, false))).toEqual([true, true, true, false]); // switched off
    // From a card, and an "always" entry needs no keywords at all.
    const card = JSON.stringify({ card: { secondary_keys: ['night'], selective: true } });
    expect(activeLore([entry({ keys: ['port'], extraJson: card })], ['port'], 4096)).toEqual([]);
    expect(activeLore([entry({ always: true, extraJson: card })], ['port'], 4096)).toHaveLength(1);
  });

  it('adds entries from the character and the chat only when they come up', async () => {
    const s = await setup();
    const own = await rp.saveLorebook(s.db, null, { name: 'Ship', entries: [entry({ keys: ['engine'], content: 'The engine is called Bess.' })] });
    const extra = await rp.saveLorebook(s.db, null, { name: 'Port', entries: [entry({ keys: ['port'], content: 'The port is closed.' })] });
    await rp.linkLorebooks(s.db, 'character', s.mira.id, [own]);
    const chat = await repo.createChat(s.db, { modelId: 'm', partnerId: s.mira.id });
    await rp.linkLorebooks(s.db, 'chat', chat.id, [extra, own]);
    expect(await rp.loreForChat(s.db, chat.id)).toHaveLength(2); // a book linked twice counts once
    await say(s, chat.id, 'hello');
    expect(s.engine.systemPrompt).not.toContain('Bess');
    await say(s, chat.id, 'How is the engine?');
    expect(s.engine.systemPrompt).toContain('Good to know:\nThe engine is called Bess.');
    expect(s.engine.systemPrompt).not.toContain('port is closed');
    await rp.deleteLorebook(s.db, own);
    expect(await rp.linkedLorebooks(s.db, 'character', s.mira.id)).toEqual([]);
  });
});

describe('pins and summaries', () => {
  async function longChat(s: Setup, exchanges: number) {
    const chat = await repo.createChat(s.db, { modelId: 'm', partnerId: s.mira.id, personaId: s.sam.id });
    for (let i = 0; i < exchanges; i++) await say(s, chat.id, `message ${i}`);
    return chat;
  }
  const fresh = async (s: Setup, id: string) => ({ chat: (await repo.getChat(s.db, id))!, turns: await repo.loadTurns(s.db, id) });

  it('the summary replaces the turns it covers, and pinned ones stay word for word', async () => {
    const s = await setup((t) => (t.includes('updated summary') ? 'Sam came aboard.' : `re: ${t}`));
    const chat = await longChat(s, 8);
    let now = await fresh(s, chat.id);
    await repo.setMessagePinned(s.db, activeMessage(now.turns[1])!.id, true);
    expect(await summarise(s.deps, now.chat, now.turns)).toBe(true);
    const asked = s.engine.sent[s.engine.sent.length - 1];
    expect(asked).toContain('Sam: message 0');
    expect(asked).toContain('Mira: re: message 0');
    expect(asked).not.toContain('message 7');

    now = await fresh(s, chat.id);
    expect(now.chat.summary).toBe('Sam came aboard.');
    const left = now.turns.filter((t) => t.position > now.chat.summaryUntil!);
    expect(left.length).toBeGreaterThanOrEqual(KEEP_TURNS);
    expect(left[0].role).toBe('user');

    await say(s, chat.id, 'and now?');
    expect(s.engine.systemPrompt).toContain('What happened so far:\nSam came aboard.');
    expect(s.engine.systemPrompt).toContain('Never forget these earlier messages:\nSam: message 0');
    expect(s.engine.context[0].content).toBe(activeMessage(left[0])!.content);

    // Emptying the summary gives the model the whole chat back.
    await repo.setChatSummary(s.db, chat.id, '  ', now.chat.summaryUntil);
    await say(s, chat.id, 'again');
    expect(s.engine.context[0].content).toBe('message 0');
  });

  it('folds the old summary into the next one, and reads a long chat in pieces', async () => {
    const s = await setup((t) => (t.includes('updated summary') ? `S${s.engine.sent.length}` : 'ok '.repeat(900)));
    const chat = await longChat(s, 9);
    let now = await fresh(s, chat.id);
    const before = s.engine.sent.length;
    await summarise(s.deps, now.chat, now.turns);
    const asked = s.engine.sent.slice(before);
    expect(asked.length).toBeGreaterThan(1);
    expect(asked[1]).toContain(`Summary so far:\nS${before + 1}`);
    now = await fresh(s, chat.id);
    expect(now.chat.summary).toBe(`S${s.engine.sent.length}`);
    expect(await turnsToSummarise(now.chat, now.turns)).toEqual([]);
    await expect(summarise(s.deps, now.chat, now.turns)).rejects.toThrow(/nothing to summarise/);
  });

  it('stopping or failing keeps the old summary', async () => {
    const s = await setup();
    const chat = await longChat(s, 8);
    await repo.setChatSummary(s.db, chat.id, 'old', null);
    const now = await fresh(s, chat.id);
    const abort = new AbortController();
    abort.abort();
    expect(await summarise({ ...s.deps, signal: abort.signal }, now.chat, now.turns)).toBe(false);
    s.engine.failNext = new Error('boom');
    await expect(summarise(s.deps, now.chat, now.turns)).rejects.toThrow('boom');
    expect((await repo.getChat(s.db, chat.id))).toMatchObject({ summary: 'old', summaryUntil: null });
  });

  it('summarising frees chat memory', async () => {
    const s = await setup((t) => (t.includes('updated summary') ? 'Short.' : 'long reply '.repeat(60)));
    const chat = await longChat(s, 10);
    let now = await fresh(s, chat.id);
    const before = await memoryUse(s.db, now.chat, now.turns, 4096);
    await summarise(s.deps, now.chat, now.turns);
    now = await fresh(s, chat.id);
    expect(await memoryUse(s.db, now.chat, now.turns, 4096)).toBeLessThan(before * 0.6);
  });
});

it('remembers which model wrote a reply, after it is renamed or deleted', async () => {
  const s = await setup();
  const chat = await repo.createChat(s.db, { modelId: 'm', partnerId: s.mira.id });
  await say(s, chat.id, 'one');
  await repo.removeModel(s.db, 'm');
  const turns = await repo.loadTurns(s.db, chat.id);
  expect(turns.map((t) => activeMessage(t)!.modelName)).toEqual([null, null, 'M']); // greeting, user, reply

  await repo.addModel(s.db, { name: 'Other', source: 'catalog', catalogId: 'o', filePath: '/o', sizeBytes: 1 });
  await s.manager.ensureLoaded({ id: 'o', name: 'Other', filePath: '/o' });
  await say(s, chat.id, 'two');
  const copy = await repo.loadTurns(s.db, await repo.copyChat(s.db, chat.id));
  expect(copy.map((t) => activeMessage(t)!.modelName)).toEqual([null, null, 'M', null, 'Other']);
});

it('tries a query again when expo-sqlite loses its statement, and only then', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  const lost = new Error("Call to function 'NativeDatabase.prepareAsync' has been rejected.\n→ Caused by: Cannot convert provided JavaScriptObject to the SharedObject, because it doesn't contain valid id");
  const broken = new Error("Call to function 'NativeDatabase.prepareAsync' has been rejected.\n→ Caused by: Error code 1: no such table: x");
  const runAsync = jest.fn().mockRejectedValueOnce(lost).mockResolvedValueOnce({ changes: 1 });
  expect(await reliable({ ...rawMemoryDb(), runAsync }).runAsync('x', [])).toEqual({ changes: 1 });
  expect(runAsync).toHaveBeenCalledTimes(2);
  const released = new Error("Call to function 'NativeDatabase.prepareAsync' has been rejected.\n→ Caused by: The 2nd argument cannot be cast to type expo.modules.sqlite.NativeStatement (received class java.lang.Integer)\n→ Caused by: Cannot use shared object that was already released");
  const later = jest.fn().mockRejectedValueOnce(released).mockResolvedValueOnce({ changes: 1 });
  expect(await reliable({ ...rawMemoryDb(), runAsync: later }).runAsync('x', [])).toEqual({ changes: 1 });
  const always = jest.fn().mockRejectedValue(lost);
  await expect(reliable({ ...rawMemoryDb(), runAsync: always }).runAsync('x', [])).rejects.toBe(lost);
  expect(always).toHaveBeenCalledTimes(4);
  const wrong = jest.fn().mockRejectedValue(broken);
  await expect(reliable({ ...rawMemoryDb(), runAsync: wrong }).runAsync('x', [])).rejects.toBe(broken);
  expect(wrong).toHaveBeenCalledTimes(1);
});

it('saves that overlap wait for each other, and one that fails undoes only itself', async () => {
  const { db } = await setup();
  const chat = await repo.createChat(db, { modelId: 'm' });
  const entries = Array.from({ length: 20 }, () => ({ name: '', keys: ['k'], content: 'c', enabled: true, always: false, extraJson: '{"world":{"depth":2}}' }));
  const [book, failed, turn] = await Promise.allSettled([
    rp.saveLorebook(db, null, { name: 'B', entries }),
    rp.linkLorebooks(db, 'chat', chat.id, ['no such book']),
    repo.addTurn(db, chat.id, 'user', 'hello'),
  ]);
  expect([book.status, failed.status, turn.status]).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  const saved = await rp.getLorebook(db, (book as PromiseFulfilledResult<string>).value);
  expect(saved!.entries).toHaveLength(20);
  expect(saved!.entries[0].extraJson).toBe('{"world":{"depth":2}}');
  expect(await repo.loadTurns(db, chat.id)).toHaveLength(1);
});

describe('copies and branches', () => {
  it('copies every version and setting, under new ids', async () => {
    const s = await setup();
    const chat = await repo.createChat(s.db, { modelId: 'm', partnerId: s.mira.id, personaId: s.sam.id });
    await say(s, chat.id, 'one');
    await say(s, chat.id, 'two');
    const turns = await repo.loadTurns(s.db, chat.id);
    await repo.setChatSummary(s.db, chat.id, 'sum', turns[2].position);

    const copy = await repo.copyChat(s.db, chat.id);
    const copied = await repo.loadTurns(s.db, copy);
    expect(copied.map((t) => activeMessage(t)!.content)).toEqual(turns.map((t) => activeMessage(t)!.content));
    expect(copied.some((t) => turns.some((o) => o.id === t.id))).toBe(false);
    expect(await repo.getChat(s.db, copy)).toMatchObject({ title: 'one (copy)', summary: 'sum', summaryUntil: copied[2].position });
    expect((await repo.getChatMembers(s.db, copy)).partner.id).toBe(s.mira.id);

    // A branch from before the summary's end must not know what came later.
    const branch = await repo.copyChat(s.db, chat.id, turns[1].id);
    expect(await repo.loadTurns(s.db, branch)).toHaveLength(2);
    expect(await repo.getChat(s.db, branch)).toMatchObject({ title: 'one (branch)', summary: null, summaryUntil: null });
    await repo.deleteChat(s.db, chat.id);
    expect(await repo.loadTurns(s.db, copy)).toHaveLength(5);
  });

  it('keeps the summary when the last turn it covers was deleted', async () => {
    const s = await setup();
    const chat = await repo.createChat(s.db, { modelId: 'm' });
    for (const text of ['one', 'two', 'three']) await say(s, chat.id, text);
    const turns = await repo.loadTurns(s.db, chat.id);
    await repo.setChatSummary(s.db, chat.id, 'sum', turns[3].position);
    await repo.deleteMessage(s.db, turns[3].messages[0].id);

    const copy = await repo.copyChat(s.db, chat.id);
    expect(await repo.getChat(s.db, copy)).toMatchObject({ summary: 'sum', summaryUntil: turns[3].position });
    const later = await repo.copyChat(s.db, chat.id, turns[4].id);
    expect((await repo.getChat(s.db, later))!.summary).toBe('sum');
    const earlier = await repo.copyChat(s.db, chat.id, turns[1].id);
    expect((await repo.getChat(s.db, earlier))!.summary).toBeNull();
  });

  it('a branch remembers where it came from, until that chat is deleted', async () => {
    const s = await setup();
    const chat = await repo.createChat(s.db, { modelId: 'm' });
    await say(s, chat.id, 'one');
    const branch = await repo.copyChat(s.db, chat.id, (await repo.loadTurns(s.db, chat.id))[1].id);
    expect((await repo.getChat(s.db, branch))!.parentId).toBe(chat.id);
    expect((await repo.getChat(s.db, await repo.copyChat(s.db, chat.id)))!.parentId).toBeNull();
    await repo.deleteChat(s.db, chat.id);
    expect((await repo.getChat(s.db, branch))!.parentId).toBeNull();
    expect(await repo.loadTurns(s.db, branch)).toHaveLength(2);
  });

  it('finds chats by name or message, treating % and _ as text, and lists pinned first', async () => {
    const s = await setup();
    const a = await repo.createChat(s.db, { modelId: 'm' });
    await say(s, a.id, '100% sure_thing');
    const b = await repo.createChat(s.db, { modelId: 'm' });
    await say(s, b.id, 'other');
    expect([...(await repo.searchChats(s.db, '0% S'))]).toEqual([a.id]);
    expect((await repo.searchChats(s.db, 'e_t')).size).toBe(1);
    expect((await repo.searchChats(s.db, 'x_y')).size).toBe(0);
    await repo.setChatPinned(s.db, a.id, true);
    expect((await repo.listChats(s.db)).map((c) => c.id)).toEqual([a.id, b.id]);
  });
});

describe('replies cut off at the limit', () => {
  it('can be continued, as can finished ones', async () => {
    const s = await setup(() => 'alpha beta');
    const chat = await repo.createChat(s.db, { modelId: 'm' });
    s.engine.cutNext = true;
    await say(s, chat.id, 'q');
    let turns = await repo.loadTurns(s.db, chat.id);
    expect(activeMessage(turns[1])).toMatchObject({ status: 'stopped', error: CUT_NOTE });
    for (const _ of [1, 2]) await continueReply(s.deps, chat, await repo.loadTurns(s.db, chat.id), turns[1].id);
    turns = await repo.loadTurns(s.db, chat.id);
    expect(activeMessage(turns[1])).toMatchObject({ status: 'complete', error: null, content: 'alpha betaalpha betaalpha beta' });
  });

  it('recognises them', () => {
    const long = 'word '.repeat(800);
    expect(looksCut(`${long}of a lost`, 500)).toBe(true);
    expect(looksCut(`${long}the end.`, 500)).toBe(false);
    expect(looksCut('Short, no full stop', 5)).toBe(false);
    expect(looksCut('done.', 1024)).toBe(true);
  });

  it('a dropped connection keeps what arrived', async () => {
    const s = await setup();
    const chat = await repo.createChat(s.db, { modelId: 'm' });
    s.engine.send = async (_t, onToken) => {
      onToken('half a ');
      throw new EngineError('lost', 'CONNECTION');
    };
    await say(s, chat.id, 'q');
    expect(activeMessage((await repo.loadTurns(s.db, chat.id))[1])).toMatchObject({ status: 'stopped', content: 'half a ', error: 'lost' });
  });
});
