/**
 * Import and export of characters, lorebooks and chats. The formats are in
 * src/formats; this is the part that touches files and the database.
 */
import { avatarFromCard, deleteAvatar, pictureAsPng } from '@/characters/avatar';
import { excerpt } from '@/chat/generate';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import * as rp from '@/db/roleplay';
import { pdfFrom, pickFile, safeFileName, saveFile, savePdf, saveZip, withTemporaryFile } from '@/files';
import { fromBase64, fromUtf8 } from '@/formats/bytes';
import { buildCardJson, cardPng, FormatError, isLorebook, lorebookJson, missingFields, parseCard, parseLorebook, type LorebookDraft } from '@/formats/cards';
import { chatPage, chatText, type ChatDocument } from '@/formats/chatDocument';
import { isPng } from '@/formats/png';
import { isZip, zipEntries } from '@/formats/zip';
import { useLibrary } from '@/state/library';
import { activeMessage, type Character, type Turn } from '@/types/ChatTypes';

/** The most text one field of a character can hold, in the editor and on import. */
export const MAX_DEFINITION = 12000;
export const MAX_NAME = 40;

/** What an import brought. */
export type Imported =
  | { kind: 'character'; id: string; /** Shown on its page: what is missing or was changed. */ note: string }
  | { kind: 'lorebook'; id: string }
  /** From a ZIP. `failed`: why, file by file. */
  | { kind: 'many'; characters: number; lorebooks: number; failed: string[] };

const JSON_TYPES = ['application/json', 'application/octet-stream', 'text/plain'];
const ZIP_TYPES = ['application/zip', 'application/x-zip-compressed'];

async function saveCard(bytes: Uint8Array, uri: string | null): Promise<Extract<Imported, { kind: 'character' }>> {
  let avatarUri: string | null = null;
  try {
    const card = parseCard(bytes);
    if (uri && isPng(bytes)) avatarUri = await avatarFromCard(uri).catch(() => null); // the text matters more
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

    const missing = missingFields(card);
    const notes = [`${character.name} was imported.`];
    if (missing.length) notes.push(`The card has no ${missing.join(', no ')}: you can add it below.`);
    if (tooLong) notes.push(`Some text was longer than ${MAX_DEFINITION} characters and was cut.`);
    if (card.lorebook?.entries.length) notes.push(`Its lorebook came along (${card.lorebook.entries.length} entries).`);
    if (card.systemPrompt) notes.push('It brought its own system prompt.');
    return { kind: 'character', id: character.id, note: notes.join(' ') };
  } finally {
    await deleteAvatar(avatarUri);
  }
}

const saveBook = async (bytes: Uint8Array, name: string): Promise<Extract<Imported, { kind: 'lorebook' }>> => ({
  kind: 'lorebook',
  id: await rp.saveLorebook(await getDb(), null, parseLorebook(fromUtf8(bytes), name)),
});

/** Every card and lorebook in a ZIP. A bad one doesn't stop the others. */
async function importZip(zip: Uint8Array): Promise<Extract<Imported, { kind: 'many' }>> {
  const entries = zipEntries(zip);
  if (!entries.length) throw new FormatError('There are no characters or lorebooks in this ZIP file. Exported chats are for reading, and can\'t be imported.');
  const result = { kind: 'many' as const, characters: 0, lorebooks: 0, failed: [] as string[] };
  for (const entry of entries) {
    try {
      const bytes = entry.read();
      if (!isPng(bytes) && isLorebook(fromUtf8(bytes))) {
        await saveBook(bytes, entry.name);
        result.lorebooks++;
      } else if (isPng(bytes)) {
        await withTemporaryFile('card.png', bytes, (uri) => saveCard(bytes, uri));
        result.characters++;
      } else {
        await saveCard(bytes, null);
        result.characters++;
      }
    } catch (e) {
      result.failed.push(`${entry.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return result;
}

/**
 * Let the user pick a character card, a lorebook (`expected` says which), or a
 * ZIP with any number of both. Null when they cancel. Throws with a message for
 * the user when the file is no good.
 */
export async function importFile(expected: 'character' | 'lorebook'): Promise<Imported | null> {
  const file = await pickFile([...JSON_TYPES, ...ZIP_TYPES, ...(expected === 'character' ? ['image/png'] : [])]);
  if (!file) return null;
  try {
    if (isZip(file.bytes)) return await importZip(file.bytes);
    return await (expected === 'character' ? saveCard(file.bytes, file.uri) : saveBook(file.bytes, file.name));
  } finally {
    await file.done();
    await useLibrary.getState().refresh();
  }
}

// --------------------------------------------------------------- export -----

async function characterLore(characterId: string): Promise<LorebookDraft | null> {
  const db = await getDb();
  const books = await Promise.all((await rp.linkedLorebooks(db, 'character', characterId)).map((id) => rp.getLorebook(db, id)));
  const found = books.filter((b) => b !== null);
  if (!found.length) return null;
  // A card holds one book.
  return {
    name: found.map((b) => b.name).join(', '),
    author: [...new Set(found.map((b) => b.author).filter(Boolean))].join(', '),
    info: found.map((b) => b.info).filter(Boolean).join('\n\n'),
    entries: found.flatMap((b) => b.entries),
  };
}

async function characterJson(c: Character): Promise<string> {
  const systemPrompt = (await rp.getText(await getDb(), 'system_prompts', c.systemPromptId))?.content ?? '';
  return buildCardJson(c, systemPrompt, await characterLore(c.id));
}
const characterPng = async (c: Character) => cardPng(fromBase64(await pictureAsPng(c.avatarUri!)), await characterJson(c));

/** Save a character as a V2 card. `png` needs a picture to put it in. Resolves to false when cancelled. */
export async function exportCharacter(c: Character, format: 'png' | 'json'): Promise<boolean> {
  if (format === 'json') return saveFile(c.name, 'application/json', await characterJson(c));
  if (!c.avatarUri) throw new Error('Give the character a picture first, or export it as JSON.');
  return saveFile(c.name, 'image/png', await characterPng(c));
}

/** Several characters as one ZIP: with a picture as PNG, the others as JSON. */
export async function exportCharacters(characters: Character[]): Promise<boolean> {
  if (characters.length === 1) return exportCharacter(characters[0], characters[0].avatarUri ? 'png' : 'json');
  return saveZip(
    'Characters',
    characters.map((c) => ({
      name: `${safeFileName(c.name)}.${c.avatarUri ? 'png' : 'json'}`,
      make: () => (c.avatarUri ? characterPng(c) : characterJson(c)),
    })),
  );
}

async function lorebookFile(id: string): Promise<string> {
  const book = await rp.getLorebook(await getDb(), id);
  if (!book) throw new Error('This lorebook no longer exists.');
  return lorebookJson(book);
}

export async function exportLorebooks(books: { id: string; name: string }[]): Promise<boolean> {
  if (books.length === 1) return saveFile(books[0].name, 'application/json', await lorebookFile(books[0].id));
  return saveZip(
    'Lorebooks',
    books.map((b) => ({ name: `${safeFileName(b.name)}.json`, make: () => lorebookFile(b.id) })),
  );
}

async function chatDocument(chatId: string): Promise<ChatDocument> {
  const db = await getDb();
  const chat = await repo.getChat(db, chatId);
  if (!chat) throw new Error('This chat no longer exists.');
  const members = await repo.getChatMembers(db, chatId);
  const names = new Map((await repo.listCharacters(db)).map((c) => [c.id, c.name]));
  const turns = await repo.loadTurns(db, chatId);
  const authorOf = (turn: Turn) => names.get(turn.characterId ?? '') ?? (turn.role === 'user' ? members.user.name : members.partner.name);
  return {
    title: chat.title,
    between: `${members.partner.name} and ${members.user.name}`,
    date: new Date(chat.updatedAt).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' }),
    messages: turns.flatMap((turn) => {
      const content = activeMessage(turn)?.content.trim();
      if (!content) return [];
      const quoted = turn.replyTo ? turns.find((t) => t.id === turn.replyTo) : undefined;
      const text = quoted && excerpt(activeMessage(quoted)?.content ?? '');
      return [{ author: authorOf(turn), isUser: turn.role === 'user', content, replyTo: text ? { author: authorOf(quoted), text } : undefined }];
    }),
  };
}

export type ChatFormat = 'text' | 'pdf';

/** Save chats to read outside the app (PRD B7): one as a file, several as a ZIP. */
export async function exportChats(chats: { id: string; title: string }[], format: ChatFormat): Promise<boolean> {
  if (chats.length === 1) {
    const doc = await chatDocument(chats[0].id);
    const name = safeFileName(doc.title);
    return format === 'pdf' ? savePdf(name, chatPage(doc)) : saveFile(name, 'text/plain', chatText(doc));
  }
  return saveZip(
    'Chats',
    chats.map((c) => ({
      name: `${safeFileName(c.title)}.${format === 'pdf' ? 'pdf' : 'txt'}`,
      make: async () => {
        const doc = await chatDocument(c.id);
        return format === 'pdf' ? pdfFrom(chatPage(doc)) : chatText(doc);
      },
    })),
  );
}
