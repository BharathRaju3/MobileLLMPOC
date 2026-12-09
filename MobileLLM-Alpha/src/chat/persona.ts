/**
 * Turns a chat's two characters into the model's system prompt.
 *
 *   partner (assistant character)  ─┐
 *   user persona                    ├─►  system prompt
 *   chat's own system prompt         │
 *   response length (chat settings) ─┘
 *
 * The built-in Assistant and You add nothing until they are edited, so a
 * plain chat behaves exactly like the POC (no system prompt).
 */
import type { Character, ChatMembers } from '@/types/ChatTypes';

const BUILTIN_USER_NAME = 'You';

function partnerPart(c: Character): string | null {
  const definition = c.definition.trim();
  if (c.builtin && !definition) return null;
  return definition ? `You are ${c.name}. ${definition}` : `You are ${c.name}.`;
}

function userPart(c: Character): string | null {
  const definition = c.definition.trim();
  const named = c.name.trim() && c.name !== BUILTIN_USER_NAME;
  if (!named && !definition) return null;
  const who = named ? `You are talking with ${c.name}.` : 'About the person you are talking with:';
  return definition ? `${who} ${named ? 'About them: ' : ''}${definition}` : who;
}

export function systemPromptFor(
  members: ChatMembers,
  chatPrompt: string | null,
  lengthLine: string | null = null,
): string | undefined {
  const parts = [partnerPart(members.partner), userPart(members.user), chatPrompt?.trim() || null, lengthLine].filter(
    (p): p is string => !!p,
  );
  return parts.length ? parts.join('\n\n') : undefined;
}
