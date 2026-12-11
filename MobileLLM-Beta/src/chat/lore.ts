/**
 * Lorebooks: facts that only take up chat memory when they matter. An entry is
 * shown to the model when one of its keys appears in the latest messages, or
 * always if it is marked so. Secondary keywords can narrow that down.
 */
import { estimateTokens } from '@/chat/memory';
import { secondaryOf } from '@/formats/cards';
import type { LoreEntry } from '@/types/ChatTypes';

/** How many of the latest messages can bring up an entry. */
export const LORE_SCAN_MESSAGES = 8;
/** At most this share of the chat memory goes to lore. */
export const LORE_SHARE = 0.2;

const isWordChar = (ch: string | undefined) => !!ch && /[\p{L}\p{N}_]/u.test(ch);
/** Scripts written without spaces between words, where a key is found anywhere. */
const UNSPACED = /[฀-๿぀-ヿ㐀-鿿가-힯]/;

/** `key` appears in `text` as whole words, ignoring case. */
export function mentions(text: string, key: string): boolean {
  const haystack = text.toLowerCase();
  const needle = key.trim().toLowerCase();
  if (!needle) return false;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    if (UNSPACED.test(needle)) return true;
    if (!isWordChar(haystack[at - 1]) && !isWordChar(haystack[at + needle.length])) return true;
  }
  return false;
}

/** One of the entry's keys is in `text`, and its secondary keywords agree. */
function triggered(e: LoreEntry, text: string): boolean {
  if (!e.keys.some((k) => mentions(text, k))) return false;
  const { keys, rule, active } = secondaryOf(e.extraJson);
  if (!active) return true;
  if (rule === 'all' || rule === 'notAll') return keys.every((k) => mentions(text, k)) === (rule === 'all');
  return keys.some((k) => mentions(text, k)) === (rule === 'any');
}

/** The entries to show the model, in book order. "Always" entries get room first. */
export function activeLore(entries: LoreEntry[], latest: string[], contextTokens: number): LoreEntry[] {
  const text = latest.slice(-LORE_SCAN_MESSAGES).join('\n');
  const hits = entries.filter((e) => e.enabled && e.content.trim() && (e.always || triggered(e, text)));
  let room = contextTokens * LORE_SHARE;
  const chosen = new Set<LoreEntry>();
  for (const e of [...hits.filter((h) => h.always), ...hits.filter((h) => !h.always)]) {
    const cost = estimateTokens(e.content);
    if (cost > room) continue;
    room -= cost;
    chosen.add(e);
  }
  return hits.filter((e) => chosen.has(e));
}
