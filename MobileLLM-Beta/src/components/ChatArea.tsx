/**
 * The scrolling list of turns. Inverted, so the newest message sits at the
 * bottom and stays there while a reply streams in.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import BranchOrigin from '@/components/BranchOrigin';
import Chatbubble from '@/components/Chatbubble';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useChat } from '@/state/chat';
import type { Turn } from '@/types/ChatTypes';

/** Show "jump to latest" once the user has scrolled this far up (PRD story B22). */
const JUMP_THRESHOLD_PX = 600;

export default function ChatArea() {
  const theme = useTheme();
  const turns = useChat((s) => s.turns);
  const list = useRef<FlatList<Turn>>(null);
  const [showJump, setShowJump] = useState(false);
  const data = [...turns].reverse();
  const lastId = turns[turns.length - 1]?.id;

  return (
    <View style={styles.container}>
      <FlatList
        ref={list}
        inverted
        data={data}
        keyExtractor={(t) => t.id}
        renderItem={({ item, index }) => (
          // Inverted: the turn before this one comes after it.
          <Chatbubble turn={item} isLast={item.id === lastId} answersUser={data[index + 1]?.role === 'user'} />
        )}
        ListFooterComponent={<BranchOrigin />} // above the first message
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        initialNumToRender={12}
        windowSize={11}
        onScroll={(e) => setShowJump(e.nativeEvent.contentOffset.y > JUMP_THRESHOLD_PX)}
        scrollEventThrottle={100}
      />
      {showJump && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Jump to latest message"
          onPress={() => list.current?.scrollToOffset({ offset: 0, animated: true })}
          style={[styles.jump, { backgroundColor: theme.backgroundSelected, borderColor: theme.border }]}>
          <Ionicons name="arrow-down" size={22} color={theme.text} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingVertical: Spacing.three },
  jump: {
    position: 'absolute',
    right: Spacing.three,
    bottom: Spacing.three,
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
