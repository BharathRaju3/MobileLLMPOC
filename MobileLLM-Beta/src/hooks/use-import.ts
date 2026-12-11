import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { importFile } from '@/characters/transfer';
import { explain } from '@/components/ChatMenu';
import { handOver } from '@/state/handoff';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const MAX_FAILURES_SHOWN = 5;

/** The import button of the characters and lorebooks pages: pick a file, then show what it brought. */
export function useImport(expected: 'character' | 'lorebook'): { importing: boolean; start: () => void } {
  const [importing, setImporting] = useState(false);
  const run = async () => {
    const imported = await importFile(expected);
    if (!imported) return;
    if (imported.kind === 'character') {
      router.push({ pathname: '/character/[id]', params: { id: imported.id, from: handOver(imported.note) } });
    } else if (imported.kind === 'lorebook') {
      router.push({ pathname: '/lorebook/[id]', params: { id: imported.id } });
    } else {
      const { characters, lorebooks, failed } = imported;
      const brought = [characters && count(characters, 'character', 'characters'), lorebooks && count(lorebooks, 'lorebook', 'lorebooks')].filter(Boolean);
      const problems = failed.slice(0, MAX_FAILURES_SHOWN);
      if (failed.length > problems.length) problems.push(`And ${failed.length - problems.length} more.`);
      Alert.alert(
        brought.length ? `Imported ${brought.join(' and ')}` : 'Nothing was imported',
        problems.length ? `These files didn't work:\n\n${problems.join('\n')}` : 'You find them in their lists.',
      );
    }
  };
  return {
    importing,
    start: () => {
      setImporting(true);
      void run()
        .catch(explain("Couldn't import that file"))
        .finally(() => setImporting(false));
    },
  };
}
