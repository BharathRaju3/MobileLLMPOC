/** Sorting and filtering of the app's lists. Pure, so it is unit-tested. */
import { creatorOf, tagsOf } from '@/formats/cards';
import type { Character, ChatListItem, Lorebook, TextItem } from '@/types/ChatTypes';

export type ListName = 'chats' | 'characters' | 'personas' | 'lorebooks' | 'scenarios' | 'system_prompts' | 'prompts';
export type Sort = 'recent' | 'name' | 'character' | 'newest' | 'oldest' | 'edited' | 'size';

export const SORT_LABELS: Record<Sort, string> = {
  recent: 'Last used',
  name: 'Name, A to Z',
  character: 'Character, A to Z',
  newest: 'Newest first',
  oldest: 'Oldest first',
  edited: 'Last changed',
  size: 'Most entries',
};

const TEXT_SORTS: Sort[] = ['name', 'newest', 'oldest', 'edited'];
/** What each list can be sorted by. The first is the default. */
export const SORTS: Record<ListName, Sort[]> = {
  chats: ['recent', 'name', 'character', 'newest', 'oldest'],
  characters: ['name', 'recent', 'newest', 'oldest', 'edited'],
  personas: ['name', 'newest', 'oldest', 'edited'],
  lorebooks: ['name', 'newest', 'oldest', 'edited', 'size'],
  scenarios: TEXT_SORTS,
  system_prompts: TEXT_SORTS,
  prompts: TEXT_SORTS,
};

export type Sorts = Partial<Record<ListName, Sort>>;

export function parseSorts(json: string | null): Sorts {
  const sorts: Sorts = {};
  try {
    const saved = JSON.parse(json ?? '{}') as Record<string, Sort>;
    for (const list of Object.keys(SORTS) as ListName[]) if (SORTS[list].includes(saved?.[list])) sorts[list] = saved[list];
  } catch {
    // Damaged: the defaults do.
  }
  return sorts;
}

export interface Sortable {
  name: string;
  builtin?: boolean;
  createdAt: number;
  updatedAt: number;
  /** For 'recent', 'character' and 'size'. */
  usedAt?: number;
  character?: string;
  size?: number;
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

/** Sorted by what `of` says about each item. Built-in ones stay on top; equal ones keep their order. */
export function sortBy<T>(items: T[], sort: Sort, of: (item: T) => Sortable): T[] {
  const compare: Record<Sort, (a: Sortable, b: Sortable) => number> = {
    recent: (a, b) => (b.usedAt ?? 0) - (a.usedAt ?? 0),
    name: (a, b) => byName(a.name, b.name),
    character: (a, b) => byName(a.character ?? '', b.character ?? ''),
    newest: (a, b) => b.createdAt - a.createdAt,
    oldest: (a, b) => a.createdAt - b.createdAt,
    edited: (a, b) => b.updatedAt - a.updatedAt,
    size: (a, b) => (b.size ?? 0) - (a.size ?? 0),
  };
  return items
    .map((item) => ({ item, key: of(item) }))
    .sort((a, b) => Number(b.key.builtin ?? false) - Number(a.key.builtin ?? false) || compare[sort](a.key, b.key))
    .map((x) => x.item);
}

/** One thing a list can be narrowed down to. */
export interface Filter<T> {
  id: string;
  title: string;
  /** What kind of filter it is, e.g. "Tag". */
  group: string;
  test: (item: T) => boolean;
}

/** A filter for each value that some items have and others don't, by name. */
function filtersFor<T>(items: T[], group: string, valuesOf: (item: T) => { id: string; title: string }[]): Filter<T>[] {
  const counts = new Map<string, { title: string; count: number }>();
  for (const item of items) {
    // Once per item, however often it has the value, and spelled as first seen.
    for (const [id, title] of new Map(valuesOf(item).map((v) => [v.id, v.title]))) {
      const seen = counts.get(id);
      counts.set(id, { title: seen?.title ?? title, count: (seen?.count ?? 0) + 1 });
    }
  }
  return [...counts]
    .filter(([, v]) => v.count < items.length)
    .sort(([, a], [, b]) => byName(a.title, b.title))
    .map(([id, v]) => ({ id: `${group}:${id}`, title: v.title, group, test: (item: T) => valuesOf(item).some((x) => x.id === id) }));
}
const word = (text: string) => (text ? [{ id: text.toLowerCase(), title: text }] : []);

export const chatFilters = (chats: ChatListItem[], characters: Character[], modelName: (id: string | null) => string | null): Filter<ChatListItem>[] => {
  const names = new Map(characters.map((c) => [c.id, c.name]));
  return [
    ...filtersFor(chats, 'Character', (c) => (names.has(c.partnerId) ? [{ id: c.partnerId, title: names.get(c.partnerId)! }] : [])),
    ...filtersFor(chats, 'Model', (c) => [{ id: c.modelId ?? '', title: modelName(c.modelId) ?? 'Model removed' }]),
    ...filtersFor(chats, 'Kind', (c) => (c.parentId ? [{ id: 'branch', title: 'Branches' }] : [])),
  ];
};

export const characterFilters = (characters: Character[]): Filter<Character>[] => [
  ...filtersFor(characters, 'Tag', (c) => tagsOf(c.cardJson).flatMap(word)),
  ...filtersFor(characters, 'Author', (c) => word(creatorOf(c.cardJson).author)),
];

export const lorebookFilters = (books: Lorebook[]): Filter<Lorebook>[] => filtersFor(books, 'Author', (b) => word(b.author));

/** When each character was last chatted with. */
export function lastUsed(chats: ChatListItem[]): Map<string, number> {
  const used = new Map<string, number>();
  for (const c of chats) used.set(c.partnerId, Math.max(used.get(c.partnerId) ?? 0, c.updatedAt));
  return used;
}

export const containsWords = (text: string, query: string): boolean => {
  const low = text.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((w) => low.includes(w));
};

export const textContent = (t: TextItem) => `${t.name}\n${t.content}`;
