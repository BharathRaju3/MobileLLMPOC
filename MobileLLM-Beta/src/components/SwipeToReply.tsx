/** A sideways swipe, either way, that answers "reply to this one". */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

/** Less is a shaky finger; and it must not look like scrolling. */
const START_PX = 16;
const TRIGGER_PX = 56;
const MAX_PX = 80;

/** `onReply` may change between renders; null: this can't be replied to now. */
export default function SwipeToReply({ onReply, children }: { onReply: (() => void) | null; children: ReactNode }) {
  const theme = useTheme();
  const [x] = useState(() => new Animated.Value(0));
  const [latest] = useState<{ onReply: (() => void) | null }>(() => ({ onReply: null }));
  useEffect(() => {
    latest.onReply = onReply;
  }, [latest, onReply]);
  const [pan] = useState(() => {
    const back = () => Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 0 }).start();
    return PanResponder.create({
      // Before the text below it, which would begin to select.
      onMoveShouldSetPanResponderCapture: (_, g) =>
        latest.onReply !== null && g.numberActiveTouches === 1 && Math.abs(g.dx) > START_PX && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderMove: (_, g) => x.setValue(Math.max(-MAX_PX, Math.min(MAX_PX, g.dx))),
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) >= TRIGGER_PX) latest.onReply?.();
        back();
      },
      onPanResponderTerminate: back,
    });
  });
  const shown = (from: number[], to: number[]) => x.interpolate({ inputRange: from, outputRange: to, extrapolate: 'clamp' });
  return (
    <View {...pan.panHandlers}>
      <Animated.View style={[styles.icon, { left: 16, opacity: shown([0, TRIGGER_PX], [0, 1]) }]} pointerEvents="none">
        <Ionicons name="return-down-back" size={22} color={theme.accent} />
      </Animated.View>
      <Animated.View style={[styles.icon, { right: 16, opacity: shown([-TRIGGER_PX, 0], [1, 0]) }]} pointerEvents="none">
        <Ionicons name="return-down-back" size={22} color={theme.accent} />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center' },
});
