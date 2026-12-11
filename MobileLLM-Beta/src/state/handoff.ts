/**
 * Text for the next screen. Expo Router puts parameters in a URL and decodes
 * them more than once, so a message with a "%" would arrive changed, or crash
 * the app. Pass the text here and only its key as a parameter.
 */
const KEEP = 5;
const passed = new Map<string, string[]>();
let count = 0;

export function handOver(...texts: string[]): string {
  const key = `h${count++}`;
  passed.set(key, texts);
  for (const old of passed.keys()) {
    if (passed.size <= KEEP) break;
    passed.delete(old);
  }
  return key;
}

/** Empty when there is nothing under the key. Read it once, when the screen opens. */
export const received = (key: string | undefined): string[] => (key && passed.get(key)) || [];
