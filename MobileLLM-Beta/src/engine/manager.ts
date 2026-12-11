/**
 * Owns the one engine the app runs (NFR #26: one engine, one generation at a
 * time) and knows which conversation the engine currently holds, so switching
 * chats, regenerating or stopping re-seeds the context only when needed.
 */
import { EngineError, type ApiConfig, type ChatMessage, type ConversationSetup, type GenerationResult, type LLMEngine, type LoadResult } from './types';

export interface LoadableModel {
  id: string;
  name: string;
  filePath: string;
  /** Set when the model is behind an API instead of in a file. */
  api?: ApiConfig | null;
}

export interface EngineState {
  /** Model ready for generation. */
  loadedModelId: string | null;
  /** Model currently being loaded. */
  loadingModelId: string | null;
  backend: string | null;
  /** The loaded model's context window, in tokens. */
  contextTokens: number | null;
  generating: boolean;
  /** The running generation was aborted and the engine is winding it down. */
  stopping: boolean;
  /** Last load failure, user-facing. */
  loadError: { modelId: string; message: string } | null;
}

export const INITIAL_ENGINE_STATE: EngineState = {
  loadedModelId: null,
  loadingModelId: null,
  backend: null,
  contextTokens: null,
  generating: false,
  stopping: false,
  loadError: null,
};

/** A message the way the model reads it. */
export const withReminderText = (message: string, reminder: string | undefined) =>
  reminder ? `${message}\n\n[${reminder}]` : message;

function sameTranscript(a: ChatMessage[], b: ChatMessage[]): boolean {
  return a.length === b.length && a.every((m, i) => m.role === b[i].role && m.content === b[i].content);
}

/**
 * Cancelling blocks JavaScript until the native engine lets go, up to a second
 * while it reads a long chat. This gives the app time to save the reply and
 * show that it stopped (measured on a POCO F7).
 */
const CANCEL_DELAY_MS = 150;

export class EngineManager {
  private state: EngineState = INITIAL_ENGINE_STATE;
  /** Serializes load / unload / generate. */
  private queue: Promise<unknown> = Promise.resolve();
  /** The context window to ask for when loading (Settings → Chat memory). */
  private wantedContext: number | undefined;
  /** What the loaded model was asked for; it may have been given less. */
  private loadedWith: number | undefined;
  /** What the engine's conversation holds; null when unknown (after stop, error or load). */
  private held: { key: string; transcript: ChatMessage[] } | null = null;

  constructor(
    private readonly engine: LLMEngine,
    private readonly onChange: (s: EngineState) => void = () => {},
    /** Whether anyone is looking. Android stops JavaScript's timers when not, so nothing may wait for one. */
    private readonly isVisible: () => boolean = () => true,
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

  /** Set the context window for the next load. ensureLoaded() reloads a model loaded with another size. */
  setContextTokens(tokens: number): void {
    this.wantedContext = tokens;
  }

  /** Load `model` unless it is already loaded. Resolves when it is ready. */
  ensureLoaded(model: LoadableModel): Promise<LoadResult | null> {
    return this.exclusive(async () => {
      const wanted = this.wantedContext;
      if (this.state.loadedModelId === model.id && this.engine.isLoaded() && this.loadedWith === wanted) return null;
      this.held = null;
      this.set({ loadingModelId: model.id, loadedModelId: null, backend: null, contextTokens: null, loadError: null });
      try {
        const result = await this.engine.load(model.filePath, { maxContextTokens: wanted, api: model.api });
        this.loadedWith = wanted;
        console.log(`[perf] model_load_ms=${result.loadMs} backend=${result.backend} context=${result.contextTokens} model=${model.id}`);
        this.set({ loadingModelId: null, loadedModelId: model.id, backend: result.backend, contextTokens: result.contextTokens });
        return result;
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        this.set({ loadingModelId: null, loadError: { modelId: model.id, message } });
        throw e;
      }
    });
  }

  /** The loaded model's context window, once any load in progress is done (or `signal` aborts). */
  contextTokens(signal: AbortSignal | undefined, fallback: number): Promise<number> {
    const ready = this.exclusive(async () => this.state.contextTokens ?? fallback);
    if (!signal) return ready;
    if (signal.aborted) return Promise.resolve(fallback);
    return new Promise((resolve, reject) => {
      const onAbort = () => resolve(fallback);
      signal.addEventListener('abort', onAbort);
      ready.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    });
  }

  unload(): Promise<void> {
    return this.exclusive(async () => {
      this.held = null;
      this.set({ loadedModelId: null, backend: null, contextTokens: null });
      await this.engine.unload();
    });
  }

  /**
   * Reply to `prompt` given the `history` before it, in conversation `key`
   * (a chat id plus anything else that defines the context: its setup).
   *
   * Aborting `signal` resolves at once with what was written so far, whatever
   * the engine is doing: loading a model, finishing another reply, or reading
   * the chat. The engine winds down behind it (`stopping`), and the next
   * request waits its turn in the queue.
   */
  generate(
    key: string,
    history: ChatMessage[],
    prompt: string,
    onToken: (token: string) => void,
    setup?: ConversationSetup,
    signal?: AbortSignal,
  ): Promise<GenerationResult> {
    let written = '';
    const aborted = (): GenerationResult => ({ text: written, stopped: true, stats: null });
    if (signal?.aborted) return Promise.resolve(aborted());

    const task = this.exclusive(async () => {
      if (signal?.aborted) return aborted(); // while it waited in the queue
      if (!this.engine.isLoaded()) throw new Error('No model is loaded. Load one from the Models tab.');
      if (setup?.modelId && setup.modelId !== this.state.loadedModelId) {
        throw new EngineError('Another model was loaded in the meantime. Load this one again and retry.', 'MODEL_CHANGED');
      }
      if (!this.held || this.held.key !== key || !sameTranscript(this.held.transcript, history)) {
        this.engine.setContext(history, setup);
      }
      this.held = null;
      this.set({ generating: true });
      let active = true;
      const onAbort = () => {
        this.set({ stopping: true });
        const stop = () => {
          if (active) this.stop();
        };
        if (this.isVisible()) setTimeout(stop, CANCEL_DELAY_MS);
        else void Promise.resolve().then(stop);
      };
      signal?.addEventListener('abort', onAbort);
      try {
        // `held` keeps the bare message: the reminder must not make the next request look like another conversation.
        const result = await this.engine.send(withReminderText(prompt, setup?.reminder), (token) => {
          if (signal?.aborted) return;
          written += token;
          onToken(token);
        });
        const s = result.stats;
        if (s) {
          console.log(
            `[perf] ttft_ms=${s.ttftMs} total_ms=${s.totalMs} tokens=${s.completionTokens} tps=${s.tokensPerSecond.toFixed(1)} stopped=${result.stopped}`,
          );
        }
        if (!result.stopped) {
          this.held = {
            key,
            transcript: [...history, { role: 'user', content: prompt }, { role: 'assistant', content: result.text }],
          };
        }
        return result;
      } finally {
        active = false;
        signal?.removeEventListener('abort', onAbort);
        this.set({ generating: false, stopping: false });
      }
    });
    if (!signal) return task;

    return new Promise((resolve, reject) => {
      const onAbort = () => resolve(aborted());
      signal.addEventListener('abort', onAbort);
      task.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    });
  }

  /** Stop the running generation (bypasses the queue on purpose). */
  stop(): void {
    if (!this.state.generating) return;
    try {
      this.engine.stop();
    } catch (e) {
      console.warn('[engine] stop failed', e instanceof Error ? e.message : e);
    }
  }
}
