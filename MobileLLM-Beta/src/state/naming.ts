/** Asks a chat's own model for a name. Works from the chat list too, with the chat not open. */
import * as gen from '@/chat/generate';
import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { keepRunning } from '@/state/awake';
import { engine } from '@/state/engine';
import type { Chat } from '@/types/ChatTypes';

/** Null when stopped through `signal`. Throws with a message for the user. */
export async function suggestChatName(chat: Chat, signal: AbortSignal): Promise<string | null> {
  const status = engine.getState();
  if (status.generating && !status.stopping) throw new Error('The model is busy writing. Wait for it to finish, and try again.');
  const db = await getDb();
  const model = chat.modelId ? await repo.getModel(db, chat.modelId) : null;
  if (!model) throw new Error('The model this chat used was removed. Pick another one in the chat first.');
  const release = keepRunning('Thinking of a name');
  try {
    await engine.ensureLoaded(model);
    return await gen.suggestName({ db, engine, signal }, chat);
  } finally {
    release();
  }
}
