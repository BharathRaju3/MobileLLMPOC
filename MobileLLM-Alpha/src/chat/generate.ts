/**
 * Project_Docs/Generate.jpg: "a single generate function can be there to
 * interact with the LLM. The various functionalities can be achieved by
 * wrapping it with other functions."
 *
 *   respond / regenerate / continueReply / retry  ──►  generate()  ──►  EngineManager
 *
 * Each wrapper only decides three things: the history the model sees, the
 * prompt it answers, and which message the reply is written into.
 * No React here: this is unit-tested against MockEngine + node:sqlite.
 */
import type { Db } from '@/db/db';
import { systemPromptFor } from '@/chat/persona';
import { lengthInstruction, samplerOf } from '@/chat/settings';
import * as repo from '@/db/repo';
import type { EngineManager } from '@/engine/manager';
import type { ChatMessage } from '@/engine/types';
import { activeMessage, type Chat, type Message, type Turn } from '@/types/ChatTypes';

export interface GenerateDeps {
  db: Db;
  engine: EngineManager;
  /** Streaming updates: the full text so far of the message being written. */
  onStream?: (messageId: string, text: string) => void;
}

/** Sent as the user turn when asking the model to carry on a stopped reply. */
export const CONTINUE_PROMPT =
  'Continue your previous reply exactly where it stopped. Do not repeat what you already wrote and do not comment on continuing.';

/** The transcript the model sees: each turn's shown message, minus failed or empty ones. */
export function transcriptOf(turns: Turn[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const turn of turns) {
    const m = activeMessage(turn);
    if (!m || m.status === 'error' || m.status === 'generating' || !m.content.trim()) continue;
    out.push({ role: turn.role, content: m.content });
  }
  return out;
}

/** The one function that talks to the model. Writes the reply into `target`. */
async function generate(
  deps: GenerateDeps,
  chat: Chat,
  req: { history: ChatMessage[]; prompt: string; target: Message; prefix?: string },
): Promise<void> {
  const prefix = req.prefix ?? '';
  let text = '';
  deps.onStream?.(req.target.id, prefix);
  try {
    // Read members and settings each time: the user may have edited a
    // character, switched persona or changed settings since the last reply.
    // A different setup changes the key, so the engine rebuilds its conversation.
    const fresh = (await repo.getChat(deps.db, chat.id)) ?? chat;
    const settings = fresh.settings ?? (await repo.getDefaultSettings(deps.db));
    const systemPrompt = systemPromptFor(
      await repo.getChatMembers(deps.db, chat.id),
      fresh.systemPrompt,
      lengthInstruction(settings.length),
    );
    const sampler = samplerOf(settings);
    const result = await deps.engine.generate(
      [chat.id, systemPrompt ?? '', JSON.stringify(sampler)].join('\n'),
      req.history,
      req.prompt,
      (token) => {
        text += token;
        deps.onStream?.(req.target.id, prefix + text);
      },
      { systemPrompt, sampler },
    );
    await repo.updateMessage(deps.db, req.target.id, {
      content: prefix + result.text,
      status: result.stopped ? 'stopped' : 'complete',
      stats: result.stats,
    });
  } catch (e) {
    await repo.updateMessage(deps.db, req.target.id, {
      content: prefix + text,
      status: 'error',
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

/** User sent `text`: store it and stream the reply into a new assistant turn. */
export async function respond(deps: GenerateDeps, chat: Chat, turns: Turn[], text: string): Promise<void> {
  const history = transcriptOf(turns);
  await repo.addTurn(deps.db, chat.id, 'user', text);
  const reply = await repo.addTurn(deps.db, chat.id, 'assistant', '', 'generating');
  await generate(deps, chat, { history, prompt: text, target: reply.messages[0] });
}

/** The user prompt a reply at `index` answers, and the history before it. */
function promptFor(turns: Turn[], index: number): { history: ChatMessage[]; prompt: string } {
  const userTurn = turns[index - 1];
  const prompt = userTurn && userTurn.role === 'user' ? activeMessage(userTurn)?.content : undefined;
  if (!prompt) throw new Error('This reply has no message to answer.');
  return { history: transcriptOf(turns.slice(0, index - 1)), prompt };
}

function lastAssistant(turns: Turn[], turnId: string): number {
  const index = turns.findIndex((t) => t.id === turnId);
  if (index !== turns.length - 1 || turns[index].role !== 'assistant') {
    throw new Error('Only the latest reply can be regenerated or continued.');
  }
  return index;
}

/** New answer to the same prompt, kept as another variant ("< i/n >"). */
export async function regenerate(deps: GenerateDeps, chat: Chat, turns: Turn[], turnId: string): Promise<void> {
  const { history, prompt } = promptFor(turns, lastAssistant(turns, turnId));
  const target = await repo.addVariant(deps.db, turnId);
  await generate(deps, chat, { history, prompt, target });
}

/** Retry a failed reply in place (no extra variant for a failure). */
export async function retry(deps: GenerateDeps, chat: Chat, turns: Turn[], turnId: string): Promise<void> {
  const index = lastAssistant(turns, turnId);
  const target = activeMessage(turns[index]);
  if (!target) return;
  const { history, prompt } = promptFor(turns, index);
  await repo.updateMessage(deps.db, target.id, { content: '', status: 'generating' });
  await generate(deps, chat, { history, prompt, target: { ...target, content: '' } });
}

/** Carry on a stopped reply: the model sees its partial reply and appends to it. */
export async function continueReply(deps: GenerateDeps, chat: Chat, turns: Turn[], turnId: string): Promise<void> {
  const index = lastAssistant(turns, turnId);
  const target = activeMessage(turns[index]);
  if (!target || !target.content.trim()) return regenerate(deps, chat, turns, turnId);
  await repo.updateMessage(deps.db, target.id, { content: target.content, status: 'generating' });
  await generate(deps, chat, {
    history: transcriptOf(turns),
    prompt: CONTINUE_PROMPT,
    target,
    prefix: target.content,
  });
}
