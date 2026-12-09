/**
 * The colours to draw with: the user's theme (Settings → Appearance), with a
 * chat's own accent inside <ChatAccent>. Every component reads colours from
 * here, never from a literal (NFR #43).
 */
import { createContext, useContext } from 'react';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAppearance } from '@/state/appearance';
import { resolveTheme, type ResolvedTheme } from '@/theme/appearance';

/** A chat's accent for everything rendered inside it; null follows the app. */
export const ChatAccent = createContext<string | null>(null);

export function useResolvedTheme(): ResolvedTheme {
  const system = useColorScheme() === 'dark' ? 'dark' : 'light';
  const mode = useAppearance((s) => s.mode);
  const accent = useAppearance((s) => s.accent);
  const chatAccent = useContext(ChatAccent);
  return resolveTheme({ mode, accent }, system, chatAccent);
}

export function useTheme() {
  return useResolvedTheme().colors;
}
