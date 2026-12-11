/**
 * The engine contract (PRD NFR #41 "Engine Swap Compatibility").
 *
 * Everything above this file (chat logic, UI, database) talks only to
 * `LLMEngine`. LiteRT-LM is one implementation (./litert.ts); llama.cpp or a
 * cloud model in V2 would be another. Nothing here imports a native module, so
 * the chat logic is unit-testable with ./mock.ts.
 */

export type Role = 'user' | 'assistant';

/** One turn of a transcript as the engine sees it. */
export interface ChatMessage {
  role: Role;
  content: string;
}

/** A model served over the OpenAI chat-completions API: a cloud service, or LM Studio or Ollama on a computer. */
export interface ApiConfig {
  /** Up to and including the version, e.g. https://openrouter.ai/api/v1 */
  baseUrl: string;
  /** The server's name for the model. */
  model: string;
  /** Empty when the server needs none. */
  key: string;
  contextTokens: number;
}

export interface LoadOptions {
  /** Use this API instead of a model file. */
  api?: ApiConfig | null;
  /** Default system prompt for conversations on this engine. */
  systemPrompt?: string;
  /** KV-cache budget in tokens. */
  maxContextTokens?: number;
}

export interface LoadResult {
  /** Hardware backend actually used, e.g. 'gpu' or 'cpu'. */
  backend: string;
  /** Context window actually given, which can be smaller than asked for. */
  contextTokens: number;
  loadMs: number;
}

export interface GenerationStats {
  /** Time from send() to the first streamed token, ms. */
  ttftMs: number;
  totalMs: number;
  completionTokens: number;
  tokensPerSecond: number;
}

export interface GenerationResult {
  text: string;
  /** True when stop() ended the generation early. */
  stopped: boolean;
  /** The reply hit the length limit, probably mid-sentence. */
  truncated?: boolean;
  /** Null when it was aborted before the engine reported any. */
  stats: GenerationStats | null;
}

/** A user-facing error: `message` says what happened and what to do. */
export class EngineError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

/** How the model picks each next word. */
export interface Sampler {
  /** 0 = always the likeliest word; higher = more varied. */
  temperature: number;
  /** Choose among only the K likeliest words. */
  topK: number;
  /** …and only those that together make up this share of the probability. */
  topP: number;
}

/** Everything that defines a conversation besides its messages. */
export interface ConversationSetup {
  /** The model this is meant for. If another one was loaded in the meantime, the request fails instead. */
  modelId?: string;
  /** Goes to the model after the new message, but isn't part of the conversation. */
  reminder?: string;
  systemPrompt?: string;
  /** Unset: the engine's defaults. */
  sampler?: Sampler;
}

export interface LLMEngine {
  /** Load a model file. Unloads whatever was loaded before. */
  load(modelPath: string, options?: LoadOptions): Promise<LoadResult>;
  unload(): Promise<void>;
  isLoaded(): boolean;
  /**
   * Replace the engine's conversation with `history` (re-prefilled on the
   * next send). Cancels a running generation.
   */
  setContext(history: ChatMessage[], setup?: ConversationSetup): void;
  /**
   * Send a user message in the current conversation and stream the reply.
   * Resolves with `stopped: true` (not a rejection) when stop() is called.
   */
  send(text: string, onToken: (token: string) => void): Promise<GenerationResult>;
  /** Stop the running generation. Safe to call when idle. */
  stop(): void;
}
