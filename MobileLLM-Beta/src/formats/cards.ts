/**
 * Character cards and lorebooks in the formats other roleplay apps share:
 *
 *   character: Card V1 (bare fields), V2 and V3 JSON, or a PNG with one inside
 *   lorebook:  World Info JSON, a card's character_book, lorebook_v3
 *
 * Files come from strangers: every field is checked, and nothing in them is run.
 */
import type { Character, LoreEntry } from '@/types/ChatTypes';

import { fromBase64, fromUtf8, toBase64, toUtf8 } from './bytes';
import { isPng, readPngText, writePngText } from './png';

/** The file isn't what was expected; `message` is for the user. */
export class FormatError extends Error {}

type Json = Record<string, unknown>;
export type LoreDraft = Omit<LoreEntry, 'id'>;
export interface LorebookDraft {
  name: string;
  entries: LoreDraft[];
}

export interface CharacterCard {
  name: string;
  definition: string;
  greeting: string;
  scenario: string;
  examples: string;
  /** The card's own system prompt, or empty. */
  systemPrompt: string;
  lorebook: LorebookDraft | null;
  /** The original card, kept so an export loses nothing. */
  cardJson: string;
}

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim() : '');
const strings = (v: unknown): string[] =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map(text).filter(Boolean);

function parseJson(source: string): Json {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new FormatError("This file can't be read: it isn't valid JSON.");
  }
  if (!isObject(value)) throw new FormatError("This file doesn't hold a character or a lorebook.");
  return value;
}

// ------------------------------------------------------------ lorebooks -----

/** What this app reads from an entry; the rest is kept as it came. */
const READ_FIELDS = new Set(
  'id uid key keys comment name content enabled disable constant order insertion_order displayIndex'.split(' '),
);
/** Empty, or what an export writes anyway: not worth storing. */
const isDefault = (k: string, v: unknown) =>
  (k === 'selective' && v === false) || (k === 'position' && v === 0) ||
  v === null || v === '' || (Array.isArray(v) && !v.length) || (isObject(v) && !Object.keys(v).length);

/**
 * The fields of an entry this app doesn't use, or null. World Info and
 * character cards name and fill them differently, so the format is kept too.
 */
function extraOf(raw: Json): string | null {
  const fields = Object.entries(raw).filter(([k, v]) => !READ_FIELDS.has(k) && !isDefault(k, v));
  return fields.length ? JSON.stringify({ [raw.key === undefined ? 'card' : 'world']: Object.fromEntries(fields) }) : null;
}

/** JSON this app stored itself. If it is damaged, only those fields are lost. */
function stored(source: string | null | undefined): Json {
  try {
    const parsed: unknown = JSON.parse(source ?? '{}');
    return isObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** How secondary keywords narrow an entry down, numbered as SillyTavern does. */
export const SECONDARY_RULES = ['any', 'notAll', 'none', 'all'] as const;
export interface Secondary {
  keys: string[];
  rule: (typeof SECONDARY_RULES)[number];
  /** Off: the keywords are kept but do nothing. */
  active: boolean;
}

/** An entry's secondary keywords, from either format. */
export function secondaryOf(extraJson: string | null | undefined): Secondary {
  const { world, card } = stored(extraJson);
  const from = isObject(world) ? world : isObject(card) ? card : {};
  const keys = strings(from.keysecondary ?? from.secondary_keys);
  const logic = from.selectiveLogic ?? (isObject(from.extensions) ? from.extensions.selectiveLogic : 0);
  return { keys, rule: SECONDARY_RULES[Number(logic)] ?? 'any', active: from.selective === true && keys.length > 0 };
}

/** The extras with other secondary keywords. Their rule and everything else stay. */
export function withSecondary(extraJson: string | null | undefined, keys: string[]): string | null {
  const extra = stored(extraJson);
  const format = isObject(extra.card) ? 'card' : 'world';
  const { keysecondary: _, secondary_keys: __, selective: ___, ...rest } = isObject(extra[format]) ? (extra[format] as Json) : {};
  const fields = keys.length ? { ...rest, [format === 'world' ? 'keysecondary' : 'secondary_keys']: keys, selective: true } : rest;
  return Object.keys(fields).length ? JSON.stringify({ [format]: fields }) : null;
}

/** The kept fields for an export. In the other format, only the secondary keywords carry over. */
function extraFor(format: 'world' | 'card', e: LoreDraft): Json {
  const own = stored(e.extraJson)[format];
  if (isObject(own)) return own;
  const { keys, rule, active } = secondaryOf(e.extraJson);
  if (!keys.length) return {};
  const selectiveLogic = SECONDARY_RULES.indexOf(rule);
  return format === 'world'
    ? { keysecondary: keys, selective: active, selectiveLogic }
    : { secondary_keys: keys, selective: active, extensions: { selectiveLogic } };
}

function loreEntry(raw: unknown): { entry: LoreDraft; order: number } | null {
  if (!isObject(raw)) return null;
  const content = text(raw.content);
  if (!content) return null;
  const order = Number(raw.insertion_order ?? raw.order ?? 100);
  return {
    order: Number.isFinite(order) ? order : 100,
    entry: {
      name: text(raw.comment) || text(raw.name),
      keys: strings(raw.keys ?? raw.key),
      content,
      enabled: raw.enabled !== false && raw.disable !== true,
      always: raw.constant === true,
      extraJson: extraOf(raw),
    },
  };
}

/** Null when `raw` has no entries in any format we know. */
function lorebookFrom(raw: unknown, fallbackName: string): LorebookDraft | null {
  if (!isObject(raw)) return null;
  const book = isObject(raw.data) && !raw.entries ? raw.data : raw;
  const list = Array.isArray(book.entries) ? book.entries : isObject(book.entries) ? Object.values(book.entries) : null;
  if (!list) return null;
  const entries = list
    .map(loreEntry)
    .filter((e) => e !== null)
    .sort((a, b) => a.order - b.order)
    .map((e) => e.entry);
  return { name: text(book.name) || fallbackName, entries };
}

export function parseLorebook(source: string, fileName: string): LorebookDraft {
  const json = parseJson(source);
  const fallback = fileName.replace(/\.[^.]*$/, '') || 'Lorebook';
  const card = isObject(json.data) ? json.data : json;
  const book = lorebookFrom(json, fallback) ?? lorebookFrom(card.character_book, fallback);
  if (!book) throw new FormatError("This file isn't a lorebook in a format this app knows.");
  if (!book.entries.length) throw new FormatError('This lorebook has no entries.');
  return book;
}

/** World Info JSON: the lorebook format most roleplay apps open. */
export function lorebookJson(name: string, entries: LoreDraft[]): string {
  const numbered = entries.map((e, i) => [
    i,
    {
      keysecondary: [],
      selective: false,
      position: 0,
      ...extraFor('world', e),
      uid: i,
      key: e.keys,
      comment: e.name,
      content: e.content,
      constant: e.always,
      order: i,
      disable: !e.enabled,
    },
  ]);
  return JSON.stringify({ name, entries: Object.fromEntries(numbered) }, null, 2);
}

const characterBook = (book: LorebookDraft) => ({
  name: book.name,
  extensions: {},
  entries: book.entries.map((e, i) => ({
    extensions: {},
    ...extraFor('card', e),
    keys: e.keys,
    content: e.content,
    enabled: e.enabled,
    insertion_order: i,
    name: e.name,
    comment: e.name,
    constant: e.always,
  })),
});

// ----------------------------------------------------------- characters -----

function cardFrom(source: string): CharacterCard {
  const json = parseJson(source);
  const data = isObject(json.data) ? json.data : json;
  const name = text(data.name) || text(data.char_name);
  if (!name) throw new FormatError("This file isn't a character card: it has no character name.");
  const personality = text(data.personality);
  return {
    name,
    definition: [text(data.description) || text(data.char_persona), personality && `Personality: ${personality}`]
      .filter(Boolean)
      .join('\n\n'),
    greeting: text(data.first_mes) || text(data.char_greeting),
    scenario: text(data.scenario) || text(data.world_scenario),
    examples: text(data.mes_example) || text(data.example_dialogue),
    systemPrompt: text(data.system_prompt),
    lorebook: lorebookFrom(data.character_book, `${name}'s lorebook`),
    cardJson: JSON.stringify(data),
  };
}

/** Read a card from the bytes of a .json or .png file. */
export function parseCard(bytes: Uint8Array): CharacterCard {
  if (!isPng(bytes)) return cardFrom(fromUtf8(bytes));
  const entries = readPngText(bytes);
  const embedded = entries.ccv3 ?? entries.chara;
  if (!embedded) {
    throw new FormatError('This picture has no character inside. Download the original card, not a preview or screenshot.');
  }
  return cardFrom(fromUtf8(fromBase64(embedded)));
}

/** Other openings the card came with; they become versions of the first message. */
export function alternateGreetings(cardJson: string | null): string[] {
  const { alternate_greetings: greetings } = stored(cardJson);
  return Array.isArray(greetings) ? strings(greetings) : [];
}

/** The card's "post history instructions": what the model is reminded of before each reply. */
export const reminderOf = (cardJson: string | null): string => text(stored(cardJson).post_history_instructions);

/** The card with another reminder; null if there is nothing to keep. */
export function withReminder(cardJson: string | null, reminder: string): string | null {
  if (reminder.trim() === reminderOf(cardJson)) return cardJson;
  return JSON.stringify({ ...stored(cardJson), post_history_instructions: reminder.trim() });
}

/** A V2 card: the version every roleplay app reads. Fields this app doesn't edit stay as imported. */
export function buildCardJson(c: Character, systemPrompt: string, book: LorebookDraft | null): string {
  const { character_book: _, ...kept } = stored(c.cardJson);
  const data = {
    creator_notes: '',
    post_history_instructions: '',
    alternate_greetings: [],
    tags: [],
    creator: '',
    character_version: '',
    extensions: {},
    ...kept,
    name: c.name,
    description: c.definition,
    personality: '', // already part of the description
    scenario: c.scenario,
    first_mes: c.greeting,
    mes_example: c.examples,
    system_prompt: systemPrompt,
    ...(book ? { character_book: characterBook(book) } : {}),
  };
  return JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data }, null, 2);
}

export const cardPng = (picture: Uint8Array, json: string): Uint8Array =>
  writePngText(picture, { chara: toBase64(toUtf8(json)) });

/** What an imported character is missing, in words for the person who imported it. */
export function missingFields(c: Pick<CharacterCard, 'definition' | 'greeting' | 'scenario'>): string[] {
  const missing: string[] = [];
  if (!c.definition) missing.push('personality');
  if (!c.greeting) missing.push('opening message');
  if (!c.scenario) missing.push('scenario');
  return missing;
}
