/**
 * Domain types, adapted from Project_Docs/Beta/DB/Entity Relationship Diagram.jpg.
 *
 *   chat 1──* turn 1──* message      (turn.activeMessageId = the variant shown, "< i/n >")
 *   chat *──1 model                  (llmUsed)
 *   chat *──* character              (charRoleInChat: one partner, one user persona)
 *   turn *──1 character              (Partner & User: who wrote the turn)
 *   chat *──1 scenario, *──* lorebook; character *──1 system prompt, *──* lorebook
 *   preferences: key/value           (preferred LLM, default persona, …)
 *
 * A turn keeps its role too: the model needs user/assistant, whoever plays them.
 *
 * IDs are UUIDv7: they sort by the phone's clock at creation. Turns have a
 * position as well, because a clock can be set back.
 */
import type { ChatSettings } from '@/chat/settings';
import type { ApiConfig, GenerationStats, Role } from '@/engine/types';

export type { Role };

export type MessageStatus = 'generating' | 'complete' | 'stopped' | 'error';

export interface Message {
  id: string;
  turnId: string;
  content: string;
  status: MessageStatus;
  error: string | null;
  stats: GenerationStats | null;
  /** The model that wrote it (the last one, if another carried on); null for the user's and for greetings. */
  modelName: string | null;
  /** Kept in front of the model for good, however long the chat gets. */
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Turn {
  id: string;
  chatId: string;
  /** Its place in the chat. Rises from turn to turn; deleted turns leave gaps. */
  position: number;
  role: Role;
  /** Who wrote it; null if that character was deleted (show the built-in one). */
  characterId: string | null;
  activeMessageId: string | null;
  /** The earlier turn the user replied to, unless that was deleted. */
  replyTo: string | null;
  createdAt: number;
  /** All variants, oldest first. */
  messages: Message[];
}

export interface Chat {
  id: string;
  title: string;
  /** The user chose the title; otherwise it is the start of the first message. */
  named: boolean;
  modelId: string | null;
  /** The chat's own instructions, added after the character's. */
  systemPrompt: string | null;
  /** The chat's own settings, or null to follow the app defaults. */
  settings: ChatSettings | null;
  /** The chat's own accent colour (an ACCENTS id), or null to follow the app theme. */
  accent: string | null;
  /** The scene; null uses the character's own. */
  scenarioId: string | null;
  /** What happened so far, written by the model or the user. */
  summary: string | null;
  /** The summary stands in for every turn up to this position; null: the model still reads every turn. */
  summaryUntil: number | null;
  /** The chat this one was branched from, unless that was deleted. */
  parentId: string | null;
  /** Shown at the top of the chat list. */
  pinned: boolean;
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
  /** Its opening message in a new chat; empty: the user starts. */
  greeting: string;
  /** The scene for chats that don't pick another. */
  scenario: string;
  /** Example dialogue that shows how it talks. */
  examples: string;
  /** Null: the app's system prompt. */
  systemPromptId: string | null;
  /** The card it was imported from, or null. */
  cardJson: string | null;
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

/** A named piece of text: a scenario, a system prompt or a saved prompt. */
export interface TextItem {
  id: string;
  name: string;
  content: string;
  builtin: boolean;
  createdAt: number;
  updatedAt: number;
}
export type TextKind = 'scenarios' | 'system_prompts' | 'prompts';

export interface Lorebook {
  id: string;
  name: string;
  /** Who made it, and what they say about it. Never sent to the model. */
  author: string;
  info: string;
  entryCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface LoreEntry {
  id: string;
  name: string;
  /** Words that bring the entry up when they appear in the chat. */
  keys: string[];
  content: string;
  enabled: boolean;
  /** In every reply, whatever the chat is about. */
  always: boolean;
  /** Imported fields this app doesn't use, kept for export (src/formats/cards.ts). */
  extraJson?: string | null;
}

export type ModelSource = 'catalog' | 'imported' | 'api';

export interface InstalledModel {
  id: string;
  name: string;
  source: ModelSource;
  /** Set for catalog downloads; unique, so the same model can't be added twice (NFR #25). */
  catalogId: string | null;
  /** Absolute path (no file:// prefix). */
  filePath: string;
  sizeBytes: number;
  /** Set for a model behind an API: the chat is sent there. */
  api: ApiConfig | null;
  createdAt: number;
}

/** The message a turn currently shows. */
export function activeMessage(turn: Turn): Message | undefined {
  return turn.messages.find((m) => m.id === turn.activeMessageId) ?? turn.messages[turn.messages.length - 1];
}
