/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

// Every color in the app comes from here (NFR #43, B44: theme variables).
// A theme is a background palette (ER diagram: userPreferences.bgColor) plus
// an accent (highlightColor); src/theme/appearance.ts combines the two, so a
// new theme is one more entry below, no rebuild of the screens.
export type Palette = {
  text: string;
  background: string;
  backgroundElement: string;
  backgroundSelected: string;
  textSecondary: string;
  accent: string;
  onAccent: string;
  bubbleUser: string;
  onBubbleUser: string;
  bubbleAssistant: string;
  border: string;
  danger: string;
  warning: string;
  success: string;
};
export type ThemeColor = keyof Palette;

const light: Palette = {
  text: '#000000',
  background: '#ffffff',
  backgroundElement: '#F0F0F3',
  backgroundSelected: '#E0E1E6',
  textSecondary: '#60646C',
  accent: '#208AEF',
  onAccent: '#ffffff',
  bubbleUser: '#208AEF',
  onBubbleUser: '#ffffff',
  bubbleAssistant: '#F0F0F3',
  border: '#D9D9E0',
  danger: '#D93036',
  warning: '#B25E09',
  success: '#2A7E3B',
};

const dark: Palette = {
  text: '#ffffff',
  background: '#000000',
  backgroundElement: '#212225',
  backgroundSelected: '#2E3135',
  textSecondary: '#B0B4BA',
  accent: '#3B9EFF',
  onAccent: '#ffffff',
  bubbleUser: '#1F6FBF',
  onBubbleUser: '#ffffff',
  bubbleAssistant: '#212225',
  border: '#363A3F',
  danger: '#FF6369',
  warning: '#FFB224',
  success: '#4CC38A',
};

/** The navy of the splash screen, for a dark theme that isn't black. */
const midnight: Palette = {
  ...dark,
  text: '#E8EEF8',
  background: '#0E1626',
  backgroundElement: '#18233A',
  backgroundSelected: '#22304D',
  textSecondary: '#9AA8C0',
  bubbleAssistant: '#18233A',
  border: '#2A3A58',
};

export const Colors = { light, dark } as const;

export type PaletteId = 'light' | 'dark' | 'midnight';
export const PALETTES: Record<PaletteId, { name: string; dark: boolean; colors: Palette }> = {
  light: { name: 'Light', dark: false, colors: light },
  dark: { name: 'Dark', dark: true, colors: dark },
  midnight: { name: 'Midnight', dark: true, colors: midnight },
};

/** Accents: [accent, user bubble] for light backgrounds, then for dark ones. */
export const ACCENTS = {
  blue: { name: 'Blue', light: ['#208AEF', '#208AEF'], dark: ['#3B9EFF', '#1F6FBF'] },
  violet: { name: 'Violet', light: ['#6E56CF', '#6E56CF'], dark: ['#9E8CFC', '#5B47B8'] },
  green: { name: 'Green', light: ['#2A7E3B', '#2A7E3B'], dark: ['#4CC38A', '#1F7A4D'] },
  orange: { name: 'Orange', light: ['#C2410C', '#C2410C'], dark: ['#FF8B3E', '#B4520F'] },
  pink: { name: 'Pink', light: ['#C2298A', '#C2298A'], dark: ['#F76BB5', '#A3246F'] },
  teal: { name: 'Teal', light: ['#0D7D86', '#0D7D86'], dark: ['#2EC4CF', '#0F6D74'] },
} as const satisfies Record<string, { name: string; light: readonly [string, string]; dark: readonly [string, string] }>;
export type AccentId = keyof typeof ACCENTS;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
