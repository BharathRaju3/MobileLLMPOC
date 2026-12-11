/**
 * The app's single engine, and its status as a store the UI can subscribe to.
 */
import { fetch } from 'expo/fetch';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { ApiEngine, RoutingEngine, type StreamFetch } from '@/engine/api';
import { LiteRTEngine } from '@/engine/litert';
import { EngineManager, INITIAL_ENGINE_STATE, type EngineState } from '@/engine/manager';

export const useEngine = create<EngineState>(() => INITIAL_ENGINE_STATE);

/** Streams, unlike React Native's own fetch. */
export const streamFetch = fetch as unknown as StreamFetch;

export const engine = new EngineManager(
  new RoutingEngine(new LiteRTEngine(), new ApiEngine(streamFetch)),
  (s) => useEngine.setState(s, true),
  () => AppState.currentState === 'active',
);
