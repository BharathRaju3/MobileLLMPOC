/**
 * Shares one model on this phone with other apps, through the API in
 * src/engine/server.ts. Off until the user switches it on, and off again when
 * the app closes: it never starts by itself.
 */
import { requireOptionalNativeModule } from 'expo';
import * as Crypto from 'expo-crypto';
import * as Network from 'expo-network';
import { create } from 'zustand';

import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { ModelServer } from '@/engine/server';
import { keepRunning } from '@/state/awake';
import { engine } from '@/state/engine';
import { useLibrary } from '@/state/library';

interface Subscription {
  remove(): void;
}
/** modules/api-server: Android only. */
interface ApiServer {
  start(port: number, key: string, wifi: boolean): Promise<void>;
  stop(): void;
  respond(id: number, status: number, json: string): void;
  begin(id: number): void;
  write(id: number, text: string): void;
  end(id: number): void;
  addListener(event: 'onRequest', listener: (e: { id: number; method: string; path: string; body: string }) => void): Subscription;
  addListener(event: 'onHangUp', listener: (e: { id: number }) => void): Subscription;
}
const native = requireOptionalNativeModule<ApiServer>('ApiServer');

/** Always the same, so other apps need to be set up only once. */
export const PORT = 8642;

interface ServerState {
  available: boolean;
  status: 'off' | 'starting' | 'on';
  /** Also for other devices on the same Wi-Fi. */
  wifi: boolean;
  key: string | null;
  modelId: string | null;
  /** Where other devices find it; null while only this phone can. */
  wifiAddress: string | null;
  /** Requests being answered right now. */
  active: number;
  error: string | null;
  /** Read the key, making one the first time. */
  prepare: () => Promise<void>;
  start: () => Promise<void>;
  stop: () => void;
  /** These start it again if it was on: whoever was connected is cut off. */
  setWifi: (wifi: boolean) => Promise<void>;
  setModel: (modelId: string) => Promise<void>;
  newKey: () => Promise<void>;
}

/** Without what Expo puts in front of it. */
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^[\s\S]*Caused by:\s*/, '');

const makeKey = () =>
  `mllm-${Array.from(Crypto.getRandomBytes(24), (b) => b.toString(16).padStart(2, '0')).join('')}`;

export const useServer = create<ServerState>((set, get) => {
  /** Undoes everything start() did. */
  let shutDown: (() => void) | null = null;
  /** The latest start or stop; an older start that finishes late has no say. */
  let turn = 0;

  const restart = async () => {
    if (get().status === 'off') return;
    get().stop();
    await get().start();
  };

  return {
    available: native !== null,
    status: 'off',
    wifi: false,
    key: null,
    modelId: null,
    wifiAddress: null,
    active: 0,
    error: null,

    prepare: async () => {
      if (get().key) return;
      const db = await getDb();
      const key = (await repo.getPref(db, repo.PREF_SERVER_KEY)) ?? makeKey();
      await repo.setPref(db, repo.PREF_SERVER_KEY, key);
      set({ key });
    },

    start: async () => {
      if (!native || get().status !== 'off') return;
      const mine = ++turn;
      set({ status: 'starting', error: null });
      const undo: (() => void)[] = [];
      const undoAll = () => undo.reverse().forEach((f) => f());
      try {
        await get().prepare();
        const { models, defaultModelId } = useLibrary.getState();
        const onPhone = models.filter((m) => !m.api);
        const model = onPhone.find((m) => m.id === get().modelId) ?? onPhone.find((m) => m.id === defaultModelId) ?? onPhone[0];
        if (!model) throw new Error('Download or import a model first. Only models on this phone can be shared.');

        const server = new ModelServer(engine, model);
        const requests = new Map<number, AbortController>();
        const listeners = [
          native.addListener('onRequest', ({ id, method, path, body }) => {
            const abort = new AbortController();
            requests.set(id, abort);
            set({ active: requests.size });
            void server
              .handle(
                { method, path, body, signal: abort.signal },
                {
                  json: (status, json) => native.respond(id, status, JSON.stringify(json)),
                  open: () => native.begin(id),
                  event: (data) => native.write(id, `data: ${data}\n\n`),
                  close: () => native.end(id),
                },
              )
              .catch(() => native.end(id))
              .finally(() => {
                requests.delete(id);
                set({ active: requests.size });
              });
          }),
          native.addListener('onHangUp', ({ id }) => requests.get(id)?.abort()),
        ];
        undo.push(() => {
          listeners.forEach((l) => l.remove());
          requests.forEach((r) => r.abort());
        });
        // The model was deleted: there is nothing left to share.
        undo.push(
          useLibrary.subscribe((s) => {
            if (s.models.some((m) => m.id === model.id)) return;
            get().stop();
            set({ error: 'The shared model was deleted.' });
          }),
        );
        undo.push(keepRunning('Sharing a model with other apps'));
        const { wifi, key } = get();
        await native.start(PORT, key!, wifi);
        if (mine !== turn) {
          // Stopped meanwhile. If it was started again too, that start has replaced this one.
          if (get().status === 'off') native.stop();
          return undoAll();
        }
        undo.push(() => native.stop());
        shutDown = undoAll;
        const address = wifi ? await Network.getIpAddressAsync().catch(() => null) : null;
        if (mine !== turn) return;
        set({ status: 'on', modelId: model.id, wifiAddress: address && address !== '0.0.0.0' ? address : null });
      } catch (e) {
        undoAll();
        if (mine === turn) set({ status: 'off', error: messageOf(e) });
      }
    },

    stop: () => {
      turn++;
      const undo = shutDown;
      shutDown = null;
      native?.stop(); // also one that is just starting
      set({ status: 'off', wifiAddress: null, error: null });
      undo?.();
    },

    setWifi: async (wifi) => {
      set({ wifi });
      await restart();
    },
    setModel: async (modelId) => {
      set({ modelId });
      await restart();
    },
    newKey: async () => {
      const key = makeKey();
      await repo.setPref(await getDb(), repo.PREF_SERVER_KEY, key);
      set({ key });
      await restart();
    },
  };
});
