/**
 * Owns the one engine the app runs (NFR #26: one engine, one generation at a
 * time) and knows which conversation the engine currently holds, so switching
 * chats, regenerating or stopping re-seeds the context only when needed.
 */
import type { ChatMessage, ConversationSetup, GenerationResult, LLMEngine, LoadResult } from './types';

export interface LoadableModel {
  id: string;
  name: string;
  filePath: string;
}

export interface EngineState {
  /** Model ready for generation. */
  loadedModelId: string | null;
  /** Model currently being loaded. */
  loadingModelId: string | null;
  backend: string | null;
  generating: boolean;
  /** Last load failure, user-facing. */
  loadError: { modelId: string; message: string } | null;
}

export const INITIAL_ENGINE_STATE: EngineState = {
  loadedModelId: null,
  loadingModelId: null,
  backend: null,
  generating: false,
  loadError: null,
};

function sameTranscript(a: ChatMessage[], b: ChatMessage[]): boolean {
  return a.length === b.length && a.every((m, i) => m.role === b[i].role && m.content === b[i].content);
}

export class EngineManager {
  private state: EngineState = INITIAL_ENGINE_STATE;
  /** Serializes load / unload / generate. */
  private queue: Promise<unknown> = Promise.resolve();
  /** What the engine's conversation holds; null when unknown (after stop, error or load). */
  private held: { key: string; transcript: ChatMessage[] } | null = null;

  constructor(
    private readonly engine: LLMEngine,
    private readonly onChange: (s: EngineState) => void = () => {},
  ) {}

  getState(): EngineState {
    return this.state;
  }

  private set(patch: Partial<EngineState>) {
    this.state = { ...this.state, ...patch };
    this.onChange(this.state);
  }

  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Load `model` unless it is already loaded. Resolves when it is ready. */
  ensureLoaded(model: LoadableModel): Promise<LoadResult | null> {
    return this.exclusive(async () => {
      if (this.state.loadedModelId === model.id && this.engine.isLoaded()) return null;
      this.held = null;
      this.set({ loadingModelId: model.id, loadedModelId: null, backend: null, loadError: null });
      try {
        const result = await this.engine.load(model.filePath);
        console.log(`[perf] model_load_ms=${result.loadMs} backend=${result.backend} model=${model.id}`);
        this.set({ loadingModelId: null, loadedModelId: model.id, backend: result.backend });
        return result;
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        this.set({ loadingModelId: null, loadError: { modelId: model.id, message } });
        throw e;
      }
    });
  }

  unload(): Promise<void> {
    return this.exclusive(async () => {
      this.held = null;
      this.set({ loadedModelId: null, backend: null });
      await this.engine.unload();
    });
  }

  /**
   * Reply to `prompt` given the `history` before it, in conversation `key`
   * (a chat id plus anything else that defines the context: its setup).
   */
  generate(
    key: string,
    history: ChatMessage[],
    prompt: string,
    onToken: (token: string) => void,
    setup?: ConversationSetup,
  ): Promise<GenerationResult> {
    return this.exclusive(async () => {
      if (!this.engine.isLoaded()) throw new Error('No model is loaded. Load one from the Models tab.');
      if (!this.held || this.held.key !== key || !sameTranscript(this.held.transcript, history)) {
        this.engine.setContext(history, setup);
      }
      this.held = null;
      this.set({ generating: true });
      try {
        const result = await this.engine.send(prompt, onToken);
        console.log(
          `[perf] ttft_ms=${result.stats.ttftMs} total_ms=${result.stats.totalMs} tokens=${result.stats.completionTokens} tps=${result.stats.tokensPerSecond.toFixed(1)} stopped=${result.stopped}`,
        );
        if (!result.stopped) {
          this.held = {
            key,
            transcript: [...history, { role: 'user', content: prompt }, { role: 'assistant', content: result.text }],
          };
        }
        return result;
      } finally {
        this.set({ generating: false });
      }
    });
  }

  /** Stop the running generation (bypasses the queue on purpose). */
  stop(): void {
    if (this.state.generating) this.engine.stop();
  }
}
