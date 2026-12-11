import { systemPromptFor } from '@/chat/persona';
import * as repo from '@/db/repo';
import { migrate } from '@/db/schema';
import type { Character } from '@/types/ChatTypes';

import { memoryDb, rawMemoryDb } from './helpers/memoryDb';

const character = (over: Partial<Character>): Character => ({
  id: 'x',
  kind: 'assistant',
  name: 'Assistant',
  definition: '',
  avatarUri: null,
  builtin: true,
  greeting: '',
  scenario: '',
  examples: '',
  systemPromptId: null,
  cardJson: null,
  createdAt: 0,
  updatedAt: 0,
  ...over,
});

describe('migration 2: characters', () => {
  it('gives chats and turns made before characters the built-in Assistant and You', async () => {
    const db = rawMemoryDb();
    // A v1 database with one chat, as the POC left it.
    await migrate(db, 1);
    await db.runAsync("INSERT INTO chats VALUES ('c1', 'Old chat', NULL, NULL, 1, 1)", []);
    await db.runAsync("INSERT INTO turns VALUES ('t1', 'c1', 'user', 'm1', 1)", []);
    await db.runAsync("INSERT INTO turns VALUES ('t2', 'c1', 'assistant', 'm2', 2)", []);

    await migrate(db);

    const members = await repo.getChatMembers(db, 'c1');
    expect(members.partner.id).toBe(repo.BUILTIN_ASSISTANT_ID);
    expect(members.user.id).toBe(repo.BUILTIN_USER_ID);
    const turns = await repo.loadTurns(db, 'c1');
    expect(turns.map((t) => t.characterId)).toEqual([repo.BUILTIN_USER_ID, repo.BUILTIN_ASSISTANT_ID]);
  });
});

describe('characters', () => {
  it('lists built-ins first, then by name', async () => {
    const db = await memoryDb();
    await repo.createCharacter(db, { kind: 'assistant', name: 'zed' });
    await repo.createCharacter(db, { kind: 'assistant', name: 'Ada' });
    await repo.createCharacter(db, { kind: 'user', name: 'Me at work' });
    expect((await repo.listCharacters(db, 'assistant')).map((c) => c.name)).toEqual(['Assistant', 'Ada', 'zed']);
    expect((await repo.listCharacters(db, 'user')).map((c) => c.name)).toEqual(['You', 'Me at work']);
  });

  it('a new chat gets the chosen partner and the default persona; turns record who wrote them', async () => {
    const db = await memoryDb();
    const ada = await repo.createCharacter(db, { kind: 'assistant', name: 'Ada' });
    const me = await repo.createCharacter(db, { kind: 'user', name: 'Sam' });
    await repo.setPref(db, repo.PREF_DEFAULT_PERSONA, me.id);

    const chat = await repo.createChat(db, { modelId: null, partnerId: ada.id });
    const members = await repo.getChatMembers(db, chat.id);
    expect([members.partner.name, members.user.name]).toEqual(['Ada', 'Sam']);

    const user = await repo.addTurn(db, chat.id, 'user', 'hi');
    const reply = await repo.addTurn(db, chat.id, 'assistant', 'hello');
    expect([user.characterId, reply.characterId]).toEqual([me.id, ada.id]);
    expect((await repo.listChats(db))[0].partnerId).toBe(ada.id);
  });

  it('switching a chat partner keeps the author of earlier turns', async () => {
    const db = await memoryDb();
    const ada = await repo.createCharacter(db, { kind: 'assistant', name: 'Ada' });
    const chat = await repo.createChat(db, { modelId: null });
    await repo.addTurn(db, chat.id, 'assistant', 'first');
    await repo.setChatMember(db, chat.id, 'partner', ada.id);
    await repo.addTurn(db, chat.id, 'assistant', 'second');
    const turns = await repo.loadTurns(db, chat.id);
    expect(turns.map((t) => t.characterId)).toEqual([repo.BUILTIN_ASSISTANT_ID, ada.id]);
  });

  it('deleting a character moves its chats to the built-in and keeps its messages', async () => {
    const db = await memoryDb();
    const ada = await repo.createCharacter(db, { kind: 'assistant', name: 'Ada' });
    const me = await repo.createCharacter(db, { kind: 'user', name: 'Sam' });
    await repo.setPref(db, repo.PREF_DEFAULT_PERSONA, me.id);
    const chat = await repo.createChat(db, { modelId: null, partnerId: ada.id });
    await repo.addTurn(db, chat.id, 'assistant', 'hello');

    await repo.deleteCharacter(db, ada.id);
    await repo.deleteCharacter(db, me.id);

    const members = await repo.getChatMembers(db, chat.id);
    expect([members.partner.id, members.user.id]).toEqual([repo.BUILTIN_ASSISTANT_ID, repo.BUILTIN_USER_ID]);
    const [turn] = await repo.loadTurns(db, chat.id);
    expect(turn.characterId).toBeNull();
    expect(turn.messages[0].content).toBe('hello');
    expect(await repo.getPref(db, repo.PREF_DEFAULT_PERSONA)).toBeNull();
  });

  it('refuses to delete a built-in', async () => {
    const db = await memoryDb();
    await repo.deleteCharacter(db, repo.BUILTIN_ASSISTANT_ID);
    expect(await repo.getCharacter(db, repo.BUILTIN_ASSISTANT_ID)).not.toBeNull();
  });

  it('edits a character', async () => {
    const db = await memoryDb();
    await repo.updateCharacter(db, repo.BUILTIN_ASSISTANT_ID, {
      name: ' Max ',
      definition: ' Terse. ',
      avatarUri: 'file:///a.jpg',
    });
    const c = await repo.getCharacter(db, repo.BUILTIN_ASSISTANT_ID);
    expect([c?.name, c?.definition, c?.avatarUri, c?.builtin]).toEqual(['Max', 'Terse.', 'file:///a.jpg', true]);
  });
});

describe('systemPromptFor', () => {
  const you = character({ id: 'you', kind: 'user', name: 'You' });

  it('adds nothing for the untouched built-ins', () => {
    expect(systemPromptFor({ partner: character({}), user: you }, null)).toBeUndefined();
  });

  it('combines character, persona and the chat prompt', () => {
    const partner = character({ name: 'Ada', definition: 'A patient maths tutor.', builtin: false });
    const user = character({ kind: 'user', name: 'Sam', definition: 'A first-year engineering student.' });
    expect(systemPromptFor({ partner, user }, 'Answer in English.')).toBe(
      'You are Ada. A patient maths tutor.\n\n' +
        'You are talking with Sam. About them: A first-year engineering student.\n\n' +
        'Answer in English.',
    );
  });

  it('names a custom character even without a definition', () => {
    expect(systemPromptFor({ partner: character({ name: 'Ada', builtin: false }), user: you }, null)).toBe('You are Ada.');
  });

  it('describes the user without a name when only the definition is set', () => {
    expect(systemPromptFor({ partner: character({}), user: { ...you, definition: 'Likes short answers.' } }, null)).toBe(
      'About the person you are talking with: Likes short answers.',
    );
  });
});
