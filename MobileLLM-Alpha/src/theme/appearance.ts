/**
 * The app's look, as the user chose it: which background palette ("system"
 * follows the phone) and which accent. Pure functions, so they're unit-tested
 * and shared by the store, the hook and the chat screen's per-chat accent.
 */
import { ACCENTS, PALETTES, type AccentId, type Palette, type PaletteId } from '@/constants/theme';

export type ThemeMode = 'system' | PaletteId;

export type Appearance = { mode: ThemeMode; accent: AccentId };

export const DEFAULT_APPEARANCE: Appearance = { mode: 'system', accent: 'blue' };

export const THEME_MODES: ThemeMode[] = ['system', 'light', 'dark', 'midnight'];

export function isAccent(v: unknown): v is AccentId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(ACCENTS, v);
}

function isMode(v: unknown): v is ThemeMode {
  return v === 'system' || (typeof v === 'string' && Object.prototype.hasOwnProperty.call(PALETTES, v));
}

/** Stored JSON → a valid appearance; anything unknown falls back to the default. */
export function parseAppearance(json: string | null | undefined): Appearance {
  if (!json) return DEFAULT_APPEARANCE;
  try {
    const v = JSON.parse(json) as Partial<Appearance>;
    return {
      mode: isMode(v.mode) ? v.mode : DEFAULT_APPEARANCE.mode,
      accent: isAccent(v.accent) ? v.accent : DEFAULT_APPEARANCE.accent,
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

/** Relative luminance (WCAG) of #rrggbb. */
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/**
 * Text colour for a filled button or bubble: white while it keeps WCAG's 3:1
 * for bold/large text and controls, near-black on fills too light for that.
 */
export function readableOn(bg: string): string {
  return 1.05 / (luminance(bg) + 0.05) >= 3 ? '#ffffff' : '#0B1220';
}

export type ResolvedTheme = { palette: PaletteId; dark: boolean; colors: Palette };

/**
 * The colours to draw with. `system` is the phone's light/dark setting;
 * `accentOverride` is a chat's own accent (B30: a theme per chat).
 */
export function resolveTheme(
  appearance: Appearance,
  system: 'light' | 'dark',
  accentOverride?: string | null,
): ResolvedTheme {
  const palette: PaletteId = appearance.mode === 'system' ? system : appearance.mode;
  const base = PALETTES[palette];
  const accentId = isAccent(accentOverride) ? accentOverride : appearance.accent;
  const [accent, bubbleUser] = ACCENTS[accentId][base.dark ? 'dark' : 'light'];
  return {
    palette,
    dark: base.dark,
    colors: {
      ...base.colors,
      accent,
      onAccent: readableOn(accent),
      bubbleUser,
      onBubbleUser: readableOn(bubbleUser),
    },
  };
}
