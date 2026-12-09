/**
 * The chosen theme, loaded at startup and saved in preferences. It also tells
 * the native side (status bar, tab bar, system dialogs) whether we're light or
 * dark, so they match a forced theme rather than the phone's setting.
 */
import { Appearance as RNAppearance, Platform } from 'react-native';
import { create } from 'zustand';

import type { AccentId } from '@/constants/theme';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { DEFAULT_APPEARANCE, parseAppearance, type Appearance, type ThemeMode } from '@/theme/appearance';
import { PALETTES } from '@/constants/theme';

export const PREF_APPEARANCE = 'appearance';

function applyNative(mode: ThemeMode): void {
  if (Platform.OS === 'web') return;
  RNAppearance.setColorScheme(mode === 'system' ? 'unspecified' : PALETTES[mode].dark ? 'dark' : 'light');
}

interface AppearanceState extends Appearance {
  load: () => Promise<void>;
  setMode: (mode: ThemeMode) => Promise<void>;
  setAccent: (accent: AccentId) => Promise<void>;
}

export const useAppearance = create<AppearanceState>((set, get) => {
  const save = async (next: Appearance) => {
    set(next);
    applyNative(next.mode);
    await repo.setPref(await getDb(), PREF_APPEARANCE, JSON.stringify(next));
  };
  return {
    ...DEFAULT_APPEARANCE,
    load: async () => {
      const next = parseAppearance(await repo.getPref(await getDb(), PREF_APPEARANCE));
      set(next);
      applyNative(next.mode);
    },
    setMode: (mode) => save({ mode, accent: get().accent }),
    setAccent: (accent) => save({ mode: get().mode, accent }),
  };
});
