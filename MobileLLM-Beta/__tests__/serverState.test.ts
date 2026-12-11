/** Switching the API for other apps on and off, with a stand-in for modules/api-server. */
import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import { useLibrary } from '@/state/library';
import { PORT, useServer } from '@/state/server';

import { memoryDb } from './helpers/memoryDb';

const mockRefs: { db?: Db } = {};
const mockRelease = jest.fn();
jest.mock('expo', () => {
  const listeners = new Map();
  const native = {
    start: jest.fn(async () => {}),
    stop: jest.fn(),
    respond: jest.fn(),
    begin: jest.fn(),
    write: jest.fn(),
    end: jest.fn(),
    addListener: (event: string, listener: unknown) => {
      listeners.set(event, listener);
      return { remove: () => listeners.delete(event) };
    },
  };
  return { listeners, native, requireOptionalNativeModule: (name: string) => (name === 'ApiServer' ? native : null) };
});
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n).fill(Math.random() * 256) }));
jest.mock('expo-network', () => ({ getIpAddressAsync: async () => '192.168.1.7' }));
jest.mock('@/db', () => ({ getDb: async () => mockRefs.db }));
jest.mock('@/characters/avatar', () => ({ deleteAvatar: jest.fn() }));
jest.mock('@/state/awake', () => ({ keepRunning: () => mockRelease }));
jest.mock('@/state/engine', () => {
  const { EngineManager } = jest.requireActual('@/engine/manager');
  const { MockEngine } = jest.requireActual('@/engine/mock');
  return { engine: new EngineManager(new MockEngine(() => 'a b')) };
});

const { listeners, native } = jest.requireMock('expo') as {
  listeners: Map<string, (e: object) => void>;
  native: Record<'start' | 'stop' | 'respond' | 'begin' | 'write' | 'end', jest.Mock>;
};
const settle = () => new Promise((r) => setTimeout(r, 30));
const state = () => useServer.getState();

beforeEach(async () => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  mockRefs.db = await memoryDb();
  await useLibrary.getState().refresh();
});
afterEach(() => {
  state().stop();
  jest.restoreAllMocks();
});

it('needs a model on the phone, serves it, and stops when that is deleted', async () => {
  const db = mockRefs.db!;
  await repo.saveApiModel(db, null, 'Cloud', { baseUrl: 'https://a.com/v1', model: 'x', key: 'k', contextTokens: 9000 });
  await useLibrary.getState().refresh();
  await state().start();
  expect(state()).toMatchObject({ status: 'off', error: expect.stringContaining('Only models on this phone') });
  expect(native.start).not.toHaveBeenCalled();

  const model = await repo.addModel(db, { name: 'Gemma', source: 'catalog', catalogId: null, filePath: '/m', sizeBytes: 1 });
  await useLibrary.getState().refresh();
  await state().start();
  expect(state()).toMatchObject({ status: 'on', modelId: model.id, wifiAddress: null, error: null });
  expect(native.start).toHaveBeenCalledWith(PORT, state().key, false);
  listeners.get('onRequest')!({ id: 5, method: 'POST', path: '/v1/chat/completions', body: JSON.stringify({ stream: true, messages: [{ role: 'user', content: 'x' }] }) });
  expect(state().active).toBe(1);
  await settle();
  expect(state().active).toBe(0);
  expect(native.begin).toHaveBeenCalledWith(5);
  expect(native.write).toHaveBeenLastCalledWith(5, 'data: [DONE]\n\n');
  expect(native.end).toHaveBeenCalledWith(5);

  await repo.removeModel(db, model.id);
  await useLibrary.getState().refresh();
  expect(state()).toMatchObject({ status: 'off', error: 'The shared model was deleted.' });
  expect(listeners.size).toBe(0);
  expect(mockRelease).toHaveBeenCalled();
});

it('keeps its key, starts again for a new one or for Wi-Fi, and never keeps running after a stop', async () => {
  const db = mockRefs.db!;
  await repo.addModel(db, { name: 'Gemma', source: 'catalog', catalogId: null, filePath: '/m', sizeBytes: 1 });
  await useLibrary.getState().refresh();
  await state().start();
  const { key } = state();
  await state().setWifi(true);
  expect(native.start).toHaveBeenLastCalledWith(PORT, key, true);
  expect(state()).toMatchObject({ status: 'on', wifiAddress: '192.168.1.7' });
  await state().newKey();
  expect(state().key).not.toBe(key);
  expect(native.start).toHaveBeenLastCalledWith(PORT, state().key, true);
  expect(await repo.getPref(db, repo.PREF_SERVER_KEY)).toBe(state().key);
  state().stop();

  // Switched off while it was still starting.
  let started = () => {};
  native.start.mockImplementationOnce(() => new Promise<void>((r) => (started = r)));
  const starting = state().start();
  await settle();
  state().stop();
  native.stop.mockClear();
  started();
  await starting;
  expect(native.stop).toHaveBeenCalled();
  expect(state().status).toBe('off');
  expect(listeners.size).toBe(0);

  native.start.mockRejectedValueOnce(new Error("Call to function 'ApiServer.start' has been rejected.\n→ Caused by: Another app is already using port 8642."));
  await state().start();
  expect(state()).toMatchObject({ status: 'off', error: 'Another app is already using port 8642.' });
});
