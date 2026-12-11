/**
 * Project_Docs/Beta/Generate.jpg: "a single generate function can be there to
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
import { activeLore, LORE_SCAN_MESSAGES } from '@/chat/lore';
import { estimateTokens, fitHistory, MESSAGE_OVERHEAD, REPLY_TOKENS } from '@/chat/memory';
import { fillNames, systemPromptFor, userName } from '@/chat/persona';
import { plainText } from '@/chat/markup';
import { lengthInstruction, samplerOf } from '@/chat/settings';
import * as repo from '@/db/repo';
import { getText, loreForChat } from '@/db/roleplay';
import { withReminderText, type EngineManager } from '@/engine/manager';
import { EngineError, type ChatMessage, type Sampler } from '@/engine/types';
import { reminderOf } from '@/formats/cards';
import { activeMessage, type Chat, type Message, type Turn } from '@/types/ChatTypes';

export interface GenerateDeps {
  db: Db;
  engine: EngineManager;
  /** Streaming updates: the full text so far of the message being written. */
  onStream?: (messageId: string, text: string) => void;
  /** How many of the oldest messages no longer fit the model's memory. */
  onTrim?: (dropped: number) => void;
  /** Abort: the reply ends at once, as stopped, with what was written. */
  signal?: AbortSignal;
}

/** Before a model has loaded, assume the smallest window. */
const FALLBACK_CONTEXT = 4096;

/**
 * Chats whose text takes more tokens than estimated, and how much of the
 * window to fill instead, so each reply doesn't overflow first. Per app run.
 */
const windowScale = new Map<string, number>();
const MIN_SCALE = 0.25;

/** Sent as the user turn when asking the model to carry on a stopped reply. */
export const CONTINUE_PROMPT =
  'Continue your previous reply exactly where it stopped. Do not repeat what you already wrote and do not comment on continuing.';

/** Enough of a message to know which one is meant. */
const QUOTE_LENGTH = 300;
export function excerpt(content: string, length = QUOTE_LENGTH): string {
  const text = plainText(content).replace(/\s+/g, ' ').trim();
  return text.length > length ? `${text.slice(0, length).trimEnd()}…` : text;
}

/** A message as the model reads it: with the one it replies to, which is somewhere in `all`. */
function withQuote(content: string, replyTo: string | null, all: Turn[]): string {
  const quoted = replyTo ? all.find((t) => t.id === replyTo) : undefined;
  const text = quoted && excerpt(activeMessage(quoted)?.content ?? '');
  return text ? `[Replying to ${quoted.role === 'user' ? 'my' : 'your'} earlier message: "${text}"]\n\n${content}` : content;
}

/** The transcript the model sees: each turn's shown message, minus failed or empty ones. `all`: the whole chat. */
export function transcriptOf(turns: Turn[], all: Turn[] = turns): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const turn of turns) {
    const m = activeMessage(turn);
    if (!m || m.status === 'error' || m.status === 'generating' || !m.content.trim()) continue;
    out.push({ role: turn.role, content: withQuote(m.content, turn.replyTo, all) });
  }
  return out;
}

/** The turns the summary doesn't stand in for. */
const afterSummary = (chat: Chat, turns: Turn[]) => turns.filter((t) => t.position > (chat.summaryUntil ?? 0));

/** At most this share of the chat memory goes to pinned messages. */
const PINNED_SHARE = 0.2;

/** Shown under a reply that hit the length limit, next to its Continue button. */
export const CUT_NOTE = 'This reply reached the length limit. Tap Continue for the rest.';

/** Everything the model is given besides the new message. */
interface Context {
  systemPrompt: string | undefined;
  sampler: Sampler;
  history: ChatMessage[];
  /** The character's reminder, sent after the new message. */
  reminder: string | undefined;
}

/** A reminder longer than this share of the chat memory is read once, with the system prompt. */
const REMINDER_SHARE = 0.05;

/** The history at its full size: the engine keeps the reminders that went with earlier messages. */
const asRead = (history: ChatMessage[], reminder: string | undefined): ChatMessage[] =>
  history.map((m) => (m.role === 'user' ? { ...m, content: withReminderText(m.content, reminder) } : m));

/**
 * What the model reads for a reply after `turns`. Read from the database each
 * time: the user may have edited a character, switched persona or changed
 * settings since the last reply. A different setup changes the conversation's
 * key, so the engine rebuilds it.
 */
async function contextFor(db: Db, chat: Chat, turns: Turn[], prompt: string, contextTokens: number): Promise<Context> {
  const fresh = (await repo.getChat(db, chat.id)) ?? chat;
  const settings = fresh.settings ?? (await repo.getDefaultSettings(db));
  const members = await repo.getChatMembers(db, chat.id);
  const { partner } = members;
  const template =
    (await getText(db, 'system_prompts', partner.systemPromptId)) ??
    (await getText(db, 'system_prompts', await repo.getPref(db, repo.PREF_SYSTEM_PROMPT)));
  const scenario = await getText(db, 'scenarios', fresh.scenarioId);

  // The summary stands in for the turns it covers.
  const transcript = transcriptOf(afterSummary(fresh, turns), turns);
  // Models expect the user to speak first, so a greeting goes into the system prompt.
  const firstUser = transcript.findIndex((m) => m.role === 'user');
  const history = firstUser < 0 ? [] : transcript.slice(firstUser);
  const opening = (firstUser < 0 ? transcript : transcript.slice(0, firstUser)).map((m) => m.content).join('\n\n');

  let room = contextTokens * PINNED_SHARE;
  const pinned: string[] = [];
  for (const turn of [...turns].reverse()) {
    const m = activeMessage(turn);
    if (!m?.pinned || !m.content.trim()) continue;
    const line = `${turn.role === 'user' ? userName(members.user) : partner.name}: ${m.content.trim()}`;
    room -= estimateTokens(line);
    if (room < 0) break;
    pinned.unshift(line);
  }

  const latest = [...transcript.map((m) => m.content), prompt].slice(-LORE_SCAN_MESSAGES);
  const lore = activeLore(await loreForChat(db, chat.id), latest, contextTokens);
  // {{original}}: the app's own reminder, which is none.
  const reminder = fillNames(reminderOf(partner.cardJson).replace(/\{\{original\}\}/gi, ''), members).trim();
  const short = estimateTokens(reminder) <= contextTokens * REMINDER_SHARE;
  const instructions = [fresh.systemPrompt?.trim(), short ? '' : reminder].filter(Boolean).join('\n\n');
  return {
    history,
    reminder: (short && reminder) || undefined,
    sampler: samplerOf(settings),
    systemPrompt: systemPromptFor(members, instructions, lengthInstruction(settings.length), {
      template: template?.content,
      scenario: scenario?.content ?? partner.scenario,
      lore: lore.map((e) => e.content),
      summary: fresh.summary,
      pinned,
      opening,
    }),
  };
}

/** How full the chat memory is, 0 to 1 and beyond: what the model would read before the next message. */
export async function memoryUse(db: Db, chat: Chat, turns: Turn[], contextTokens: number): Promise<number> {
  const { systemPrompt, history, reminder } = await contextFor(db, chat, turns, '', contextTokens);
  const used = asRead(history, reminder).reduce((n, m) => n + estimateTokens(m.content) + MESSAGE_OVERHEAD, estimateTokens(systemPrompt ?? ''));
  return used / (contextTokens - REPLY_TOKENS);
}

/** The one function that talks to the model. Writes the reply to `prompt`, after `turns`, into `target`. */
async function generate(
  deps: GenerateDeps,
  chat: Chat,
  req: { turns: Turn[]; prompt: string; target: Message; prefix?: string },
): Promise<void> {
  const prefix = req.prefix ?? '';
  let text = '';
  /** The model that is writing, known for certain once text arrives. */
  let modelId: string | null = null;
  deps.onStream?.(req.target.id, prefix);
  try {
    const onToken = (token: string) => {
      text += token;
      modelId ??= deps.engine.getState().loadedModelId;
      deps.onStream?.(req.target.id, prefix + text);
    };
    const ask = async () => {
      for (;;) {
        // A request made while the model loads is fitted to the window it turns out to have.
        const contextTokens = await deps.engine.contextTokens(deps.signal, FALLBACK_CONTEXT);
        const { history, systemPrompt, sampler, reminder } = await contextFor(deps.db, chat, req.turns, req.prompt, contextTokens);
        const scaleKey = `${chat.id}:${contextTokens}`;
        const scale = windowScale.get(scaleKey) ?? 1;
        const fitted = fitHistory(asRead(history, reminder), withReminderText(req.prompt, reminder), systemPrompt, contextTokens, scale);
        if (!fitted) {
          throw new EngineError(
            'The character, persona and instructions fill the chat memory. Shorten them, or raise "Chat memory" in Settings.',
            'CONTEXT_FULL',
          );
        }
        deps.onTrim?.(fitted.dropped);
        try {
          return await deps.engine.generate(
            [chat.id, systemPrompt ?? '', JSON.stringify(sampler)].join('\n'),
            history.slice(fitted.dropped),
            req.prompt,
            onToken,
            // Carrying on with a reply must not start by reacting to the reminder.
            { systemPrompt, sampler, reminder: prefix ? undefined : reminder, modelId: chat.modelId ?? undefined },
            deps.signal,
          );
        } catch (e) {
          const full = e instanceof EngineError && e.code === 'CONTEXT_FULL';
          if (!full || text || scale <= MIN_SCALE || fitted.history.length === 0) throw e;
          windowScale.set(scaleKey, scale / 2);
        }
      }
    };
    const result = await ask();
    await repo.updateMessage(deps.db, req.target.id, {
      content: prefix + result.text,
      status: result.stopped || result.truncated ? 'stopped' : 'complete',
      error: result.truncated ? CUT_NOTE : null,
      stats: result.stats,
      modelId,
    });
  } catch (e) {
    // A reply that already had text before this attempt, or that ran out of
    // room half way, keeps it and can be continued. Only a reply that failed
    // by itself is an error to retry from scratch.
    const outOfRoom = e instanceof EngineError && e.code === 'CONTEXT_FULL' && !!text;
    const cutOff = e instanceof EngineError && e.code === 'CONNECTION' && !!text;
    await repo.updateMessage(deps.db, req.target.id, {
      content: prefix + text,
      status: prefix || outOfRoom || cutOff ? 'stopped' : 'error',
      error: outOfRoom ? 'The chat memory filled up while writing.' : e instanceof Error ? e.message : String(e),
      modelId,
    });
  }
}

/** User sent `text`, perhaps in reply to one earlier turn: store it and stream the reply into a new assistant turn. */
export async function respond(deps: GenerateDeps, chat: Chat, turns: Turn[], text: string, replyTo: string | null = null): Promise<void> {
  await repo.addTurn(deps.db, chat.id, 'user', text, 'complete', replyTo);
  const reply = await repo.addTurn(deps.db, chat.id, 'assistant', '', 'generating');
  await generate(deps, chat, { turns, prompt: withQuote(text, replyTo, turns), target: reply.messages[0] });
}

/** Answer the user's last message when it has no reply: it was deleted, or the chat was branched there. */
export async function answer(deps: GenerateDeps, chat: Chat, turns: Turn[]): Promise<void> {
  const { before, prompt } = promptFor(turns, turns.length);
  const reply = await repo.addTurn(deps.db, chat.id, 'assistant', '', 'generating');
  await generate(deps, chat, { turns: before, prompt, target: reply.messages[0] });
}

/** The user prompt a reply at `index` answers, and the turns before it. */
function promptFor(turns: Turn[], index: number): { before: Turn[]; prompt: string } {
  const userTurn = turns[index - 1];
  const prompt = userTurn && userTurn.role === 'user' ? activeMessage(userTurn)?.content : undefined;
  if (!prompt) throw new Error('This reply has no message to answer.');
  return { before: turns.slice(0, index - 1), prompt: withQuote(prompt, userTurn.replyTo, turns) };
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
  const { before, prompt } = promptFor(turns, lastAssistant(turns, turnId));
  const target = await repo.addVariant(deps.db, turnId);
  await generate(deps, chat, { turns: before, prompt, target });
}

/** Retry a failed reply in place (no extra variant for a failure). */
export async function retry(deps: GenerateDeps, chat: Chat, turns: Turn[], turnId: string): Promise<void> {
  const index = lastAssistant(turns, turnId);
  const target = activeMessage(turns[index]);
  if (!target) return;
  const { before, prompt } = promptFor(turns, index);
  await repo.updateMessage(deps.db, target.id, { content: '', status: 'generating' });
  await generate(deps, chat, { turns: before, prompt, target: { ...target, content: '' } });
}

/** Carry on the latest reply, stopped or complete: the model sees it and appends to it. */
export async function continueReply(deps: GenerateDeps, chat: Chat, turns: Turn[], turnId: string): Promise<void> {
  const index = lastAssistant(turns, turnId);
  const target = activeMessage(turns[index]);
  if (!target || !target.content.trim()) return retry(deps, chat, turns, turnId); // stopped before the first word
  await repo.updateMessage(deps.db, target.id, { content: target.content, status: 'generating' });
  await generate(deps, chat, {
    turns,
    prompt: CONTINUE_PROMPT,
    target,
    prefix: target.content,
  });
}

// ------------------------------------------------------------ summaries -----

/** The newest messages stay as they are: the model needs their exact words to carry on. */
export const KEEP_TURNS = 6;

const SUMMARY_SYSTEM =
  'You keep the memory of a long conversation or story. You write short, factual summaries and nothing else.';

/**
 * The turns a new summary would cover: everything the current one doesn't,
 * except the newest few. Ends right before a user turn, so what is left for
 * the model to read is a conversation.
 */
export function turnsToSummarise(chat: Chat, turns: Turn[]): Turn[] {
  const open = afterSummary(chat, turns);
  let end = open.length - KEEP_TURNS;
  while (end > 0 && open[end].role !== 'user') end--;
  return end > 0 ? open.slice(0, end) : [];
}

/**
 * Fold the older turns into the chat's summary, reading them in pieces that fit
 * the chat memory. The old summary is only replaced once the new one is
 * complete. Resolves to false if it was stopped (NFR #34).
 */
export async function summarise(deps: GenerateDeps, chat: Chat, turns: Turn[]): Promise<boolean> {
  const fresh = (await repo.getChat(deps.db, chat.id)) ?? chat;
  const covered = turnsToSummarise(fresh, turns);
  const until = covered[covered.length - 1]?.position;
  const members = await repo.getChatMembers(deps.db, chat.id);
  const lines = covered.flatMap((turn) => {
    const name = turn.role === 'user' ? userName(members.user) : members.partner.name;
    return transcriptOf([turn], turns).map((m) => `${name}: ${m.content.trim()}`);
  });
  if (!until || !lines.length) throw new Error('There is nothing to summarise yet. The newest messages are always kept as they are.');

  const contextTokens = await deps.engine.contextTokens(deps.signal, FALLBACK_CONTEXT);
  let summary = fillNames(fresh.summary ?? '', members);
  let pending = lines.join('\n\n');
  for (let part = 0; pending; part++) {
    // Room for the reply, the old summary and the instructions; a token is about three characters or more.
    const room = Math.max(500, contextTokens - REPLY_TOKENS - estimateTokens(summary) - 400);
    let size = pending.length;
    while (size > 200 && estimateTokens(pending.slice(0, size)) > room) size = Math.floor(size * 0.8);
    const piece = pending.slice(0, size);
    pending = pending.slice(size);
    const prompt = [
      summary && `Summary so far:\n${summary}`,
      `What happened next:\n${piece}`,
      'Write one updated summary of everything above, in at most 250 words. Keep names, relationships, places, promises, decisions and unfinished business. Leave out small talk. Write only the summary.',
    ]
      .filter(Boolean)
      .join('\n\n');
    const result = await deps.engine.generate(
      `${chat.id}:summary:${part}`,
      [],
      prompt,
      () => {},
      { systemPrompt: SUMMARY_SYSTEM, sampler: { temperature: 0.3, topK: 40, topP: 0.9 }, modelId: chat.modelId ?? undefined },
      deps.signal,
    );
    if (result.stopped) return false;
    if (!result.text.trim()) throw new Error("The model didn't write a summary. Try again.");
    summary = result.text.trim();
  }
  await repo.setChatSummary(deps.db, chat.id, summary, until);
  return true;
}

// ---------------------------------------------------------------- names -----

const NAME_SYSTEM = 'You name conversations. You answer with a short title and nothing else.';
/** How the chat began and what it is about now; a name needs no more. */
const NAME_FIRST = 4;
const NAME_LAST = 4;
const MAX_NAME = 60;

/** A title out of whatever the model wrote around it, or empty. */
export function cleanName(text: string): string {
  const lines = plainText(text.replace(/<think>[\s\S]*?(<\/think>|$)/gi, '')).split('\n');
  const line = lines.map((l) => l.trim()).find((l) => l && !/^(here|sure|okay|ok)\b.*:$/i.test(l)) ?? '';
  const name = line
    .replace(/^(?:chat |suggested )?(?:title|name)\s*:\s*/i, '')
    .replace(/^["'“”‘’«»`\s]+|["'“”‘’«»`\s]+$/g, '')
    .replace(/[.,;:]+$/, '');
  return name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1).trimEnd()}…` : name;
}

/** Ask the chat's model, which must be loaded, for a name. Null when it was stopped. */
export async function suggestName(deps: GenerateDeps, chat: Chat): Promise<string | null> {
  const turns = await repo.loadTurns(deps.db, chat.id);
  const members = await repo.getChatMembers(deps.db, chat.id);
  const said = turns.filter((t) => transcriptOf([t]).length > 0);
  if (!said.some((t) => t.role === 'user')) throw new Error('There is nothing to name yet. Write a message first.');
  const picked = said.filter((_, i) => i < NAME_FIRST || i >= said.length - NAME_LAST);
  const lines = picked.map((t) => {
    const who = t.role === 'user' ? userName(members.user) : members.partner.name;
    return `${who}: ${excerpt(activeMessage(t)!.content, 400)}`;
  });
  const result = await deps.engine.generate(
    `${chat.id}:name`,
    [],
    `${lines.join('\n\n')}\n\nGive this conversation a title of two to six words, in the language it is written in. Write only the title.`,
    () => {},
    { systemPrompt: NAME_SYSTEM, sampler: { temperature: 0.8, topK: 40, topP: 0.95 }, modelId: chat.modelId ?? undefined },
    deps.signal,
  );
  if (result.stopped) return null;
  const name = cleanName(result.text);
  if (!name) throw new Error("The model didn't come up with a name. Try again.");
  return name;
}
