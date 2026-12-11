/**
 * Import and export of characters, lorebooks and chats. The formats are in
 * src/formats; this is the part that touches files and the database.
 */
import { avatarFromCard, deleteAvatar, pictureAsPng } from '@/characters/avatar';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import * as rp from '@/db/roleplay';
import { pickFile, safeFileName, saveFile } from '@/files';
import { fromBase64, fromUtf8 } from '@/formats/bytes';
import { buildCardJson, cardPng, lorebookJson, missingFields, parseCard, parseLorebook, type LorebookDraft } from '@/formats/cards';
import { isPng } from '@/formats/png';
import { useLibrary } from '@/state/library';
import { activeMessage, type Character } from '@/types/ChatTypes';

/** The most text one field of a character can hold, in the editor and on import. */
export const MAX_DEFINITION = 12000;
export const MAX_NAME = 40;

export interface ImportedCharacter {
  id: string;
  /** Shown on the new character's page: what is missing or was changed. */
  note: string;
}

/** Null when the user cancels. Throws with a message for the user when the file is no good. */
export async function importCharacter(): Promise<ImportedCharacter | null> {
  const file = await pickFile(['application/json', 'image/png', 'application/octet-stream', 'text/plain']);
  if (!file) return null;
  let avatarUri: string | null = null;
  try {
    const card = parseCard(file.bytes);
    if (isPng(file.bytes)) avatarUri = await avatarFromCard(file.uri).catch(() => null); // the text matters more
    const db = await getDb();
    const fields = { definition: card.definition, greeting: card.greeting, scenario: card.scenario, examples: card.examples };
    const tooLong = Object.values(fields).some((f) => f.length > MAX_DEFINITION);
    const cut = (text: string) => text.slice(0, MAX_DEFINITION);
    const character = await repo.createCharacter(db, {
      kind: 'assistant',
      name: card.name.slice(0, MAX_NAME),
      definition: cut(fields.definition),
      greeting: cut(fields.greeting),
      scenario: cut(fields.scenario),
      examples: cut(fields.examples),
      avatarUri,
      systemPromptId: card.systemPrompt
        ? await rp.saveText(db, 'system_prompts', null, `${card.name.slice(0, MAX_NAME)}'s system prompt`, cut(card.systemPrompt))
        : null,
      cardJson: card.cardJson,
    });
    avatarUri = null; // the character's now
    if (card.lorebook?.entries.length) {
      await rp.linkLorebooks(db, 'character', character.id, [await rp.saveLorebook(db, null, card.lorebook)]);
    }
    await useLibrary.getState().refresh();

    const missing = missingFields(card);
    const notes = [`${character.name} was imported.`];
    if (missing.length) notes.push(`The card has no ${missing.join(', no ')}: you can add it below.`);
    if (tooLong) notes.push(`Some text was longer than ${MAX_DEFINITION} characters and was cut.`);
    if (card.lorebook?.entries.length) notes.push(`Its lorebook came along (${card.lorebook.entries.length} entries).`);
    if (card.systemPrompt) notes.push('It brought its own system prompt.');
    return { id: character.id, note: notes.join(' ') };
  } finally {
    await deleteAvatar(avatarUri);
    await file.done();
  }
}

async function characterLore(characterId: string): Promise<LorebookDraft | null> {
  const db = await getDb();
  const books = await Promise.all((await rp.linkedLorebooks(db, 'character', characterId)).map((id) => rp.getLorebook(db, id)));
  const found = books.filter((b) => b !== null);
  if (!found.length) return null;
  return { name: found.map((b) => b.name).join(', '), entries: found.flatMap((b) => b.entries) }; // a card holds one book
}

/** Save a character as a V2 card. `png` needs a picture to put it in. Resolves to false when cancelled. */
export async function exportCharacter(c: Character, format: 'png' | 'json'): Promise<boolean> {
  const db = await getDb();
  const systemPrompt = (await rp.getText(db, 'system_prompts', c.systemPromptId))?.content ?? '';
  const json = buildCardJson(c, systemPrompt, await characterLore(c.id));
  if (format === 'json') return saveFile(c.name, 'application/json', json);
  if (!c.avatarUri) throw new Error('Give the character a picture first, or export it as JSON.');
  return saveFile(c.name, 'image/png', cardPng(fromBase64(await pictureAsPng(c.avatarUri)), json));
}

/** Resolves to the new lorebook's id, or null when cancelled. */
export async function importLorebook(): Promise<string | null> {
  const file = await pickFile(['application/json', 'application/octet-stream', 'text/plain']);
  if (!file) return null;
  try {
    const id = await rp.saveLorebook(await getDb(), null, parseLorebook(fromUtf8(file.bytes), file.name));
    await useLibrary.getState().refresh();
    return id;
  } finally {
    await file.done();
  }
}

export async function exportLorebook(id: string): Promise<boolean> {
  const book = await rp.getLorebook(await getDb(), id);
  if (!book) throw new Error('This lorebook no longer exists.');
  return saveFile(book.name, 'application/json', lorebookJson(book.name, book.entries));
}

/** Save a chat as readable text (PRD B7). */
export async function exportChat(chatId: string): Promise<boolean> {
  const db = await getDb();
  const chat = await repo.getChat(db, chatId);
  if (!chat) throw new Error('This chat no longer exists.');
  const members = await repo.getChatMembers(db, chatId);
  const names = new Map((await repo.listCharacters(db)).map((c) => [c.id, c.name]));
  const lines = (await repo.loadTurns(db, chatId)).flatMap((turn) => {
    const text = activeMessage(turn)?.content.trim();
    const author = names.get(turn.characterId ?? '') ?? (turn.role === 'user' ? members.user.name : members.partner.name);
    return text ? [`${author}:\n${text}`] : [];
  });
  return saveFile(safeFileName(chat.title), 'text/plain', `${[chat.title, ...lines].join('\n\n')}\n`);
}
