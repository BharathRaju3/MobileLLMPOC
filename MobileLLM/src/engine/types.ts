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

export interface LoadOptions {
  /** Default system prompt for conversations on this engine. */
  systemPrompt?: string;
  /** KV-cache budget in tokens. */
  maxContextTokens?: number;
}

export interface LoadResult {
  /** Hardware backend actually used, e.g. 'gpu' or 'cpu'. */
  backend: string;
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
  stats: GenerationStats;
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

export interface LLMEngine {
  /** Load a model file. Unloads whatever was loaded before. */
  load(modelPath: string, options?: LoadOptions): Promise<LoadResult>;
  unload(): Promise<void>;
  isLoaded(): boolean;
  /**
   * Replace the engine's conversation with `history` (re-prefilled on the
   * next send). Cancels a running generation.
   */
  setContext(history: ChatMessage[], systemPrompt?: string): void;
  /**
   * Send a user message in the current conversation and stream the reply.
   * Resolves with `stopped: true` (not a rejection) when stop() is called.
   */
  send(text: string, onToken: (token: string) => void): Promise<GenerationResult>;
  /** Stop the running generation. Safe to call when idle. */
  stop(): void;
}
