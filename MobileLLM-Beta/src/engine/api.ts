/**
 * LLMEngine on an OpenAI-compatible chat API: a cloud service, or a model on
 * the user's own computer (LM Studio, Ollama, llama.cpp). The chat is sent to
 * that server, and only there.
 */
import {
  EngineError,
  type ApiConfig,
  type ChatMessage,
  type ConversationSetup,
  type GenerationResult,
  type LLMEngine,
  type LoadOptions,
  type LoadResult,
} from './types';

/** The part of a fetch response used here. */
interface StreamResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> } } | null;
}

/** expo/fetch on the phone: React Native's own fetch can't stream. */
export type StreamFetch = (
  url: string,
  init: { method?: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<StreamResponse>;

const hostOf = (url: string) => /^https?:\/\/(?:[^/@]*@)?(\[[^\]]+\]|[^/:]+)/i.exec(url)?.[1].toLowerCase() ?? '';

/** An address on the user's own network, where plain http doesn't cross the internet. */
export function isPrivateHost(host: string): boolean {
  if (host === 'localhost' || host === '[::1]' || host.endsWith('.local')) return true;
  if (host && !host.includes('.') && !host.includes(':')) return true; // a computer's name
  const ip = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
  if (!ip) return false;
  const a = Number(ip[1]);
  const b = Number(ip[2]);
  if (a === 10 || a === 127) return true;
  return (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

/** The server's name or address, to show where a chat is sent. */
export const apiHost = (api: ApiConfig) => hostOf(api.baseUrl);

export const isLocalApi = (api: ApiConfig) => isPrivateHost(hostOf(api.baseUrl));

/** Tidy an address the user typed into a base URL, or throw with what is wrong. */
export function normalizeBaseUrl(input: string): string {
  let url = input.trim();
  if (!url) throw new EngineError('Enter the address of the server.', 'BAD_URL');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `${isPrivateHost(hostOf(`http://${url}`)) ? 'http' : 'https'}://${url}`;
  if (!hostOf(url) || /[\s?#@]/.test(url)) {
    throw new EngineError(
      "That address doesn't look right. It should be like https://openrouter.ai/api/v1 or http://192.168.1.5:1234.",
      'BAD_URL',
    );
  }
  if (/^http:/i.test(url) && !isPrivateHost(hostOf(url))) {
    throw new EngineError(
      'Use https:// for a server on the internet: with http:// others could read your chats and your key.',
      'BAD_URL',
    );
  }
  url = url.replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/i, '');
  return /^https?:\/\/[^/]+$/i.test(url) ? `${url}/v1` : url;
}

const headersFor = (api: ApiConfig): Record<string, string> => ({
  'Content-Type': 'application/json',
  ...(api.key ? { Authorization: `Bearer ${api.key}` } : {}),
});

function serverMessage(body: string): string {
  try {
    const json = JSON.parse(body) as { error?: { message?: unknown } | string; message?: unknown };
    const message = typeof json.error === 'string' ? json.error : (json.error?.message ?? json.message);
    return typeof message === 'string' ? message.slice(0, 200) : '';
  } catch {
    return '';
  }
}

function httpError(status: number, body: string): EngineError {
  const said = serverMessage(body);
  const detail = said ? ` The server said: ${said}` : '';
  if (/context.{0,20}(length|size|window)|too many tokens|maximum context/i.test(said)) {
    return new EngineError('The chat is longer than this model can read. Lower its context size in the Models tab.', 'CONTEXT_FULL');
  }
  switch (status) {
    case 401:
    case 403:
      return new EngineError(`The server refused the API key. Check it in the Models tab.${detail}`, 'API_KEY');
    case 402:
      return new EngineError(`The account behind this API key is out of credit.${detail}`, 'API_CREDIT');
    case 404:
      return new EngineError(`The server doesn't know this address or model. Check both in the Models tab.${detail}`, 'API_NOT_FOUND');
    case 429:
      return new EngineError(`The server is busy or your limit is used up. Wait a moment and retry.${detail}`, 'API_LIMIT');
    default:
      return new EngineError(`The server couldn't answer (error ${status}). Try again.${detail}`, 'API_ERROR');
  }
}

const unreachable = (api: ApiConfig) =>
  new EngineError(
    isLocalApi(api)
      ? "Can't reach the computer running this model. Check that its server is on, and that the phone is on the same Wi-Fi."
      : "Can't reach the server. Check your internet connection.",
    'CONNECTION',
  );

/** The models the server offers; doubles as a connection test. */
export async function listApiModels(fetch: StreamFetch, api: ApiConfig): Promise<string[]> {
  let response: StreamResponse;
  let body: string;
  try {
    response = await fetch(`${api.baseUrl}/models`, { headers: headersFor(api) });
    body = await response.text();
  } catch {
    throw unreachable(api);
  }
  if (!response.ok) throw httpError(response.status, body);
  try {
    const json = JSON.parse(body) as { data?: { id?: unknown }[] };
    return (json.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === 'string');
  } catch {
    throw new EngineError("Something answered at this address, but it isn't a chat API. Check the address.", 'BAD_URL');
  }
}

interface Reply {
  choices?: {
    delta?: { content?: string | null };
    message?: { content?: string | null };
    finish_reason?: string | null;
  }[];
  error?: unknown;
}

/** The JSON pieces of a streamed reply ("data: {…}" lines), or the whole reply from a server that doesn't stream. */
async function* replies(response: StreamResponse): AsyncGenerator<Reply> {
  const parse = (data: string): Reply | null => {
    try {
      return JSON.parse(data) as Reply;
    } catch {
      return null; // a keep-alive comment, "[DONE]", or something we don't know
    }
  };
  let buffer = '';
  let streamed = false;
  const reader = response.body?.getReader();
  if (reader) {
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      buffer += value ? decoder.decode(value, { stream: !done }) : '';
      if (done) break;
      if (!streamed && !/^data:/m.test(buffer)) continue; // maybe plain JSON: keep it whole
      streamed = true;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const reply = line.startsWith('data:') ? parse(line.slice(5)) : null;
        if (reply) yield reply;
      }
    }
  } else {
    buffer = await response.text();
  }
  const last = parse(buffer.replace(/^data:/, ''));
  if (last) yield last;
}

/** Some servers refuse two messages in a row from the same side, as when a reply was deleted. */
function alternating(messages: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of messages) {
    const last = out[out.length - 1];
    if (last?.role === m.role) out[out.length - 1] = { role: m.role, content: `${last.content}\n\n${m.content}` };
    else out.push({ role: m.role, content: m.content });
  }
  return out;
}

export class ApiEngine implements LLMEngine {
  private api: ApiConfig | null = null;
  private context: ChatMessage[] = [];
  private setup: ConversationSetup = {};
  private running: AbortController | null = null;

  constructor(private readonly fetch: StreamFetch) {}

  async load(_path: string, options: LoadOptions = {}): Promise<LoadResult> {
    if (!options.api) throw new EngineError('This model has no server address.', 'BAD_URL');
    this.api = options.api;
    this.context = [];
    return {
      backend: isLocalApi(options.api) ? 'your network' : 'cloud',
      contextTokens: options.api.contextTokens,
      loadMs: 0,
    };
  }

  async unload(): Promise<void> {
    this.stop();
    this.api = null;
    this.context = [];
  }

  isLoaded(): boolean {
    return this.api !== null;
  }

  setContext(history: ChatMessage[], setup: ConversationSetup = {}): void {
    this.stop();
    this.context = [...history];
    this.setup = setup;
  }

  stop(): void {
    this.running?.abort();
  }

  private async post(api: ApiConfig, body: object, signal: AbortSignal): Promise<StreamResponse> {
    try {
      return await this.fetch(`${api.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: headersFor(api),
        body: JSON.stringify(body),
        signal,
      });
    } catch {
      throw unreachable(api);
    }
  }

  private async request(api: ApiConfig, text: string, signal: AbortSignal): Promise<StreamResponse> {
    const { systemPrompt, sampler } = this.setup;
    const plain = {
      model: api.model,
      stream: true,
      messages: [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        ...alternating([...this.context, { role: 'user', content: text }]),
      ],
    };
    // top-k isn't part of this API.
    let response = await this.post(api, sampler ? { ...plain, temperature: sampler.temperature, top_p: sampler.topP } : plain, signal);
    if (response.ok) return response;
    let body = await response.text().catch(() => '');
    // Some models don't let you choose how they pick words.
    if (sampler && response.status === 400 && /temperature|top_p/i.test(body)) {
      response = await this.post(api, plain, signal);
      if (response.ok) return response;
      body = await response.text().catch(() => '');
    }
    throw httpError(response.status, body);
  }

  async send(text: string, onToken: (token: string) => void): Promise<GenerationResult> {
    const api = this.api;
    if (!api) throw new EngineError('No model is loaded. Load one from the Models tab.', 'MODEL_NOT_LOADED');
    const abort = new AbortController();
    this.running = abort;
    const started = Date.now();
    let firstTokenAt = 0;
    let pieces = 0;
    let written = '';
    let finish: string | null = null;

    const result = (stopped: boolean): GenerationResult => {
      const now = Date.now();
      return {
        text: written,
        stopped,
        truncated: !stopped && finish === 'length',
        stats: {
          ttftMs: firstTokenAt ? firstTokenAt - started : 0,
          totalMs: now - started,
          completionTokens: pieces,
          tokensPerSecond: firstTokenAt && now > firstTokenAt ? (pieces * 1000) / (now - firstTokenAt) : 0,
        },
      };
    };

    try {
      const response = await this.request(api, text, abort.signal);
      for await (const reply of replies(response)) {
        if (abort.signal.aborted) break;
        if (reply.error) throw httpError(500, JSON.stringify(reply));
        const choice = reply.choices?.[0];
        if (choice?.finish_reason) finish = choice.finish_reason;
        const piece = choice?.delta?.content ?? choice?.message?.content;
        if (!piece) continue;
        if (!firstTokenAt) firstTokenAt = Date.now();
        pieces++;
        written += piece;
        onToken(piece);
      }
      if (abort.signal.aborted) return result(true);
      if (!written) throw new EngineError('The server sent an empty reply. Try again.', 'API_EMPTY');
      this.context.push({ role: 'user', content: text }, { role: 'assistant', content: written });
      return result(false);
    } catch (e) {
      if (abort.signal.aborted) return result(true);
      if (e instanceof EngineError) throw e;
      throw new EngineError('The connection was lost while the reply was coming in.', 'CONNECTION');
    } finally {
      if (this.running === abort) this.running = null;
    }
  }
}

/** Sends each model to the engine that runs it. Only one holds a model at a time. */
export class RoutingEngine implements LLMEngine {
  private active: LLMEngine;

  constructor(
    private readonly local: LLMEngine,
    private readonly api: LLMEngine,
  ) {
    this.active = local;
  }

  async load(path: string, options: LoadOptions = {}): Promise<LoadResult> {
    const next = options.api ? this.api : this.local;
    if (next !== this.active) await this.active.unload(); // frees the local model's memory
    this.active = next;
    return next.load(path, options);
  }

  unload(): Promise<void> {
    return this.active.unload();
  }

  isLoaded(): boolean {
    return this.active.isLoaded();
  }

  setContext(history: ChatMessage[], setup?: ConversationSetup): void {
    this.active.setContext(history, setup);
  }

  send(text: string, onToken: (token: string) => void): Promise<GenerationResult> {
    return this.active.send(text, onToken);
  }

  stop(): void {
    this.active.stop();
  }
}
