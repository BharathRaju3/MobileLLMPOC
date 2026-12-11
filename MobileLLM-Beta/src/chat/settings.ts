/**
 * Chat settings (PRD: "length and creativity", "three default setting
 * profiles", "save profiles & apply them to chats or globally").
 *
 *   preset (Precise / Balanced / Creative / your own)  ──copy──►  settings
 *   app defaults (preferences)  ◄── a chat without its own settings uses these
 *   chat.settings (own copy)    ──►  sampler for the engine + a length line in the system prompt
 *
 * Presets are templates: applying one copies its values, so editing a preset
 * later doesn't silently change existing chats.
 */
import type { Sampler } from '@/engine/types';

export type ResponseLength = 'short' | 'normal' | 'detailed';

export interface ChatSettings extends Sampler {
  length: ResponseLength;
}

export interface Preset {
  id: string;
  name: string;
  settings: ChatSettings;
  builtin: boolean;
}

/** Built-in presets, seeded by migration 3. Balanced matches LiteRT-LM's own defaults. */
export const BUILTIN_PRESETS: Preset[] = [
  {
    id: 'precise',
    name: 'Precise',
    builtin: true,
    settings: { temperature: 0.2, topK: 10, topP: 0.8, length: 'short' },
  },
  {
    id: 'balanced',
    name: 'Balanced',
    builtin: true,
    settings: { temperature: 0.7, topK: 40, topP: 0.95, length: 'normal' },
  },
  {
    id: 'creative',
    name: 'Creative',
    builtin: true,
    settings: { temperature: 1.1, topK: 64, topP: 0.98, length: 'detailed' },
  },
];

export const DEFAULT_SETTINGS: ChatSettings = BUILTIN_PRESETS[1].settings;

export const LIMITS = {
  temperature: { min: 0, max: 2, step: 0.05 },
  topK: { min: 1, max: 100, step: 1 },
  topP: { min: 0.05, max: 1, step: 0.01 },
} as const;

const LENGTHS: ResponseLength[] = ['short', 'normal', 'detailed'];

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/** Read settings stored as JSON, repairing anything missing or out of range. */
export function parseSettings(json: string | null | undefined, fallback: ChatSettings = DEFAULT_SETTINGS): ChatSettings | null {
  if (!json) return null;
  let raw: Partial<ChatSettings>;
  try {
    raw = JSON.parse(json) as Partial<ChatSettings>;
  } catch {
    return null;
  }
  return {
    temperature: clamp(raw.temperature, LIMITS.temperature.min, LIMITS.temperature.max, fallback.temperature),
    topK: Math.round(clamp(raw.topK, LIMITS.topK.min, LIMITS.topK.max, fallback.topK)),
    topP: clamp(raw.topP, LIMITS.topP.min, LIMITS.topP.max, fallback.topP),
    length: LENGTHS.includes(raw.length as ResponseLength) ? (raw.length as ResponseLength) : fallback.length,
  };
}

export function samplerOf(s: ChatSettings): Sampler {
  return { temperature: s.temperature, topK: s.topK, topP: s.topP };
}

/** Response length is asked for in words: the model has no reliable length dial. */
export function lengthInstruction(length: ResponseLength): string | null {
  switch (length) {
    case 'short':
      return 'Keep your replies short: a few sentences at most, unless asked for more.';
    case 'detailed':
      return 'Give thorough, detailed replies with explanations and examples.';
    default:
      return null;
  }
}

export function sameSettings(a: ChatSettings, b: ChatSettings): boolean {
  return a.temperature === b.temperature && a.topK === b.topK && a.topP === b.topP && a.length === b.length;
}

/** The preset these settings match exactly, if any (to highlight its chip). */
export function matchingPreset(settings: ChatSettings, presets: Preset[]): Preset | undefined {
  return presets.find((p) => sameSettings(p.settings, settings));
}
