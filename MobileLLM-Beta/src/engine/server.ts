/**
 * The model on this phone, for other apps: the part of the OpenAI API that chat
 * apps use. Requests come in through modules/api-server, which has checked the
 * key already. Nothing in them is stored or logged.
 *
 *   GET  /v1/models
 *   POST /v1/chat/completions   (also with "stream": true)
 */
import { estimateTokens } from '@/chat/memory';

import type { EngineManager, LoadableModel } from './manager';
import { EngineError, type ChatMessage, type Sampler } from './types';

export interface ServerRequest {
  method: string;
  /** Without the query. */
  path: string;
  body: string;
  /** Aborted when the other app hangs up, or the server is turned off. */
  signal: AbortSignal;
}

export interface ServerReply {
  /** The whole answer. */
  json: (status: number, body: object) => void;
  /** Or an answer in pieces: open() once, then events. */
  open: () => void;
  event: (data: string) => void;
  close: () => void;
}

class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}
const bad = (message: string) => new RequestError(400, message, 'invalid_request');

interface ChatRequest {
  systemPrompt: string | undefined;
  history: ChatMessage[];
  prompt: string;
  sampler: Sampler;
  maxTokens: number;
  stop: string[];
  stream: boolean;
  usage: boolean;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (content === null || content === undefined) return '';
  if (!Array.isArray(content)) throw bad('"content" must be a text or a list of parts.');
  return content
    .map((part) => {
      if (isObject(part) && part.type === 'text' && typeof part.text === 'string') return part.text;
      throw bad('This model can only read text, not pictures or sound.');
    })
    .join('\n');
}

function number(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/** What other apps send, checked. */
export function readChatRequest(body: string): ChatRequest {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw bad("The request isn't valid JSON.");
  }
  if (!isObject(json) || !Array.isArray(json.messages)) throw bad('"messages" is missing.');

  const system: string[] = [];
  const messages: ChatMessage[] = [];
  for (const m of json.messages) {
    if (!isObject(m)) throw bad('Every message needs a "role" and "content".');
    const content = textOf(m.content);
    if (!content.trim()) continue;
    if (m.role === 'system' || m.role === 'developer') {
      system.push(content);
      continue;
    }
    if (m.role !== 'user' && m.role !== 'assistant') throw bad(`Messages with the role "${String(m.role).slice(0, 20)}" aren't supported.`);
    // The model expects the two to take turns.
    const last = messages.at(-1);
    if (last?.role === m.role) last.content += `\n\n${content}`;
    else messages.push({ role: m.role, content });
  }
  // It also expects the user to speak first. Roleplay apps begin with the character's greeting.
  if (messages[0]?.role === 'assistant') system.push(`You opened the conversation with:\n${messages.shift()!.content}`);
  const last = messages.pop();
  if (last?.role !== 'user') throw bad('The last message must be from the user.');

  const stop = (Array.isArray(json.stop) ? json.stop : [json.stop]).filter((s): s is string => typeof s === 'string' && s !== '').slice(0, 16);
  return {
    systemPrompt: system.join('\n\n') || undefined,
    history: messages,
    prompt: last.content,
    sampler: {
      temperature: number(json.temperature, 0.7, 0, 2),
      topK: Math.round(number(json.top_k, 40, 1, 100)),
      topP: number(json.top_p, 0.95, 0.01, 1),
    },
    maxTokens: number(json.max_completion_tokens ?? json.max_tokens, Infinity, 1, Infinity),
    stop,
    stream: json.stream === true,
    usage: isObject(json.stream_options) && json.stream_options.include_usage === true,
  };
}

/** Lets text through up to the first of `stops`, which can arrive in pieces. */
export function stopFilter(stops: string[]): { push: (text: string) => string; rest: () => string; hit: () => boolean } {
  let held = '';
  let hit = false;
  return {
    push(text) {
      if (hit) return '';
      held += text;
      const at = Math.min(...stops.map((s) => held.indexOf(s)).map((i) => (i < 0 ? Infinity : i)));
      if (at !== Infinity) {
        hit = true;
        const out = held.slice(0, at);
        held = '';
        return out;
      }
      // Keep back an end that may turn out to be the start of one.
      let keep = 0;
      for (const s of stops) {
        for (let n = Math.min(s.length - 1, held.length); n > keep; n--) if (held.endsWith(s.slice(0, n))) keep = n;
      }
      const out = held.slice(0, held.length - keep);
      held = held.slice(held.length - keep);
      return out;
    },
    rest: () => (hit ? '' : held),
    hit: () => hit,
  };
}

/** More than this, and the other app is told to come back later. */
const MAX_WAITING = 4;

const errorBody = (message: string, code: string) => ({ error: { message, type: 'error', code } });

export class ModelServer {
  private waiting = 0;
  private count = 0;

  constructor(
    private readonly engine: EngineManager,
    /** The one model it serves, whatever name the other app asks for. */
    private readonly model: LoadableModel,
  ) {}

  async handle(request: ServerRequest, reply: ServerReply): Promise<void> {
    let streaming = false;
    try {
      const path = request.path.replace(/\/+$/, '').replace(/^\/v1(?=\/)/, '');
      if (path === '/models' && request.method === 'GET') {
        return reply.json(200, { object: 'list', data: [{ id: this.model.name, object: 'model', created: 0, owned_by: 'mobilellm' }] });
      }
      if (path !== '/chat/completions') throw new RequestError(404, 'There is only /v1/models and /v1/chat/completions here.', 'not_found');
      if (request.method !== 'POST') throw new RequestError(405, 'Use POST.', 'method_not_allowed');
      const chat = readChatRequest(request.body);
      if (this.waiting >= MAX_WAITING) throw new RequestError(429, 'The phone is busy with other requests. Try again later.', 'busy');
      this.waiting++;
      try {
        await this.complete(chat, request.signal, {
          ...reply,
          open: () => {
            streaming = true;
            reply.open();
          },
        });
      } finally {
        this.waiting--;
      }
    } catch (e) {
      if (request.signal.aborted) return reply.close();
      const full = e instanceof EngineError && e.code === 'CONTEXT_FULL';
      const status = e instanceof RequestError ? e.status : full ? 400 : 500;
      const code = full ? 'context_length_exceeded' : e instanceof RequestError || e instanceof EngineError ? e.code : 'error';
      const body = errorBody(e instanceof Error ? e.message : String(e), code);
      if (!streaming) return reply.json(status, body);
      reply.event(JSON.stringify(body));
      reply.close();
    }
  }

  private async complete(chat: ChatRequest, signal: AbortSignal, reply: ServerReply): Promise<void> {
    // Not while a request waits for the engine: that can't be cut short, but its answer can be dropped.
    await this.engine.ensureLoaded(this.model);
    if (signal.aborted) return reply.close();
    const promptTokens = [chat.systemPrompt ?? '', ...chat.history.map((m) => m.content), chat.prompt].reduce((n, t) => n + estimateTokens(t), 0);
    const contextTokens = this.engine.getState().contextTokens ?? 0;
    // The estimate errs high, so only what can't possibly fit is refused here. The engine knows the rest.
    if (contextTokens && promptTokens > contextTokens * 2) {
      throw new EngineError(`This is too long for the model: it can read about ${contextTokens} tokens.`, 'CONTEXT_FULL');
    }

    const id = `chatcmpl-${Date.now().toString(36)}${this.count++}`;
    const head = { id, created: Math.floor(Date.now() / 1000), model: this.model.name };
    const chunk = (delta: object, finish: string | null) =>
      reply.event(JSON.stringify({ ...head, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }] }));
    if (chat.stream) {
      reply.open();
      chunk({ role: 'assistant', content: '' }, null);
    }

    const done = new AbortController();
    const onAbort = () => done.abort();
    signal.addEventListener('abort', onAbort);
    const filter = stopFilter(chat.stop);
    let text = '';
    let pieces = 0;
    const add = (piece: string) => {
      if (!piece) return;
      text += piece;
      if (chat.stream) chunk({ content: piece }, null);
    };
    try {
      const result = await this.engine.generate(
        ['api', chat.systemPrompt ?? '', JSON.stringify(chat.sampler)].join('\n'),
        chat.history,
        chat.prompt,
        (token) => {
          if (done.signal.aborted) return;
          pieces++;
          add(filter.push(token));
          if (filter.hit() || pieces >= chat.maxTokens) done.abort();
        },
        { systemPrompt: chat.systemPrompt, sampler: chat.sampler, modelId: this.model.id },
        done.signal,
      );
      if (signal.aborted) return reply.close();
      add(filter.rest());
      const finish = !filter.hit() && (result.truncated || pieces >= chat.maxTokens) ? 'length' : 'stop';
      const usage = { prompt_tokens: promptTokens, completion_tokens: pieces, total_tokens: promptTokens + pieces };
      if (!chat.stream) {
        return reply.json(200, {
          ...head,
          object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: finish }],
          usage,
        });
      }
      chunk({}, finish);
      if (chat.usage) reply.event(JSON.stringify({ ...head, object: 'chat.completion.chunk', choices: [], usage }));
      reply.event('[DONE]');
      reply.close();
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }
}
