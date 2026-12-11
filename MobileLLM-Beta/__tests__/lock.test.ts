import { AppState, type AppStateStatus } from 'react-native';

import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import { useLock, watchLock } from '@/state/lock';

import { memoryDb } from './helpers/memoryDb';

let mockDb: Db;
jest.mock('@/db', () => ({ getDb: async () => mockDb }));
const mockAuth = { level: 1, success: true, asked: [] as string[], meanwhile: () => {} };
jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0 },
  getEnrolledLevelAsync: async () => mockAuth.level,
  authenticateAsync: async ({ promptMessage }: { promptMessage: string }) => {
    mockAuth.asked.push(promptMessage);
    mockAuth.meanwhile();
    return { success: mockAuth.success };
  },
}));

let go: (state: AppStateStatus) => void;
let stopWatching: () => void;
let now = 1_000_000;

beforeEach(async () => {
  mockDb = await memoryDb();
  Object.assign(mockAuth, { level: 1, success: true, asked: [], meanwhile: () => {} });
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    go = listener as typeof go;
    return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
  });
  await useLock.getState().load();
  stopWatching = watchLock();
});
afterEach(() => {
  stopWatching();
  jest.restoreAllMocks();
});

const { setAfter, unlock, load } = useLock.getState();
const status = () => useLock.getState().status;
const awayFor = (seconds: number) => {
  go('background');
  now += seconds * 1000;
  go('active');
};

it('is off by default, and never gets in the way', () => {
  expect(status()).toBe('open');
  awayFor(99999);
  expect(status()).toBe('open');
});

it('needs the owner to turn it on, hides the preview with it, and locks from the next start', async () => {
  mockAuth.success = false;
  await setAfter(60);
  expect(useLock.getState().after).toBeNull();
  mockAuth.success = true;
  await setAfter(60);
  expect(useLock.getState()).toMatchObject({ after: 60, hideInRecents: true, status: 'open' });
  await load(); // the next start
  expect(status()).toBe('locked');
  mockAuth.success = false;
  await unlock();
  expect(status()).toBe('locked');
  mockAuth.success = true;
  await unlock();
  expect(status()).toBe('open');
});

it('locks after the chosen time away, and when the clock was set back', async () => {
  await setAfter(60);
  go('background');
  expect(status()).toBe('covered');
  go('active');
  expect(status()).toBe('open');
  awayFor(59);
  expect(status()).toBe('open');
  awayFor(60);
  expect(status()).toBe('locked');
  await unlock();
  awayFor(-10);
  expect(status()).toBe('locked');
  // Leaving the locked app does not open it.
  awayFor(1);
  expect(status()).toBe('locked');
});

it("doesn't count the phone's own PIN screen as leaving", async () => {
  await setAfter(0);
  await load();
  mockAuth.meanwhile = () => go('background');
  await unlock();
  go('active');
  expect(status()).toBe('open');
  await setAfter(60);
  go('active');
  expect(status()).toBe('open');
});

it('needs a phone with a screen lock, and lets the owner in if that is removed later', async () => {
  mockAuth.level = 0;
  await expect(setAfter(0)).rejects.toThrow('no screen lock');
  mockAuth.level = 1;
  await setAfter(0);
  await load();
  mockAuth.level = 0;
  mockAuth.asked = [];
  await unlock();
  expect(status()).toBe('open');
  await setAfter(null);
  expect(mockAuth.asked).toEqual([]);
  expect(await repo.getPref(mockDb, repo.PREF_APP_LOCK)).toBeNull();
});

it('a damaged setting locks rather than opens', async () => {
  await repo.setPref(mockDb, repo.PREF_APP_LOCK, 'soon');
  await load();
  expect(useLock.getState()).toMatchObject({ after: 0, status: 'locked' });
});
