/**
 * Builds the model's system prompt from everything that defines a chat.
 *
 * A system prompt is a template (PRD: "guide user how to inject character
 * prompt & persona prompt"). These words are replaced by a part of the chat:
 *
 *   {{character}} {{scenario}} {{lorebook}} {{persona}} {{summary}} {{pinned}} {{instructions}}
 *
 * and {{char}} and {{user}} by the two names, anywhere, as character cards from
 * other apps expect. A part the template leaves out is added at the end, so a
 * custom prompt can be one sentence without losing the character.
 *
 * The built-in Assistant and You add nothing until they are edited, so a plain
 * chat has no system prompt at all.
 */
import type { Character, ChatMembers } from '@/types/ChatTypes';

export const BUILTIN_USER_NAME = 'You';

export const PARTS = ['character', 'scenario', 'lorebook', 'persona', 'summary', 'pinned', 'instructions'] as const;
export type Part = (typeof PARTS)[number];

/** Same as the built-in 'default' system prompt (migration 5). */
export const DEFAULT_TEMPLATE = PARTS.map((p) => `{{${p}}}`).join('\n\n');

export interface PromptExtras {
  /** The system prompt to fill in. */
  template?: string;
  scenario?: string | null;
  lore?: string[];
  summary?: string | null;
  pinned?: string[];
  /** The character's opening message, when the model should still see it. */
  opening?: string | null;
}

/** What {{user}} stands for. */
export const userName = (user: Character) => (user.name.trim() && user.name !== BUILTIN_USER_NAME ? user.name : 'User');

/** Put the two names into text from a character card. */
export function fillNames(text: string, members: ChatMembers): string {
  return text
    .replace(/\{\{char\}\}|<bot>/gi, () => members.partner.name)
    .replace(/\{\{user\}\}|<user>/gi, () => userName(members.user));
}

function partnerPart(c: Character, opening: string | null | undefined): string | null {
  const definition = c.definition.trim();
  const parts: string[] = [];
  if (!c.builtin || definition) parts.push(definition ? `You are ${c.name}. ${definition}` : `You are ${c.name}.`);
  if (c.examples.trim()) parts.push(`Examples of how ${c.name} talks:\n${c.examples.trim()}`);
  if (opening?.trim()) parts.push(`You opened the conversation with:\n${opening.trim()}`);
  return parts.length ? parts.join('\n\n') : null;
}

function userPart(c: Character): string | null {
  const definition = c.definition.trim();
  const named = c.name.trim() && c.name !== BUILTIN_USER_NAME;
  if (!named && !definition) return null;
  const who = named ? `You are talking with ${c.name}.` : 'About the person you are talking with:';
  return definition ? `${who} ${named ? 'About them: ' : ''}${definition}` : who;
}

const titled = (title: string, text: string | null | undefined) => (text?.trim() ? `${title}\n${text.trim()}` : null);

export function systemPromptFor(
  members: ChatMembers,
  chatPrompt: string | null,
  lengthLine: string | null = null,
  extras: PromptExtras = {},
): string | undefined {
  const parts: Record<Part, string | null> = {
    character: partnerPart(members.partner, extras.opening),
    scenario: titled('Scenario:', extras.scenario),
    lorebook: titled('Good to know:', extras.lore?.join('\n')),
    persona: userPart(members.user),
    summary: titled('What happened so far:', extras.summary),
    pinned: titled('Never forget these earlier messages:', extras.pinned?.join('\n')),
    instructions: [chatPrompt?.trim(), lengthLine].filter(Boolean).join('\n\n') || null,
  };
  const used = new Set<string>();
  const filled = (extras.template ?? DEFAULT_TEMPLATE)
    // Character cards write {{original}} for "the app's own system prompt".
    .replace(/\{\{original\}\}/gi, DEFAULT_TEMPLATE)
    .replace(/\{\{(\w+)\}\}/g, (whole, word: string) => {
      const part = word.toLowerCase();
      if (!(PARTS as readonly string[]).includes(part)) return whole;
      if (used.has(part)) return ''; // once is enough
      used.add(part);
      return parts[part as Part] ?? '';
    });
  const left = PARTS.filter((p) => !used.has(p)).map((p) => parts[p]);
  const text = [filled, ...left]
    .filter(Boolean)
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text ? fillNames(text, members) : undefined;
}
