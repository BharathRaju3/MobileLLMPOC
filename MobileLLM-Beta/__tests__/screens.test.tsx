/**
 * Renders every screen against the real database and a mock model, and taps
 * through the main flows. Native parts and the router are stand-ins: how a
 * screen looks, and real navigation, still need a phone.
 */
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { ComponentType, ReactNode } from 'react';
import { Alert, FlatList, type AlertButton } from 'react-native';

import type { Db } from '@/db/db';
import * as repo from '@/db/repo';
import * as rp from '@/db/roleplay';
import type { MockEngine } from '@/engine/mock';
import { useChat } from '@/state/chat';
import { engine, useEngine } from '@/state/engine';
import { reminderOf, secondaryOf } from '@/formats/cards';
import { handOver, received } from '@/state/handoff';
import { useLibrary } from '@/state/library';
import { useLock } from '@/state/lock';
import { activeMessage } from '@/types/ChatTypes';

import { memoryDb } from './helpers/memoryDb';

const mockRefs: { db?: Db; params: Record<string, string>; prevented: boolean } = { params: {}, prevented: false };
const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  navigate: jest.fn(),
  dismissAll: jest.fn(),
  canDismiss: () => true,
  dismissTo: jest.fn(),
};
jest.mock('@/db', () => ({ getDb: async () => mockRefs.db, eraseDatabase: async () => {}, LockedDatabaseError: class extends Error {} }));
jest.mock('@/state/engine', () => {
  const { create: store } = jest.requireActual('zustand');
  const { EngineManager, INITIAL_ENGINE_STATE } = jest.requireActual('@/engine/manager');
  const { MockEngine: Mock } = jest.requireActual('@/engine/mock');
  const mock = new Mock(() => 'alpha beta gamma');
  const state = store(() => INITIAL_ENGINE_STATE);
  return { mock, useEngine: state, streamFetch: jest.fn(), engine: new EngineManager(mock, (s: object) => state.setState(s, true)) };
});
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  const Screen = ({ options }: { options?: { headerTitle?: () => ReactNode; headerRight?: () => ReactNode } }) => (
    <>
      {options?.headerTitle?.()}
      {options?.headerRight?.()}
    </>
  );
  return {
    router: new Proxy({}, { get: (_t, name: string) => mockRouter[name as keyof typeof mockRouter] }),
    Stack: { Screen },
    Redirect: ({ href }: { href: string }) => `redirect:${href}`,
    useLocalSearchParams: () => mockRefs.params,
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 56 }));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ dispatch: jest.fn() }),
  usePreventRemove: (on: boolean) => {
    mockRefs.prevented = on;
  },
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => () => null);
jest.mock('@react-native-community/slider', () => () => null);
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
jest.mock('@/characters/avatar', () => ({ pickAvatar: jest.fn(), deleteAvatar: jest.fn(), avatarFromCard: jest.fn(), pictureAsPng: jest.fn() }));
jest.mock('expo-local-authentication', () => ({ SecurityLevel: { NONE: 0 }, getEnrolledLevelAsync: async () => 1, authenticateAsync: async () => ({ success: true }) }));
jest.mock('@/backup', () => ({
  MIN_PASSWORD: 8,
  makeBackup: jest.fn(async () => true),
  pickBackup: jest.fn(async () => ({ name: 'mine.mobilellm', uri: 'file:///b' })),
  discardBackup: jest.fn(async () => {}),
  restoreBackup: jest.fn(async () => ({ chats: 2, characters: 1 })),
}));
jest.mock('@/files', () => ({
  pickFile: jest.fn(),
  saveFile: jest.fn(async () => true),
  saveZip: jest.fn(async () => true),
  savePdf: jest.fn(async () => true),
  pdfFrom: jest.fn(async () => new Uint8Array([1])),
  withTemporaryFile: (_name: string, _bytes: Uint8Array, task: (uri: string) => unknown) => task('file:///t'),
  safeFileName: (n: string) => n,
}));
jest.mock('expo-network', () => ({ getIpAddressAsync: async () => '192.168.1.7' }));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n).fill(7) }));
jest.mock('@/models/manage', () => ({
  useDownloads: (pick: (s: object) => unknown) => pick({ progress: {}, errors: {} }),
  deviceSummary: () => ({ label: 'Test phone', totalRamBytes: 12e9, cpuArchitectures: ['arm64-v8a'] }),
  freeDiskBytes: () => 50e9,
  deleteModel: jest.fn(),
  downloadModel: jest.fn(),
  importModel: jest.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModel: MockEngine = jest.requireMock('@/state/engine').mock;

jest.setTimeout(60_000); // the first render of each screen compiles it

let tree: ReactTestRenderer | null = null;
let alerts: AlertButton[] = [];
let consoleError: jest.SpyInstance;

const settle = (ms = 120) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

async function show(load: () => { default: ComponentType }, params: Record<string, string> = {}) {
  mockRefs.params = params;
  const Screen = load().default;
  if (tree) await act(async () => tree!.unmount());
  await act(async () => {
    tree = create(<Screen />);
  });
  await settle();
}

/** Everything written on the screen. */
function words(node: ReturnType<ReactTestRenderer['toJSON']> | string = tree!.toJSON()): string {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map((n) => words(n)).join(' ');
  return (node.children ?? []).map((c) => words(c)).join(' ');
}

const matches = (n: ReactTestInstance, label: string, prop: string) => {
  if (typeof n.props[prop] !== 'function') return false;
  return n.props.accessibilityLabel === label || n.props.title === label || n.props.label === label;
};
function find(label: string, prop: string): ReactTestInstance {
  const [first] = tree!.root.findAll((n) => matches(n, label, prop));
  if (!first) throw new Error(`Nothing called "${label}" on screen: ${words()}`);
  return first;
}
async function tap(label: string) {
  const button = find(label, 'onPress');
  if (button.props.disabled) throw new Error(`"${label}" is disabled`);
  await act(async () => button.props.onPress());
  await settle();
}
async function type(label: string, text: string) {
  await act(async () => find(label, 'onChangeText').props.onChangeText(text));
}
/** Answer the system dialog on screen. */
async function answer(button: string) {
  const found = alerts.find((b) => b.text === button);
  if (!found) throw new Error(`No "${button}" in the dialog: ${alerts.map((b) => b.text).join(', ')}`);
  await act(async () => found.onPress?.());
  await settle();
}

const SCREENS = {
  home: () => require('@/app/(tabs)/index'),
  characters: () => require('@/app/(tabs)/characters'),
  models: () => require('@/app/(tabs)/models'),
  chat: () => require('@/app/chat/[id]'),
  chatSettings: () => require('@/app/chat-settings/[id]'),
  character: () => require('@/app/character/[id]'),
  personas: () => require('@/app/personas'),
  settings: () => require('@/app/settings'),
  start: () => require('@/app/start/[id]'),
  texts: () => require('@/app/texts/[kind]'),
  text: () => require('@/app/text/[kind]/[id]'),
  lorebooks: () => require('@/app/lorebooks'),
  lorebook: () => require('@/app/lorebook/[id]'),
  apiModel: () => require('@/app/api-model/[id]'),
  welcome: () => require('@/app/welcome'),
  backup: () => require('@/app/backup'),
  server: () => require('@/app/server'),
};

const API = { baseUrl: 'https://api.example.com/v1', model: 'big', key: 'secret', contextTokens: 32768 };

async function world() {
  const db = (mockRefs.db = await memoryDb());
  const model = await repo.addModel(db, { name: 'Gemma', source: 'catalog', catalogId: null, filePath: '/m', sizeBytes: 2e9 });
  const cloud = await repo.saveApiModel(db, null, 'Big one', API);
  const scenario = await rp.saveText(db, 'scenarios', null, 'Storm', 'A storm at sea.');
  await rp.saveText(db, 'prompts', null, 'Recap', 'Recap this.');
  const book = await rp.saveLorebook(db, null, {
    name: 'Isles',
    entries: [{ name: 'Port', keys: ['Blackwater'], content: 'A smuggler town.', enabled: true, always: false }],
  });
  const mira = await repo.createCharacter(db, {
    kind: 'assistant',
    name: 'Mira',
    definition: 'A captain.',
    greeting: 'Welcome aboard, {{user}}.',
    scenario: 'On deck.',
  });
  const chat = await repo.createChat(db, { modelId: model.id, partnerId: mira.id });
  await useLibrary.getState().refresh();
  return { db, model, cloud, scenario, book, mira, chat };
}

beforeEach(() => {
  jest.clearAllMocks();
  alerts = [];
  jest.spyOn(Alert, 'alert').mockImplementation((title, message, buttons) => {
    alerts = [...(buttons ?? []), { text: `${title}: ${message}` }];
  });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
  useChat.getState().close();
  await engine.unload();
  // React reports bad keys, updates while rendering and endless loops here.
  const complaints = consoleError.mock.calls.map((c) => String(c[0])).filter((m) => !m.includes('react-test-renderer is deprecated'));
  jest.restoreAllMocks();
  expect(complaints).toEqual([]);
});

it('opens on the last chat, once, and "Back" stays on the list', async () => {
  const w = await world();
  await useLibrary.getState().setLastChat(w.chat.id);
  await useLibrary.getState().refresh();
  expect(useLibrary.getState()).toMatchObject({ lastChatId: w.chat.id, resume: false }); // off by default
  await useLibrary.getState().setResume(true);
  await useLibrary.getState().refresh();
  expect(useLibrary.getState().resume).toBe(true);
  await show(SCREENS.home);
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: w.chat.id } });
  expect(words()).toContain('Last opened');
  await show(SCREENS.home);
  expect(mockRouter.push).toHaveBeenCalledTimes(1);
  await act(async () => {
    await useLibrary.getState().setResume(false);
    await useLibrary.getState().deleteChats([w.chat.id]);
  });
  expect(useLibrary.getState()).toMatchObject({ lastChatId: null, resume: false });
});

it('every screen renders, with content and for things that no longer exist', async () => {
  const w = await world();
  await show(SCREENS.home);
  expect(words()).toContain('Welcome aboard');
  await show(SCREENS.characters);
  expect(words()).toContain('Mira');
  await show(SCREENS.models);
  expect(words()).toContain('api.example.com');
  await show(SCREENS.personas);
  await show(SCREENS.backup);
  expect(words()).toContain("can't be recovered");
  await show(SCREENS.settings);
  expect(words()).toContain('the chat is sent there');
  await show(SCREENS.start, { id: w.mira.id });
  expect(words()).toContain('On deck.');
  for (const kind of ['scenarios', 'prompts', 'system_prompts']) {
    await show(SCREENS.texts, { kind });
    await show(SCREENS.text, { kind, id: 'new' });
    await show(SCREENS.text, { kind, id: 'gone' });
    expect(words()).toContain('no longer exists');
  }
  await show(SCREENS.text, { kind: 'system_prompts', id: 'default' });
  expect(words()).toContain('built in');
  await show(SCREENS.lorebooks);
  expect(words()).toContain('Isles');
  await show(SCREENS.lorebook, { id: w.book });
  expect(words()).toContain('Blackwater');
  await show(SCREENS.lorebook, { id: 'gone' });
  await show(SCREENS.lorebook, { id: 'new' });
  await show(SCREENS.apiModel, { id: 'new' });
  await show(SCREENS.apiModel, { id: w.cloud });
  expect(words()).toContain('leave your phone');
  await show(SCREENS.character, { id: 'new', kind: 'user' });
  await show(SCREENS.character, { id: w.mira.id, from: handOver('Mira was imported.') });
  expect(words()).toContain('Mira was imported.');
  await show(SCREENS.character, { id: 'gone' });
  await show(SCREENS.chatSettings, { id: w.chat.id });
  expect(words()).toContain('Summary');
  await show(SCREENS.chat, { id: w.chat.id });
  expect(words()).toContain('Welcome aboard');
  await show(SCREENS.chat, { id: 'gone' });
  expect(words()).toContain('no longer exists');
});

it('the first run goes through the guide once, and names the persona', async () => {
  mockRefs.db = await memoryDb();
  await useLibrary.getState().refresh();
  await show(SCREENS.home);
  expect(words()).toContain('redirect:/welcome');
  await show(SCREENS.welcome);
  await tap('Next');
  await type('Your name', 'Sam');
  await tap('Next');
  await tap('Choose a model');
  expect(mockRouter.replace).toHaveBeenCalledWith('/models');
  await useLibrary.getState().refresh();
  expect(useLibrary.getState().onboarded).toBe(true);
  expect((await repo.getCharacter(mockRefs.db, repo.BUILTIN_USER_ID))!.name).toBe('Sam');
});

it('a chat: send, edit, pin, save as a prompt, delete the reply and get another, branch', async () => {
  const w = await world();
  await show(SCREENS.chat, { id: w.chat.id });
  // The greeting answers nothing.
  expect(() => find('Regenerate reply', 'onPress')).toThrow();
  await type('Message', 'Where to?');
  await tap('Send message');
  expect(words()).toContain('alpha beta gamma');

  const reply = () => useChat.getState().turns[2];
  const more = async (nth: number) => {
    const buttons = tree!.root.findAll((n) => matches(n, 'More', 'onPress') && n.props.label === 'More');
    await act(async () => buttons[nth].props.onPress());
  };
  await more(0); // the list is inverted: newest first
  expect(words()).toContain('tokens/s');
  await tap('Edit');
  await type('Edit message', 'To Blackwater.');
  await tap('Save');
  expect(activeMessage(reply())!.content).toBe('To Blackwater.');
  await more(0);
  await tap('Pin to memory');
  expect(words()).toContain('Pinned');
  await more(0);
  await tap('Save as prompt');
  expect(mockRouter.push.mock.calls.at(-1)![0].params).toMatchObject({ kind: 'prompts', id: 'new' });
  expect(received(mockRouter.push.mock.calls.at(-1)![0].params.from)).toEqual(['To Blackwater.', 'To Blackwater.']);
  await more(0);
  await tap('Delete');
  await answer('Delete');
  expect(useChat.getState().turns).toHaveLength(2);
  await tap('Get a reply');
  expect(activeMessage(reply())).toMatchObject({ status: 'complete', content: 'alpha beta gamma' });
  await more(1);
  await tap('New chat from here');
  const branch = mockRouter.replace.mock.calls[0][0].params.id;
  expect(await repo.loadTurns(w.db, branch)).toHaveLength(2);

  await show(SCREENS.chat, { id: branch });
  expect(words()).toContain('Branched from "Where to?"');
  await tap('Branched from "Where to?"');
  expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/chat/[id]', params: { id: w.chat.id } });
});

it('shows formatting instead of its marks, and which model wrote a reply', async () => {
  const w = await world();
  await engine.ensureLoaded(w.model);
  const turn = await repo.addTurn(w.db, w.chat.id, 'assistant', '# Log\n*She nods.* **Aye.**\n- rum\n> orders\n```\nx = 1\n```\n---');
  await repo.updateMessage(w.db, turn.messages[0].id, { content: turn.messages[0].content, status: 'complete', modelId: w.model.id });
  await show(SCREENS.chat, { id: w.chat.id });
  expect(words()).toContain('She nods.');
  expect(words()).not.toMatch(/[*#>`]/);
  // Once in the header, once on the reply. The greeting has no model.
  expect(words().match(/Gemma/g)).toHaveLength(2);
});

it('Save always answers: it closes when nothing changed, and says what is missing', async () => {
  const w = await world();
  const closes = async (screen: () => { default: ComponentType }, params: Record<string, string>) => {
    mockRouter.back.mockClear();
    await show(screen, params);
    await tap('Save');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  };
  const prompt = (await rp.listTexts(w.db, 'prompts'))[0].id;
  for (const id of [w.mira.id, 'new']) await closes(SCREENS.character, { id });
  for (const id of [w.book, 'new']) await closes(SCREENS.lorebook, { id });
  for (const id of [prompt, 'new']) await closes(SCREENS.text, { kind: 'prompts', id });
  for (const id of [w.cloud, 'new']) await closes(SCREENS.apiModel, { id });

  mockRouter.back.mockClear();
  await show(SCREENS.character, { id: w.mira.id });
  await type('Name', ' ');
  await tap('Save');
  expect(alerts.at(-1)!.text).toContain('needs a name');
  await show(SCREENS.text, { kind: 'prompts', id: 'new' });
  await type('Name', 'Empty');
  await tap('Save');
  expect(alerts.at(-1)!.text).toContain('still empty');
  expect(mockRouter.back).not.toHaveBeenCalled();
});

it('a reminder and secondary keywords are saved', async () => {
  const w = await world();
  await show(SCREENS.character, { id: w.mira.id });
  await type('Reminder', 'Stay brief.');
  await tap('Save');
  expect(reminderOf((await repo.getCharacter(w.db, w.mira.id))!.cardJson)).toBe('Stay brief.');
  await show(SCREENS.lorebook, { id: w.book });
  await act(async () => tree!.root.findAll((n) => n.props.accessibilityState?.expanded === false && n.props.onPress)[0].props.onPress());
  await type('Secondary keywords', 'night, storm');
  await tap('Save');
  expect(secondaryOf((await rp.getLorebook(w.db, w.book))!.entries[0].extraJson)).toEqual({ keys: ['night', 'storm'], rule: 'any', active: true });
});

it('a backup needs a good password twice, and restoring asks first', async () => {
  await world();
  const backup = jest.requireMock('@/backup');
  await show(SCREENS.backup);
  await type('Password', 'short');
  await tap('Make a backup');
  expect(alerts.at(-1)!.text).toContain('longer password');
  await type('Password', 'correct horse');
  await type('Password again', 'correct hose');
  await tap('Make a backup');
  expect(alerts.at(-1)!.text).toContain('differ');
  expect(backup.makeBackup).not.toHaveBeenCalled();
  await type('Password again', 'correct horse');
  await tap('Make a backup');
  expect(backup.makeBackup).toHaveBeenCalledWith('correct horse');
  expect(alerts.at(-1)!.text).toContain('Backup saved');

  await tap('Choose a backup file');
  await type('Password of the backup', 'correct horse');
  await tap('Restore');
  expect(backup.restoreBackup).not.toHaveBeenCalled();
  await answer('Replace');
  expect(backup.restoreBackup).toHaveBeenCalledWith('file:///b', 'correct horse');
  expect(mockRouter.dismissTo).toHaveBeenCalledWith('/');
  expect(alerts.at(-1)!.text).toContain('2 chats and 1 character');
});

it('the app lock is switched on in settings', async () => {
  const w = await world();
  await show(SCREENS.settings);
  await act(async () => find('Lock the app', 'onValueChange').props.onValueChange(true));
  await settle();
  expect(words()).toContain('Lock after leaving the app for');
  expect(await repo.getPref(w.db, repo.PREF_APP_LOCK)).toBe('60');
  await act(async () => useLock.setState({ status: 'locked' }));
  mockRefs.params = {};
  await show(() => require('@/components/LockScreen'));
  expect(useLock.getState().status).toBe('open'); // asked by itself
  expect(words()).not.toContain('locked');
  useLock.setState({ after: null });
});

it('says that closing the app may stop a reply, and offers Abort only after 10 s of silence', async () => {
  const w = await world();
  await show(SCREENS.chat, { id: w.chat.id });
  let open!: () => void;
  mockModel.gate = new Promise((r) => (open = r));
  await type('Message', 'Hello');
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
  try {
    await act(async () => find('Send message', 'onPress').props.onPress());
    await pass(300);
    expect(words()).toContain('Closing the app may stop this.');
    find('Stop generating', 'onPress'); // always there
    await pass(9000);
    expect(() => find('Taking long? Abort', 'onPress')).toThrow();
    await pass(1500);
    await act(async () => find('Taking long? Abort', 'onPress').props.onPress());
    await pass(300);
    open();
    await pass(300);
  } finally {
    mockModel.gate = null;
    jest.useRealTimers();
  }
  await settle();
  expect(activeMessage(useChat.getState().turns[2])).toMatchObject({ status: 'stopped', content: 'alpha ' });
  expect(useEngine.getState().generating).toBe(false);
});

it('offers a summary when the chat memory fills up, and takes no for an answer', async () => {
  const w = await world();
  for (let i = 0; i < 12; i++) {
    await repo.addTurn(w.db, w.chat.id, 'user', `question ${i}`);
    await repo.addTurn(w.db, w.chat.id, 'assistant', 'word '.repeat(700));
  }
  await useLibrary.getState().setContextChoice(8192);
  await show(SCREENS.chat, { id: w.chat.id });
  expect(words()).toContain('This chat is getting long');
  await tap('Not now');
  expect(words()).not.toContain('This chat is getting long');
  expect(words()).toMatch(/Chat memory 100% full/);

  await show(SCREENS.chatSettings, { id: w.chat.id });
  await tap('Summarise now');
  expect((await repo.getChat(w.db, w.chat.id))!.summary).toBe('alpha beta gamma');
  expect(useChat.getState().memory!).toBeLessThan(1);
});

it("summarises by itself when that's the setting", async () => {
  const w = await world();
  for (let i = 0; i < 12; i++) {
    await repo.addTurn(w.db, w.chat.id, 'user', `question ${i}`);
    await repo.addTurn(w.db, w.chat.id, 'assistant', 'word '.repeat(700));
  }
  await useLibrary.getState().setContextChoice(8192);
  await useLibrary.getState().setSummaries('auto');
  await show(SCREENS.chat, { id: w.chat.id });
  expect(words()).not.toContain('This chat is getting long');
  await type('Message', 'And then?');
  await tap('Send message');
  await settle(300);
  expect((await repo.getChat(w.db, w.chat.id))!.summary).toBe('alpha beta gamma');
  expect(useChat.getState().busy).toBe(false);
});

it('chat settings: rename, instructions, lorebook, scenario, switching to the cloud, clearing', async () => {
  const w = await world();
  await show(SCREENS.chatSettings, { id: w.chat.id });
  const saved = async () => (await repo.getChat(w.db, w.chat.id))!;
  await tap('New chat'); // the row shows the chat's name
  await type('Rename chat', 'Voyage');
  await tap('Save');
  expect((await saved()).title).toBe('Voyage');
  await type('Your instructions', 'Be brief.');
  await act(async () => find('Your instructions', 'onBlur').props.onBlur());
  await settle();
  expect((await saved()).systemPrompt).toBe('Be brief.');
  await tap('Isles');
  expect(await rp.linkedLorebooks(w.db, 'chat', w.chat.id)).toEqual([w.book]);
  await tap("scenario: Character's own. Change");
  await tap('Storm');
  expect((await saved()).scenarioId).toBe(w.scenario);
  await tap('Model: Gemma. Change model');
  await tap('Big one');
  expect(alerts.at(-1)!.text).toContain('sent to api.example.com');
  expect((await saved()).modelId).toBe(w.model.id); // not before the answer
  await answer('Switch');
  expect((await saved()).modelId).toBe(w.cloud);
  await repo.addTurn(w.db, w.chat.id, 'user', 'x');
  await tap('Delete all messages');
  await answer('Delete messages');
  expect(await repo.loadTurns(w.db, w.chat.id)).toHaveLength(1); // the greeting
});

it('a character keeps its picture and gets its lorebook, and unsaved changes are guarded', async () => {
  const w = await world();
  await repo.updateCharacter(w.db, w.mira.id, { avatarUri: 'file:///mira.jpg' });
  await useLibrary.getState().refresh();
  await show(SCREENS.character, { id: w.mira.id });
  expect(mockRefs.prevented).toBe(false);
  await type('Opening message', 'Ahoy.');
  expect(mockRefs.prevented).toBe(true);
  await tap('Isles');
  await tap('Save');
  expect(mockRouter.back).toHaveBeenCalled();
  expect(await repo.getCharacter(w.db, w.mira.id)).toMatchObject({ greeting: 'Ahoy.', definition: 'A captain.', avatarUri: 'file:///mira.jpg' });
  expect(await rp.linkedLorebooks(w.db, 'character', w.mira.id)).toEqual([w.book]);
  const { deleteAvatar } = jest.requireMock('@/characters/avatar');
  // Says nothing about the picture.
  await act(async () => void (await useLibrary.getState().saveCharacter(w.mira.id, 'assistant', { name: 'Captain Mira' })));
  expect(deleteAvatar.mock.calls.flat()).not.toContain('file:///mira.jpg');
});

it('a message becomes a prompt with a name, which can be copied and found', async () => {
  const w = await world();
  await show(SCREENS.text, { kind: 'prompts', id: 'new', from: handOver('To Blackwater.', 'I am 100% sure.') });
  await type('Name', 'Destination');
  await tap('Save');
  const saved = (await rp.listTexts(w.db, 'prompts')).find((p) => p.name === 'Destination')!;
  expect(saved.content).toBe('I am 100% sure.');
  await show(SCREENS.text, { kind: 'prompts', id: saved.id });
  await tap('Make a copy');
  expect((await rp.listTexts(w.db, 'prompts')).map((p) => p.name)).toContain('Destination (copy)');
  await show(SCREENS.texts, { kind: 'prompts' });
  await type('Search prompts', 'recap');
  expect(words()).toContain('Recap');
  expect(words()).not.toContain('Destination');
});

it('a lorebook: add an entry with keywords, and drop empty ones', async () => {
  const w = await world();
  await show(SCREENS.lorebook, { id: w.book });
  await tap('Add an entry');
  await type('Keywords', 'Kraken, the deep');
  await type('What the model should know', 'It sleeps.');
  await tap('Add an entry');
  await tap('Save');
  const { entries } = (await rp.getLorebook(w.db, w.book))!;
  expect(entries.map((e) => e.keys)).toEqual([['Kraken', 'the deep'], ['Blackwater']]);
});

it('an API model: wrong addresses are refused, and editing one in use stops using it', async () => {
  const w = await world();
  await show(SCREENS.apiModel, { id: 'new' });
  await type('Address', 'http://example.com');
  await type('Model', 'm');
  await tap('Save');
  expect(alerts.at(-1)!.text).toContain('https://');
  expect(mockRouter.back).not.toHaveBeenCalled();
  await engine.ensureLoaded((await repo.getModel(w.db, w.cloud))!);
  await show(SCREENS.apiModel, { id: w.cloud });
  await type('API key', 'new-key');
  await tap('Save');
  expect((await repo.getModel(w.db, w.cloud))!.api).toEqual({ ...API, key: 'new-key' });
  expect(useEngine.getState().loadedModelId).toBeNull();
});

it('the chat list: search, pin, start with a scenario', async () => {
  const w = await world();
  const other = await repo.createChat(w.db, { modelId: w.model.id, title: 'Homework' });
  await repo.addTurn(w.db, other.id, 'user', 'algebra');
  await useLibrary.getState().refresh();
  await show(SCREENS.home);
  await type('Search your chats', 'algebra');
  await settle(400);
  expect(words()).toContain('Homework');
  expect(words()).not.toContain('Welcome aboard');
  await type('Search your chats', '');
  await tap('Options for New chat');
  await tap('Pin to the top');
  expect((await repo.getChat(w.db, w.chat.id))!.pinned).toBe(true);
  await tap('Pinned chats, 1');
  expect(words()).not.toContain('Welcome aboard');
  await tap("scenario: No scenario. Change");
  await tap('Storm');
  await tap('Insert a saved prompt');
  await tap('Recap');
  await tap('Send message');
  const started = mockRouter.push.mock.calls.at(-1)![0].params.id;
  expect((await repo.getChat(w.db, started))!.scenarioId).toBe(w.scenario);
  expect(activeMessage((await repo.loadTurns(w.db, started))[0])!.content).toBe('Recap this.');
});

it('a character exported as JSON comes back the same, and one with gaps points them out', async () => {
  const w = await world();
  const files = jest.requireMock('@/files');
  await rp.linkLorebooks(w.db, 'character', w.mira.id, [w.book]);
  await show(SCREENS.character, { id: w.mira.id });
  await tap('Export as JSON');
  const [, mime, json] = files.saveFile.mock.calls[0];
  expect(mime).toBe('application/json');

  const pick = (text: string) => files.pickFile.mockResolvedValueOnce({ name: 'card.json', uri: 'file:///c', bytes: new TextEncoder().encode(text), done: jest.fn(async () => {}) });
  pick(json);
  await show(SCREENS.characters);
  await tap('Import a character');
  const { id } = mockRouter.push.mock.calls.at(-1)![0].params;
  const { name, definition, greeting, scenario } = (await repo.getCharacter(w.db, id))!;
  expect({ name, definition, greeting, scenario }).toEqual({
    name: 'Mira',
    definition: 'A captain.',
    greeting: 'Welcome aboard, {{user}}.',
    scenario: 'On deck.',
  });
  expect(await rp.linkedLorebooks(w.db, 'character', id)).toHaveLength(1);

  pick(JSON.stringify({ name: 'Bo', description: 'A cook.' }));
  await tap('Import a character');
  const params = mockRouter.push.mock.calls.at(-1)![0].params;
  expect(received(params.from)[0]).toContain('no opening message, no scenario');
  await show(SCREENS.character, params);
  expect(words()).toContain('Opening message (empty)');

  pick('not a card');
  await show(SCREENS.characters);
  await tap('Import a character');
  expect(alerts.at(-1)!.text).toContain("Couldn't import that file");
});

/** Press and hold an item of a list. */
async function hold(label: string) {
  await act(async () => find(label, 'onLongPress').props.onLongPress());
}

it('a message replies to another: from its menu or a swipe, quoted above the box and in the chat', async () => {
  const w = await world();
  await show(SCREENS.chat, { id: w.chat.id });
  const menu = async () => {
    const [more] = tree!.root.findAll((n) => matches(n, 'More', 'onPress') && n.props.label === 'More');
    await act(async () => more.props.onPress());
  };
  await menu();
  await tap('Reply');
  expect(words()).toContain('Replying to  Mira');
  await tap("Don't reply to this message");
  expect(words()).not.toContain('Replying to');
  await menu();
  await tap('Reply');
  await type('Message', 'Thanks.');
  await tap('Send message');
  expect(words()).not.toContain('Replying to');
  const { turns } = useChat.getState();
  expect(turns[1].replyTo).toBe(turns[0].id);
  expect(mockModel.sent.at(-1)).toContain('Welcome aboard, User.');
  await tap('In reply to Mira. Go there');
  expect(useChat.getState().focus).toEqual({ turnId: turns[0].id });
});

it('sending a message goes to the newest one; deleting the last one stays where it is', async () => {
  const w = await world();
  await repo.addTurn(w.db, w.chat.id, 'user', 'One');
  await show(SCREENS.chat, { id: w.chat.id });
  const scroll = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
  await type('Message', 'Two');
  await tap('Send message');
  expect(scroll).toHaveBeenCalledWith({ offset: 0, animated: true });
  scroll.mockClear();
  await act(async () => {
    const mine = useChat.getState().turns.findLast((t) => t.role === 'user')!;
    useChat.setState({ turns: useChat.getState().turns.filter((t) => t.id !== mine.id) });
  });
  expect(scroll).not.toHaveBeenCalled();
  scroll.mockRestore();
});

it('search in a chat steps through the matches, newest first', async () => {
  const w = await world();
  const first = await repo.addTurn(w.db, w.chat.id, 'user', 'The *Kraken* sleeps');
  await repo.addTurn(w.db, w.chat.id, 'assistant', 'Does it?');
  const last = await repo.addTurn(w.db, w.chat.id, 'user', 'a kraken never does');
  await show(SCREENS.chat, { id: w.chat.id });
  await tap('Search in this chat');
  await type('Search this chat', 'KRAKEN');
  expect(words()).toContain('2/2');
  expect(useChat.getState().focus?.turnId).toBe(last.id);
  await tap('Earlier match');
  expect(words()).toContain('1/2');
  expect(useChat.getState().focus?.turnId).toBe(first.id);
  await expect(tap('Earlier match')).rejects.toThrow('disabled');
  await type('Search this chat', 'whale');
  expect(words()).toContain('None');
  await tap('Close the search');
  expect(words()).not.toContain('None');
});

it('several messages are deleted at once, after one question', async () => {
  const w = await world();
  for (const text of ['one', 'two', 'three']) await repo.addTurn(w.db, w.chat.id, 'user', text);
  await show(SCREENS.chat, { id: w.chat.id });
  const [more] = tree!.root.findAll((n) => matches(n, 'More', 'onPress') && n.props.label === 'More');
  await act(async () => more.props.onPress());
  await tap('Select messages');
  await tap('Select the message: one');
  expect(words()).toContain('2 selected');
  await tap('Delete the selected ones');
  expect(alerts.at(-1)!.text).toContain('Delete 2 messages?');
  await answer('Delete');
  expect((await repo.loadTurns(w.db, w.chat.id)).map((t) => activeMessage(t)!.content)).toEqual(['Welcome aboard, User.', 'two']);
  expect(words()).not.toContain('selected');
});

it('a picture opens over the chat, and two taps on the name open the character', async () => {
  const w = await world();
  await show(SCREENS.chat, { id: w.chat.id });
  await tap('Picture of Mira');
  expect(words()).toContain('Mira has no picture yet');
  await act(async () => {
    await repo.updateCharacter(w.db, w.mira.id, { avatarUri: 'file:///mira.jpg' });
    await useLibrary.getState().refresh();
  });
  await tap('Picture of Mira');
  expect(useChat.getState().pictureOf).toBe(w.mira.id);
  await tap('Close the picture');
  expect(useChat.getState().pictureOf).toBeNull();

  const title = () => find('Mira: New chat', 'onPress').props;
  const at = (timestamp: number) => act(async () => title().onPress({ nativeEvent: { timestamp } }));
  await at(1000);
  await at(2000); // too slow to be one gesture
  expect(mockRouter.push).not.toHaveBeenCalled();
  await at(2200);
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/character/[id]', params: { id: w.mira.id } });
});

it('a chat tile shows the character, then the name it was given or the latest message; the model can suggest one', async () => {
  const w = await world();
  await repo.addTurn(w.db, w.chat.id, 'user', 'Where to?');
  await repo.addTurn(w.db, w.chat.id, 'assistant', '<div>**North**</div>');
  await useLibrary.getState().refresh();
  await show(SCREENS.home);
  expect(words()).toContain('Mira');
  expect(words()).toContain('North');
  expect(words()).not.toMatch(/Where to\?|div|\*/);
  await tap('Options for Where to?');
  await tap('Suggest a name');
  await settle();
  expect((await repo.getChat(w.db, w.chat.id))!.named).toBe(false); // not before "Save"
  await tap('Save');
  expect(await repo.getChat(w.db, w.chat.id)).toMatchObject({ title: 'alpha beta gamma', named: true });
  expect(words()).toContain('alpha beta gamma');
  expect(words()).not.toContain('North');
});

it('chats: filter, sort, and delete or export several', async () => {
  const w = await world();
  const files = jest.requireMock('@/files');
  for (const title of ['Beta', 'Alpha', 'Gamma']) {
    const chat = await repo.createChat(w.db, { modelId: w.model.id, title });
    await repo.addTurn(w.db, chat.id, 'user', `in ${title}`);
  }
  await useLibrary.getState().refresh();
  await show(SCREENS.home);
  await tap('Filter');
  await tap('Mira');
  expect(words()).not.toContain('Alpha');
  await tap('Remove the filter Mira');
  await tap('Sort: Last used');
  await tap('Name, A to Z');
  expect(words()).toMatch(/Alpha.*Beta.*Gamma/);
  await act(async () => useLibrary.getState().refresh());
  expect(useLibrary.getState().sorts.chats).toBe('name'); // remembered

  await hold('Open chat Alpha');
  await tap('Select chat Beta');
  await tap('Export the selected ones');
  await answer('As text');
  const [name, list] = files.saveZip.mock.calls[0];
  expect([name, ...list.map((f: { name: string }) => f.name)]).toEqual(['Chats', 'Alpha.txt', 'Beta.txt']);
  expect(await list[0].make()).toContain('You:\nin Alpha');
  await hold('Open chat Alpha');
  await tap('Export the selected ones');
  await answer('As PDF');
  expect(files.savePdf.mock.calls[0][1]).toContain('<h1>Alpha</h1>');
  await hold('Open chat Alpha');
  // A search hides what was picked: it must not be deleted unseen.
  await tap('Select chat Gamma');
  await type('Search your chats', 'gamma');
  await settle(400);
  expect(words()).toContain('1 selected');
  await tap('Delete the selected ones');
  await answer('Delete');
  expect((await repo.listChats(w.db)).map((c) => c.title).sort()).toEqual(['Alpha', 'Beta', 'New chat']);
});

it('characters: several go into one ZIP, come back from it, and built-in ones stay', async () => {
  const w = await world();
  const files = jest.requireMock('@/files');
  await repo.createCharacter(w.db, { kind: 'assistant', name: 'Bo', definition: 'A cook.', cardJson: JSON.stringify({ tags: ['food'], creator: 'Sam' }) });
  await useLibrary.getState().refresh();
  await show(SCREENS.characters);
  expect(words()).toContain('by  Sam');
  await hold('Edit Bo');
  await tap('Select all');
  expect(words()).toContain('3 selected');
  await tap('Export the selected ones');
  const list: { name: string; make: () => Promise<string> }[] = files.saveZip.mock.calls[0][1];
  expect(list.map((f) => f.name)).toEqual(['Assistant.json', 'Bo.json', 'Mira.json']);

  await hold('Edit Bo');
  await tap('Select all');
  await tap('Delete the selected ones');
  expect(alerts.at(-1)!.text).toContain('Delete 2 characters?');
  await answer('Delete');
  expect((await repo.listCharacters(w.db, 'assistant')).map((c) => c.name)).toEqual(['Assistant']);

  const { zipSync } = jest.requireActual('fflate');
  const utf8 = (text: string) => new TextEncoder().encode(text);
  const bytes = zipSync({
    'Bo.json': utf8(await list[1].make()),
    'Isles.json': utf8(JSON.stringify({ name: 'Isles 2', description: 'About', entries: { 0: { key: ['a'], content: 'c' } } })),
    'bad.json': utf8('{}'),
  });
  files.pickFile.mockResolvedValueOnce({ name: 'c.zip', uri: 'file:///z', bytes, done: jest.fn(async () => {}) });
  await tap('Import a character');
  expect(alerts.at(-1)!.text).toContain('Imported 1 character and 1 lorebook');
  expect(alerts.at(-1)!.text).toContain('bad.json');
  expect((await repo.listCharacters(w.db, 'assistant')).map((c) => c.name)).toEqual(['Assistant', 'Bo']);
  expect((await rp.listLorebooks(w.db)).map((b) => b.name)).toContain('Isles 2');
});

it('lorebooks, personas and prompts: pick several and delete them, but not the built-in one', async () => {
  const w = await world();
  const me = await repo.createCharacter(w.db, { kind: 'user', name: 'Sam' });
  await rp.saveText(w.db, 'prompts', null, 'Again', 'Again.');
  await useLibrary.getState().refresh();
  await show(SCREENS.lorebooks);
  await hold('Open Isles');
  await tap('Delete the selected ones');
  await answer('Delete');
  expect(await rp.listLorebooks(w.db)).toEqual([]);
  await show(SCREENS.personas);
  await hold('Use Sam for new chats');
  await tap('Select You');
  expect(words()).toContain('1 selected');
  await tap('Delete the selected ones');
  await answer('Delete');
  expect(await repo.getCharacter(w.db, me.id)).toBeNull();
  await show(SCREENS.texts, { kind: 'prompts' });
  await hold('Open Again');
  await tap('Select all');
  await tap('Delete the selected ones');
  expect(alerts.at(-1)!.text).toContain('Delete 2 prompts?');
  await answer('Delete');
  expect(await rp.listTexts(w.db, 'prompts')).toEqual([]);
});

it('author and information are edited on the page, shown with their HTML as words, and kept from the model', async () => {
  const w = await world();
  await show(SCREENS.character, { id: w.mira.id });
  await type('Author', 'Sam');
  await type('Information', '<div>Best played *slowly*</div>');
  await tap('Save');
  await show(SCREENS.character, { id: w.mira.id });
  expect(words()).toContain('slowly');
  expect(words()).not.toContain('div');
  await show(SCREENS.chat, { id: w.chat.id });
  await type('Message', 'Hi');
  await tap('Send message');
  expect(`${mockModel.systemPrompt}${JSON.stringify(mockModel.context)}`).not.toMatch(/slowly|Sam/);
  await show(SCREENS.lorebook, { id: w.book });
  await type('Author', 'Ann');
  await tap('Save');
  expect(await rp.getLorebook(w.db, w.book)).toMatchObject({ author: 'Ann', entries: [{ name: 'Port' }] });
});

it('sharing a model explains itself, and says when the build has no server', async () => {
  const w = await world();
  await show(SCREENS.server);
  expect(words()).toContain("can't share models");
  expect(words()).toContain('mllm-0707••••');
  expect(await repo.getPref(w.db, repo.PREF_SERVER_KEY)).toMatch(/^mllm-[0-9a-f]{48}$/);
  await act(async () => find('Allow devices on the same Wi-Fi', 'onChange').props.onChange(true));
  expect(alerts.at(-1)!.text).toContain("isn't encrypted");
});
