/**
 * In-memory LLMEngine for unit tests (and a proof the engine is swappable).
 * Replies are `reply(userText, context)`; tokens are streamed word by word.
 */
import type { ChatMessage, ConversationSetup, GenerationResult, LLMEngine, LoadOptions, LoadResult, Sampler } from './types';

export class MockEngine implements LLMEngine {
  loadedPath: string | null = null;
  context: ChatMessage[] = [];
  systemPrompt: string | undefined;
  sampler: Sampler | undefined;
  setContextCalls = 0;
  sent: string[] = [];
  /** When set, send() waits on this before streaming (lets tests call stop() mid-generation). */
  gate: Promise<void> | null = null;
  failNext: Error | null = null;
  /** Report the next reply as cut off at the length limit. */
  cutNext = false;
  /** The context window the last load asked for. */
  contextTokens = 0;
  private stopped = false;

  constructor(private reply: (text: string, context: ChatMessage[]) => string = (t) => `echo: ${t}`) {}

  async load(modelPath: string, options?: LoadOptions): Promise<LoadResult> {
    this.loadedPath = modelPath;
    this.systemPrompt = options?.systemPrompt;
    this.context = [];
    this.contextTokens = options?.maxContextTokens ?? 4096;
    return { backend: 'mock', contextTokens: this.contextTokens, loadMs: 0 };
  }

  async unload(): Promise<void> {
    this.loadedPath = null;
    this.context = [];
  }

  isLoaded(): boolean {
    return this.loadedPath !== null;
  }

  setContext(history: ChatMessage[], setup: ConversationSetup = {}): void {
    this.setContextCalls++;
    this.context = history.map((m) => ({ ...m }));
    this.systemPrompt = setup.systemPrompt;
    this.sampler = setup.sampler;
  }

  async send(text: string, onToken: (token: string) => void): Promise<GenerationResult> {
    this.stopped = false;
    this.sent.push(text);
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = null;
      throw e;
    }
    const contextBefore = this.context.map((m) => ({ ...m }));
    const words = this.reply(text, contextBefore).split(/(?<= )/);
    let out = '';
    for (let i = 0; i < words.length; i++) {
      if (i === 1 && this.gate) await this.gate;
      if (this.stopped) {
        this.context = [];
        return { text: out, stopped: true, stats: { ttftMs: 1, totalMs: 1, completionTokens: i, tokensPerSecond: 1 } };
      }
      out += words[i];
      onToken(words[i]);
    }
    this.context.push({ role: 'user', content: text }, { role: 'assistant', content: out });
    const truncated = this.cutNext;
    this.cutNext = false;
    return { text: out, stopped: false, truncated, stats: { ttftMs: 1, totalMs: 2, completionTokens: words.length, tokensPerSecond: 10 } };
  }

  stop(): void {
    this.stopped = true;
  }
}
