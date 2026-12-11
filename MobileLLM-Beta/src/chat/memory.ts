/**
 * Chat memory: how much of a conversation the model can see.
 *
 *   ┌─ context window (4K…32K tokens, chosen in Settings) ───────────────┐
 *   │ character, persona, instructions │ recent messages │ room to reply │
 *   └──────────────────────────────────┴─────────────────┴───────────────┘
 *
 * A chat can be longer than the window. Instead of failing, the oldest
 * messages are left out of what the model reads (they stay in the chat).
 */
import type { ChatMessage } from '@/engine/types';

export const CONTEXT_SIZES = [4096, 8192, 16384, 32768] as const;
export type ContextChoice = 'auto' | (typeof CONTEXT_SIZES)[number];

/** Kept free for the reply (LiteRT-LM writes at most 1024 tokens per reply). */
export const REPLY_TOKENS = 1024;
/** The least room for messages that still makes a conversation. */
const MIN_HISTORY_TOKENS = 512;
/** When the window overflows, trim to this share, so the next replies don't each re-read the chat. */
const TRIM_TO = 0.6;

const GiB = 1024 ** 3;

/** A size the phone can spare: the window's memory is reserved when the model loads. */
export function autoContext(totalRamBytes: number): number {
  if (totalRamBytes >= 14 * GiB) return 16384;
  if (totalRamBytes >= 7 * GiB) return 8192; // sold as "8 GB" and up
  return 4096;
}

export function parseContextChoice(value: string | null | undefined): ContextChoice {
  return CONTEXT_SIZES.find((n) => String(n) === value) ?? 'auto';
}

export function contextTokensFor(choice: ContextChoice, totalRamBytes: number): number {
  return choice === 'auto' ? autoContext(totalRamBytes) : choice;
}

/**
 * Rough token count, erring high: about 3.5 characters per token for Latin
 * text, and one per character for other scripts.
 */
export function estimateTokens(text: string): number {
  let latin = 0;
  let other = 0;
  for (const ch of text) {
    if (ch.charCodeAt(0) < 0x250) latin++;
    else other++;
  }
  return Math.ceil(latin / 3.5 + other);
}

/** Role markers around each message. */
const MESSAGE_OVERHEAD = 5;

export interface FittedHistory {
  history: ChatMessage[];
  /** How many of the oldest messages were left out. */
  dropped: number;
}

/**
 * The part of `history` that fits with `prompt` and the system prompt, or null
 * when the system prompt alone leaves no room for a conversation. `scale`
 * shrinks the room (used when the estimate turned out too low).
 *
 * The cut only moves when the window overflows, and then by a big step. So
 * most replies see the same start of the chat as the one before, and the
 * engine can carry on instead of re-reading everything.
 */
export function fitHistory(
  history: ChatMessage[],
  prompt: string,
  systemPrompt: string | undefined,
  contextTokens: number,
  scale = 1,
): FittedHistory | null {
  const room = contextTokens - REPLY_TOKENS - estimateTokens(systemPrompt ?? '');
  if (room < MIN_HISTORY_TOKENS) return null;
  const budget = room * scale;

  const costs = [...history.map((m) => m.content), prompt].map((t) => estimateTokens(t) + MESSAGE_OVERHEAD);
  let start = 0;
  let used = 0;
  for (let i = 0; i < costs.length; i++) {
    used += costs[i];
    if (used <= budget) continue;
    while (start < i && used > budget * TRIM_TO) used -= costs[start++];
    // A conversation starts with the user speaking.
    while (start < i && history[start].role !== 'user') used -= costs[start++];
  }
  return { history: history.slice(start), dropped: start };
}
