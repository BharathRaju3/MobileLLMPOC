/**
 * Domain types, adapted from Project_Docs/DB/Entity Relationship Diagram.jpg.
 *
 *   chat 1──* turn 1──* message      (turn.activeMessageId = the variant shown, "< i/n >")
 *   chat *──1 model                  (llmUsed)
 *   preferences: key/value           (preferred LLM, …)
 *
 * The diagram's `character` entity (personas) is out of scope for V1 per the
 * charter, so a turn carries a role instead of a character id.
 *
 * IDs are UUIDv7: they sort by creation time, so ORDER BY id is chronological.
 */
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
  activeMessageId: string | null;
  createdAt: number;
  /** All variants, oldest first. */
  messages: Message[];
}

export interface Chat {
  id: string;
  title: string;
  modelId: string | null;
  systemPrompt: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ChatListItem extends Chat {
  lastMessage: string | null;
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
