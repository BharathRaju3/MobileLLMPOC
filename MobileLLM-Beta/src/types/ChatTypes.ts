/**
 * Domain types, adapted from Project_Docs/Beta/DB/Entity Relationship Diagram.jpg.
 *
 *   chat 1──* turn 1──* message      (turn.activeMessageId = the variant shown, "< i/n >")
 *   chat *──1 model                  (llmUsed)
 *   chat *──* character              (charRoleInChat: one partner, one user persona)
 *   turn *──1 character              (Partner & User: who wrote the turn)
 *   preferences: key/value           (preferred LLM, default persona, …)
 *
 * A turn keeps its role too: the model needs user/assistant, whoever plays them.
 *
 * IDs are UUIDv7: they sort by creation time, so ORDER BY id is chronological.
 */
import type { ChatSettings } from '@/chat/settings';
import type { GenerationStats, Role } from '@/engine/types';

export type { Role };

export type MessageStatus = 'generating' | 'complete' | 'stopped' | 'error';

export interface Message {
  id: string;
  turnId: string;
  content: string;
  status: MessageStatus;
  error: string | null;
  stats: GenerationStats | null;
  createdAt: number;
  updatedAt: number;
}

export interface Turn {
  id: string;
  chatId: string;
  role: Role;
  /** Who wrote it; null if that character was deleted (show the built-in one). */
  characterId: string | null;
  activeMessageId: string | null;
  createdAt: number;
  /** All variants, oldest first. */
  messages: Message[];
}

export interface Chat {
  id: string;
  title: string;
  modelId: string | null;
  /** The chat's own instructions, added after the character's. */
  systemPrompt: string | null;
  /** The chat's own settings, or null to follow the app defaults. */
  settings: ChatSettings | null;
  /** The chat's own accent colour (an ACCENTS id), or null to follow the app theme. */
  accent: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ChatListItem extends Chat {
  lastMessage: string | null;
  /** The character the user is chatting with. */
  partnerId: string;
}

/** 'assistant': a character the model plays. 'user': a persona the user plays. */
export type CharacterKind = 'assistant' | 'user';

export interface Character {
  id: string;
  kind: CharacterKind;
  name: string;
  /** Personality and instructions (assistant) or what the model should know about the user (persona). */
  definition: string;
  /** file:// URI of the square picture in app storage, or null for initials. */
  avatarUri: string | null;
  /** The two built-ins (Assistant, You) can be edited but not deleted. */
  builtin: boolean;
  createdAt: number;
  updatedAt: number;
}

export type MemberRole = 'partner' | 'user';

/** The two characters in a chat. */
export interface ChatMembers {
  partner: Character;
  user: Character;
}

export type ModelSource = 'catalog' | 'imported';

export interface InstalledModel {
  id: string;
  name: string;
  source: ModelSource;
  /** Set for catalog downloads; unique, so the same model can't be added twice (NFR #25). */
  catalogId: string | null;
  /** Absolute path (no file:// prefix). */
  filePath: string;
  sizeBytes: number;
  createdAt: number;
}

/** The message a turn currently shows. */
export function activeMessage(turn: Turn): Message | undefined {
  return turn.messages.find((m) => m.id === turn.activeMessageId) ?? turn.messages[turn.messages.length - 1];
}
