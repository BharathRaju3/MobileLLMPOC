import { ACCENTS, PALETTES } from '@/constants/theme';
import * as repo from '@/db/repo';
import { DEFAULT_APPEARANCE, parseAppearance, readableOn, resolveTheme } from '@/theme/appearance';

import { memoryDb } from './helpers/memoryDb';

describe('parseAppearance', () => {
  it('keeps valid choices and repairs unknown ones', () => {
    expect(parseAppearance('{"mode":"midnight","accent":"teal"}')).toEqual({ mode: 'midnight', accent: 'teal' });
    expect(parseAppearance('{"mode":"neon","accent":"toString"}')).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance('{oops')).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance(null)).toEqual(DEFAULT_APPEARANCE);
  });
});

describe('resolveTheme', () => {
  it('follows the phone in system mode, and ignores it otherwise', () => {
    expect(resolveTheme(DEFAULT_APPEARANCE, 'dark').palette).toBe('dark');
    expect(resolveTheme(DEFAULT_APPEARANCE, 'light').palette).toBe('light');
    expect(resolveTheme({ mode: 'midnight', accent: 'blue' }, 'light')).toMatchObject({ palette: 'midnight', dark: true });
  });

  it('uses the accent shade made for the background', () => {
    const light = resolveTheme({ mode: 'light', accent: 'green' }, 'light').colors;
    const dark = resolveTheme({ mode: 'dark', accent: 'green' }, 'light').colors;
    expect(light.accent).toBe(ACCENTS.green.light[0]);
    expect(dark.accent).toBe(ACCENTS.green.dark[0]);
    expect(dark.bubbleUser).toBe(ACCENTS.green.dark[1]);
    expect(dark.background).toBe(PALETTES.dark.colors.background);
  });

  it("lets a chat's own accent win, and ignores an unknown one", () => {
    const app = { mode: 'light' as const, accent: 'blue' as const };
    expect(resolveTheme(app, 'light', 'pink').colors.accent).toBe(ACCENTS.pink.light[0]);
    expect(resolveTheme(app, 'light', 'nope').colors.accent).toBe(ACCENTS.blue.light[0]);
    expect(resolveTheme(app, 'light', null).colors.accent).toBe(ACCENTS.blue.light[0]);
  });
});

describe('readableOn', () => {
  it('picks white on dark fills and dark text on light ones', () => {
    expect(readableOn('#000000')).toBe('#ffffff');
    expect(readableOn('#208AEF')).toBe('#ffffff');
    expect(readableOn('#ffffff')).toBe('#0B1220');
    expect(readableOn('#4CC38A')).toBe('#0B1220');
  });
});

describe('per-chat accent', () => {
  it('is stored on the chat and cleared back to the app theme', async () => {
    const db = await memoryDb();
    const chat = await repo.createChat(db, { modelId: null });
    expect(chat.accent).toBeNull();
    await repo.setChatAccent(db, chat.id, 'violet');
    expect((await repo.getChat(db, chat.id))?.accent).toBe('violet');
    await repo.setChatAccent(db, chat.id, null);
    expect((await repo.getChat(db, chat.id))?.accent).toBeNull();
  });
});
