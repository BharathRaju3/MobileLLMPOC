/** Find words in the open chat, and step through the messages that have them. */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { IconButton, SearchBox } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useBack } from '@/hooks/use-back';
import { useTheme } from '@/hooks/use-theme';
import { useChat } from '@/state/chat';
import { activeMessage, type Turn } from '@/types/ChatTypes';

/** The turns whose shown message has `query`, oldest first. */
export function turnsWith(turns: Turn[], query: string): string[] {
  const words = query.trim().toLowerCase();
  return words ? turns.filter((t) => activeMessage(t)?.content.toLowerCase().includes(words)).map((t) => t.id) : [];
}

export default function ChatSearch({ onClose }: { onClose: () => void }) {
  const theme = useTheme();
  const turns = useChat((s) => s.turns);
  const { jumpTo } = useChat.getState();
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState<string | null>(null);
  const found = turnsWith(turns, query);
  const at = current ? found.indexOf(current) : -1;
  useBack(true, onClose);

  const go = (turnId: string | undefined) => {
    setCurrent(turnId ?? null);
    if (turnId) jumpTo(turnId);
  };
  const search = (text: string) => {
    setQuery(text);
    const next = turnsWith(turns, text);
    // Stay where it is while that still fits; otherwise begin with the newest.
    if (!current || !next.includes(current)) go(next.at(-1));
  };

  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <SearchBox value={query} onChange={search} label="Search this chat" autoFocus />
      </View>
      {!!query.trim() && (
        <ThemedText type="small" accessibilityLiveRegion="polite" style={{ color: theme.textSecondary }}>
          {found.length ? `${at + 1}/${found.length}` : 'None'}
        </ThemedText>
      )}
      <IconButton icon="chevron-up" label="Earlier match" size={22} disabled={at <= 0} onPress={() => go(found[at - 1])} />
      <IconButton icon="chevron-down" label="Later match" size={22} disabled={at < 0 || at >= found.length - 1} onPress={() => go(found[at + 1])} />
      <IconButton icon="close" label="Close the search" size={22} onPress={onClose} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, paddingHorizontal: Spacing.two, paddingVertical: Spacing.one },
});
