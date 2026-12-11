/** Sorting and filtering, ZIP files, and the size of the floating picture. */
import { zipSync } from 'fflate';

import { buildCardJson, creatorOf, isLorebook, lorebookJson, parseCard, parseLorebook, tagsOf, withCreator } from '@/formats/cards';
import { toUtf8 } from '@/formats/bytes';
import { isZip, zipEntries, zipWriter } from '@/formats/zip';
import { characterFilters, chatFilters, containsWords, lastUsed, parseSorts, sortBy } from '@/state/lists';
import type { Character, ChatListItem } from '@/types/ChatTypes';

const item = (name: string, createdAt: number, more = {}) => ({ name, createdAt, updatedAt: createdAt, ...more });
const names = (items: { name: string }[]) => items.map((i) => i.name);

it('sorts, with the built-in one always first', () => {
  const items = [item('chapter 10', 3), item('Chapter 2', 1), item('assistant', 0, { builtin: true }), item('Álva', 2)];
  expect(names(sortBy(items, 'name', (i) => i))).toEqual(['assistant', 'Álva', 'Chapter 2', 'chapter 10']);
  expect(names(sortBy(items, 'newest', (i) => i))).toEqual(['assistant', 'chapter 10', 'Álva', 'Chapter 2']);
  expect(names(sortBy(items, 'oldest', (i) => i))).toEqual(['assistant', 'Chapter 2', 'Álva', 'chapter 10']);
  expect(names(items)[0]).toBe('chapter 10'); // the list itself is left alone
  expect(parseSorts('{"chats":"name","prompts":"size","x":"name"}')).toEqual({ chats: 'name' });
  for (const bad of [null, 'x', 'null', '[]']) expect(parseSorts(bad)).toEqual({});
  expect(containsWords('The Sunken Isles', 'isles sunk')).toBe(true);
  expect(containsWords('The Sunken Isles', 'isles moon')).toBe(false);
});

const character = (name: string, card: object | null): Character =>
  ({ id: name, kind: 'assistant', name, definition: '', cardJson: card && JSON.stringify(card), builtin: false, createdAt: 0, updatedAt: 0 }) as unknown as Character;

it('offers only filters that narrow the list down', () => {
  const all = [character('Mira', { tags: ['Pirate', 'sea'], creator: 'Sam' }), character('Bo', { tags: ['pirate'], creator: '' }), character('Cy', null)];
  const filters = characterFilters(all);
  expect(filters.map((f) => `${f.group} ${f.title}`)).toEqual(['Tag Pirate', 'Tag sea', 'Author Sam']);
  expect(names(all.filter(filters[0].test))).toEqual(['Mira', 'Bo']);
  const chat = (id: string, partnerId: string, modelId: string | null) => ({ id, partnerId, modelId, parentId: null, updatedAt: 5 }) as ChatListItem;
  const chats = [chat('1', 'Mira', 'g'), chat('2', 'Bo', 'g')];
  expect(chatFilters(chats, all, () => 'Gemma').map((f) => f.title)).toEqual(['Bo', 'Mira']);
  expect(lastUsed(chats).get('Bo')).toBe(5);
});

function zipped(files: [string, string | Uint8Array][]): Uint8Array {
  const parts: Uint8Array[] = [];
  const zip = zipWriter((b) => parts.push(b.slice()));
  for (const [name, content] of files) zip.add(name, content);
  zip.finish();
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

it('a ZIP written piece by piece reads back, with no name twice', () => {
  const big = new Uint8Array(300_000).map((_, i) => i * 7);
  const zip = zipped([
    ['Mira.json', '{"a":"é"}'],
    ['mira.json', '{}'],
    ['Pic.png', big],
    ['Chat.txt', 'not for import'],
  ]);
  expect(isZip(zip)).toBe(true);
  const entries = zipEntries(zip);
  expect(entries.map((e) => e.name)).toEqual(['Mira.json', 'mira (2).json', 'Pic.png']);
  expect(entries[0].read()).toEqual(toUtf8('{"a":"é"}'));
  expect(entries[2].read()).toEqual(big);
});

it('is careful with a ZIP from elsewhere', () => {
  const json = toUtf8('{}');
  const found = (files: Record<string, Uint8Array>) => zipEntries(zipSync(files)).map((e) => e.name);
  expect(found({ '__MACOSX/._a.json': json, '.hidden.json': json, 'deep/er/b.JSON': json, '../../c.png': json, 'd.exe': json })).toEqual(['b.JSON', 'c.png']);
  expect(found({ 'bomb.json': new Uint8Array(21 * 1024 * 1024), 'a.json': json })).toEqual(['a.json']);
  expect(() => zipEntries(zipSync(Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`${i}.json`, json]))))).toThrow('more than 500');
  expect(() => zipEntries(Uint8Array.from([0x50, 0x4b, 3, 4, 1, 2, 3]))).toThrow("can't be read");
  // A size that lies about what is inside.
  const lying = zipSync({ 'a.json': [new Uint8Array(100_000), { level: 9 }] });
  for (let i = 0; i < lying.length - 4; i++) {
    const central = lying[i] === 0x50 && lying[i + 1] === 0x4b && lying[i + 2] === 1 && lying[i + 3] === 2;
    if (central) lying.set([10, 0, 0, 0], i + 24);
  }
  const [entry] = zipEntries(lying);
  let size = 0;
  try {
    size = entry.read().length;
  } catch {
    // Refusing it is as good.
  }
  expect(size).toBeLessThan(1000);
});

it('authors and information go round with a card and a lorebook', () => {
  const card = parseCard(toUtf8(JSON.stringify({ data: { name: 'Mira', creator: 'Sam', creator_notes: '<p>Hi</p>', tags: ['sea', 'sea'] } })));
  expect(creatorOf(card.cardJson)).toEqual({ author: 'Sam', info: '<p>Hi</p>' });
  expect(tagsOf(card.cardJson)).toEqual(['sea']);
  const changed = withCreator(card.cardJson, 'Ann', 'New');
  const again = parseCard(toUtf8(buildCardJson(character('Mira', JSON.parse(changed!)), '', null)));
  expect(creatorOf(again.cardJson)).toEqual({ author: 'Ann', info: 'New' });
  expect(withCreator(null, '', '')).toBeNull();

  const entries = [{ name: 'Port', keys: ['b'], content: 'c', enabled: true, always: false }];
  const book = lorebookJson({ name: 'Isles', author: 'Sam', info: 'About', entries });
  expect(parseLorebook(book, 'x.json')).toMatchObject({ name: 'Isles', author: 'Sam', info: 'About' });
  // Both have a name and a description, so a ZIP has to tell them apart.
  expect(isLorebook(book)).toBe(true);
  expect(isLorebook(buildCardJson(character('Mira', null), '', { name: 'Isles', entries }))).toBe(false);
  expect(isLorebook('nope')).toBe(false);
});
