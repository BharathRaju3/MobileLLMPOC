/**
 * The picture of a character or persona, floating over the chat: drag it
 * anywhere, resize it at its corner, close it with the ✕.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';

import { IconButton } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useChat } from '@/state/chat';
import { useLibrary } from '@/state/library';

interface Box {
  x: number;
  y: number;
  size: number;
}

const MIN_SIZE = 120;
const START: Box = { x: 16, y: 16, size: 220 };

/** Always whole, and on screen. */
export function fit({ x, y, size }: Box, area: { width: number; height: number }): Box {
  const fitted = Math.max(MIN_SIZE, Math.min(size, area.width, area.height));
  return {
    size: fitted,
    x: Math.max(0, Math.min(x, area.width - fitted)),
    y: Math.max(0, Math.min(y, area.height - fitted)),
  };
}

export default function FloatingPicture() {
  const theme = useTheme();
  const id = useChat((s) => s.pictureOf);
  const character = useLibrary((s) => s.characters.find((c) => c.id === id));
  const [box, setBox] = useState(START);
  const [area] = useState({ width: 0, height: 0 });
  const [{ drag, resize }] = useState(() => {
    const responder = (change: (start: Box, dx: number, dy: number) => Box) => {
      let start: Box | null = null;
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          start = null;
        },
        onPanResponderMove: (_, g) =>
          setBox((now) => {
            start ??= now;
            return fit(change(start, g.dx, g.dy), area);
          }),
      });
    };
    return {
      drag: responder((b, dx, dy) => ({ ...b, x: b.x + dx, y: b.y + dy })),
      // The corner stays under the finger, so the picture never moves while it grows.
      resize: responder((b, dx, dy) => ({ ...b, size: Math.min(b.size + Math.max(dx, dy), area.width - b.x, area.height - b.y) })),
    };
  });
  if (!character?.avatarUri) return null;

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="box-none"
      onLayout={({ nativeEvent: { layout } }) => {
        // Smaller when the keyboard opens.
        Object.assign(area, { width: layout.width, height: layout.height });
        setBox((now) => fit(now, area));
      }}>
      <View
        accessibilityLabel={`Picture of ${character.name}`}
        style={[
          styles.window,
          { left: box.x, top: box.y, width: box.size, height: box.size, backgroundColor: theme.backgroundElement, borderColor: theme.border },
        ]}>
        <View style={StyleSheet.absoluteFill} {...drag.panHandlers}>
          <Image source={{ uri: character.avatarUri }} style={StyleSheet.absoluteFill} contentFit="contain" accessibilityIgnoresInvertColors />
        </View>
        <View style={[styles.corner, styles.close, { backgroundColor: theme.background }]}>
          <IconButton icon="close" label="Close the picture" size={22} color="text" onPress={() => useChat.getState().showPicture(null)} />
        </View>
        <View style={[styles.corner, styles.resize, { backgroundColor: theme.background }]} accessibilityLabel="Drag to resize" {...resize.panHandlers}>
          <Ionicons name="resize" size={20} color={theme.text} style={styles.resizeIcon} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  window: { position: 'absolute', borderRadius: 16, borderWidth: 1, overflow: 'hidden', elevation: 8 },
  corner: { position: 'absolute', right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: 0.85 },
  close: { top: 0, borderBottomLeftRadius: 16 },
  resize: { bottom: 0, borderTopLeftRadius: 16 },
  // The icon points the other way: this is the corner at the bottom right.
  resizeIcon: { transform: [{ rotate: '90deg' }] },
});
