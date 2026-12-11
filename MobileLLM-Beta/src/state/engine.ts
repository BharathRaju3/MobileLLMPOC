/**
 * The app's single engine, and its status as a store the UI can subscribe to.
 */
import { create } from 'zustand';

import { LiteRTEngine } from '@/engine/litert';
import { EngineManager, INITIAL_ENGINE_STATE, type EngineState } from '@/engine/manager';

export const useEngine = create<EngineState>(() => INITIAL_ENGINE_STATE);

export const engine = new EngineManager(new LiteRTEngine(), (s) => useEngine.setState(s, true));
