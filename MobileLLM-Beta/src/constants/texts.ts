/** What the three kinds of saved text are called and explained as. */
import type { TextKind } from '@/types/ChatTypes';

interface TextCopy {
  title: string;
  about: string;
  create: string;
  contentLabel: string;
  placeholder: string;
}

export const TEXT_COPY: Record<TextKind, TextCopy> = {
  scenarios: {
    title: 'Scenarios',
    about: 'Where a chat takes place and what is going on. Pick one when you start a chat, or in its settings.',
    create: 'New scenario',
    contentLabel: 'What is going on',
    placeholder: 'e.g. A snowed-in mountain hotel. The power is out, and one of the guests is missing.',
  },
  prompts: {
    title: 'Prompts',
    about: 'Messages you write often. Insert them with the bookmark button in the message box, or use one as the instructions of a chat.',
    create: 'New prompt',
    contentLabel: 'Prompt',
    placeholder: 'e.g. Summarise this in three bullet points:',
  },
  system_prompts: {
    title: 'System prompts',
    about:
      'The frame the model reads before everything else. The one marked with a dot is used by every character without its own. Not sure? Keep "Default".',
    create: 'New system prompt',
    contentLabel: 'System prompt',
    placeholder: 'e.g. Stay in character at all times. Write in the present tense.\n\n{{character}}\n\n{{scenario}}',
  },
};

/** The kind in a route, which can be anything. */
export const textKind = (value: string | undefined): TextKind =>
  value === 'system_prompts' || value === 'prompts' ? value : 'scenarios';
