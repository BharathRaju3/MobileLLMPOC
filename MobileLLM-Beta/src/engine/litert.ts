/**
 * LLMEngine on Google LiteRT-LM (react-native-litert-lm). Android/iOS only.
 */
import {
  createLLM,
  getDeviceInfo,
  inspectModel,
  recommendBackend,
  toLiteRTLMError,
  type Backend,
  type LiteRTLMInstance,
  type NativePhase,
} from 'react-native-litert-lm';

import { looksCut, REPLY_TOKENS } from '@/chat/memory';

import {
  EngineError,
  type ConversationSetup,
  type ChatMessage,
  type GenerationResult,
  type LLMEngine,
  type LoadOptions,
  type LoadResult,
} from './types';

const DEFAULT_CONTEXT_TOKENS = 4096;

/** Turn an engine failure into a message a non-technical user can act on (NFR #52). */
export function toEngineError(e: unknown, phase: NativePhase): EngineError {
  const err = toLiteRTLMError(e, phase);
  switch (err.code) {
    case 'MEMORY_ESTIMATE_EXCEEDED':
    case 'OUT_OF_MEMORY':
      return new EngineError(
        'Your phone does not have enough free memory for this model right now. Close other apps and try again, or pick a smaller model.',
        err.code,
      );
    case 'CONTEXT_FULL':
      return new EngineError(
        'This message is too long for the chat memory. Shorten it, or raise "Chat memory" in Settings.',
        err.code,
      );
    case 'MODEL_NOT_FOUND':
      return new EngineError('The model file is missing. Download or import it again from the Models tab.', err.code);
    case 'INVALID_MODEL':
    case 'MODEL_TYPE_MISMATCH':
    case 'RUNTIME_TOO_OLD':
      return new EngineError('This file is not a chat model this app can run (expected a .litertlm LLM bundle).', err.code);
    case 'MODEL_NOT_LOADED':
      return new EngineError('No model is loaded. Load one from the Models tab.', err.code);
    default:
      return new EngineError(`The model stopped unexpectedly (${err.code}). Try again.`, err.code);
  }
}

export class LiteRTEngine implements LLMEngine {
  private llm: LiteRTLMInstance | null = null;
  private loaded = false;
  private stopRequested = false;

  private instance(): LiteRTLMInstance {
    if (!this.llm) this.llm = createLLM();
    return this.llm;
  }

  async load(modelPath: string, options: LoadOptions = {}): Promise<LoadResult> {
    const llm = this.instance();
    const started = Date.now();
    // Free the current model first: two multi-GB models in RAM at once could
    // get the app killed (NFR #33).
    if (this.loaded || llm.isReady()) await llm.unload();
    this.loaded = false;

    let preferred: Backend = 'cpu';
    let context = options.maxContextTokens ?? DEFAULT_CONTEXT_TOKENS;
    try {
      const info = await inspectModel(modelPath);
      const device = getDeviceInfo();
      const rec = recommendBackend(info, { device });
      if (!rec.compatible) throw new EngineError(`This model can't run on this phone: ${rec.reason}`, 'UNSUPPORTED');
      preferred = rec.backend;
      // recommendBackend follows the bundle's declared order, and bundles
      // without metadata (e.g. AI Edge Gallery's) get "cpu". When the phone
      // has a GPU driver and the bundle allows GPU (or says nothing), try GPU
      // first: it is much faster, and the CPU retry below covers failures.
      const declared = info.backends.text;
      if (device.gpuAvailable && (declared.length === 0 || rec.candidates.includes('gpu'))) preferred = 'gpu';
      // Some models are built for one context size and can't be given more.
      if (!info.dynamicContext && info.defaultContextTokens > 0) context = Math.min(context, info.defaultContextTokens);
      console.log(
        `[engine] backends declared=[${declared.join(',')}] gpuAvailable=${device.gpuAvailable} ` +
          `recommended=${rec.backend} trying=${preferred}`,
      );
    } catch (e) {
      if (e instanceof EngineError) throw e;
      throw toEngineError(e, 'inspect');
    }

    // GPU/NPU first when the bundle and phone allow it, CPU as the fallback (NFR #24).
    const attempts: Backend[] = preferred === 'cpu' ? ['cpu'] : [preferred, 'cpu'];
    let lastError: unknown;
    for (let i = 0; i < attempts.length; ) {
      const backend = attempts[i];
      try {
        await llm.loadModel(modelPath, {
          backend,
          systemPrompt: options.systemPrompt,
          maxContextTokens: context,
          maxOutputTokens: REPLY_TOKENS,
        });
        this.loaded = true;
        return { backend, contextTokens: context, loadMs: Date.now() - started };
      } catch (e) {
        lastError = e;
        const code = toLiteRTLMError(e, 'load').code;
        if (code === 'MEMORY_ESTIMATE_EXCEEDED' || code === 'OUT_OF_MEMORY') {
          // Not enough memory won't improve on CPU, but a smaller context may fit.
          if (context <= DEFAULT_CONTEXT_TOKENS) break;
          context = Math.max(DEFAULT_CONTEXT_TOKENS, Math.floor(context / 2));
          console.warn(`[engine] not enough memory (${code}), trying a ${context}-token context`);
          continue;
        }
        console.warn(`[engine] load on ${backend} failed (${code}), trying next backend`);
        i++;
      }
    }
    throw toEngineError(lastError, 'load');
  }

  async unload(): Promise<void> {
    this.loaded = false;
    if (this.llm) await this.llm.unload();
  }

  isLoaded(): boolean {
    return this.loaded && !!this.llm?.isReady();
  }

  setContext(history: ChatMessage[], setup: ConversationSetup = {}): void {
    const transcript = history.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      content: m.content,
    }));
    // samplerJson comes from our patch to react-native-litert-lm (Android).
    this.instance().resetConversation(
      JSON.stringify(transcript),
      setup.systemPrompt,
      undefined,
      undefined,
      setup.sampler ? JSON.stringify(setup.sampler) : undefined,
    );
  }

  async send(text: string, onToken: (token: string) => void): Promise<GenerationResult> {
    const llm = this.instance();
    this.stopRequested = false;
    const started = Date.now();
    let firstTokenAt = 0;
    let streamed = '';
    let pieces = 0;

    const stats = () => {
      const s = llm.getStats();
      const totalMs = Date.now() - started;
      return {
        ttftMs: firstTokenAt ? firstTokenAt - started : 0,
        totalMs,
        completionTokens: s.completionTokens,
        tokensPerSecond: s.tokensPerSecond,
      };
    };

    try {
      const full = await llm.execute([{ type: 'text', text }], (token) => {
        if (!token) return;
        if (!firstTokenAt) firstTokenAt = Date.now();
        streamed += token;
        pieces++;
        onToken(token);
      });
      // A cancelled message may also resolve (with its partial text) rather than
      // reject. Either way the engine's context was reset by stop(): report it.
      if (this.stopRequested) return { text: streamed, stopped: true, stats: stats() };
      const reply = full || streamed;
      return { text: reply, stopped: false, truncated: looksCut(reply, pieces), stats: stats() };
    } catch (e) {
      const code = toLiteRTLMError(e, 'execute').code;
      if (this.stopRequested || code === 'INFERENCE_CANCELLED') {
        return { text: streamed, stopped: true, stats: stats() };
      }
      throw toEngineError(e, 'execute');
    }
  }

  stop(): void {
    if (!this.llm || !this.isLoaded()) return;
    this.stopRequested = true;
    // resetConversation cancels the running message (it rejects with
    // INFERENCE_CANCELLED). The caller re-seeds the context before the next send.
    this.llm.resetConversation();
  }
}
