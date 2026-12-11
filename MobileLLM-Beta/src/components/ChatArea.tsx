/**
 * The scrolling list of turns. Inverted, so the newest message sits at the
 * bottom and stays there while a reply streams in.
 */
import { useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import BranchOrigin from '@/components/BranchOrigin';
import Chatbubble from '@/components/Chatbubble';
import { RoundButton } from '@/components/Lists';
import { Spacing } from '@/constants/theme';
import { useChat } from '@/state/chat';
import type { Turn } from '@/types/ChatTypes';

/** Show the jump buttons this far from an end (PRD story B22). */
const JUMP_THRESHOLD_PX = 600;
/** Heights are only known for messages that were drawn, so a jump lands in steps. */
const JUMP_STEPS_MS = [0, 80, 200, 400];
/** How long the message jumped to stands out. */
const FOCUS_MS = 3000;

export default function ChatArea() {
  const turns = useChat((s) => s.turns);
  const focus = useChat((s) => s.focus);
  const list = useRef<FlatList<Turn>>(null);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const [awayFromTop, setAwayFromTop] = useState(false);
  const data = [...turns].reverse();
  const lastId = turns[turns.length - 1]?.id;

  const [pending] = useState<{ timers: ReturnType<typeof setTimeout>[] }>(() => ({ timers: [] }));
  const cancel = () => {
    pending.timers.forEach(clearTimeout);
    pending.timers = [];
  };
  useEffect(() => () => pending.timers.forEach(clearTimeout), [pending]);
  const toTop = () => {
    cancel();
    pending.timers = JUMP_STEPS_MS.map((ms) => setTimeout(() => list.current?.scrollToEnd({ animated: false }), ms));
  };

  // A message just sent is what the user wants to see next, also after scrolling up to reply to an old one.
  const sentId = turns.findLast((t) => t.role === 'user')?.id;
  const count = turns.length;
  const seen = useRef({ sentId, count });
  useEffect(() => {
    const before = seen.current;
    seen.current = { sentId, count };
    // Deleting the last message also makes another one the last.
    if (sentId && sentId !== before.sentId && count > before.count) list.current?.scrollToOffset({ offset: 0, animated: true });
  }, [sentId, count]);

  useEffect(() => {
    if (!focus) return;
    const step = () => {
      const all = useChat.getState().turns;
      const at = all.findIndex((t) => t.id === focus.turnId);
      if (at >= 0) list.current?.scrollToIndex({ index: all.length - 1 - at, viewPosition: 0.5, animated: false });
    };
    const timers = JUMP_STEPS_MS.map((ms) => setTimeout(step, ms));
    timers.push(setTimeout(() => useChat.getState().focus === focus && useChat.getState().jumpTo(null), FOCUS_MS));
    return () => timers.forEach(clearTimeout);
  }, [focus]);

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
        onScrollBeginDrag={cancel}
        // Too far to know where: go roughly there, and the next step of the jump gets closer.
        onScrollToIndexFailed={({ index, averageItemLength }) =>
          list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false })
        }
        onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
          const above = contentSize.height - layoutMeasurement.height - contentOffset.y;
          const scrolledUp = contentOffset.y > JUMP_THRESHOLD_PX;
          setAwayFromLatest(scrolledUp);
          setAwayFromTop(scrolledUp && above > JUMP_THRESHOLD_PX);
        }}
        scrollEventThrottle={100}
      />
      <View style={styles.jump} pointerEvents="box-none">
        {awayFromTop && <RoundButton icon="arrow-up" label="Jump to the first message" onPress={toTop} />}
        {awayFromLatest && (
          <RoundButton
            icon="arrow-down"
            label="Jump to latest message"
            onPress={() => {
              cancel();
              list.current?.scrollToOffset({ offset: 0, animated: true });
            }}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingVertical: Spacing.three },
  jump: { position: 'absolute', right: Spacing.three, bottom: Spacing.three, gap: Spacing.two },
});
