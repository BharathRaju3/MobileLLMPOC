/** A message with its formatting (src/chat/markup.ts). */
import { memo } from 'react';
import { StyleSheet, Text, View, type TextStyle } from 'react-native';

import { parseBlocks, parseSpans, type Block } from '@/chat/markup';
import { ThemedText } from '@/components/themed-text';
import { Fonts, Spacing } from '@/constants/theme';

interface Colors {
  color: string;
  /** For actions, so they stand apart from what is said. */
  actionColor: string;
  lineColor: string;
}

function Spans({ text, writing, style, color, actionColor }: { text: string; writing: boolean; style?: TextStyle } & Colors) {
  return (
    <ThemedText selectable style={[styles.text, { color }, style]}>
      {parseSpans(text, writing).map((s, i) =>
        s.bold || s.italic || s.strike || s.code ? (
          <Text
            key={i}
            style={[
              s.bold && styles.bold,
              s.italic && styles.italic,
              s.italic && !s.bold && { color: actionColor },
              s.strike && styles.strike,
              s.code && styles.code,
            ]}>
            {s.text}
          </Text>
        ) : (
          s.text
        ),
      )}
    </ThemedText>
  );
}

function BlockView({ block, writing, ...colors }: { block: Block; writing: boolean } & Colors) {
  switch (block.type) {
    case 'rule':
      return <View style={[styles.rule, { backgroundColor: colors.lineColor }]} />;
    case 'code':
      return (
        <View style={[styles.box, { borderColor: colors.lineColor }]}>
          <ThemedText selectable style={[styles.code, { color: colors.color }]}>
            {block.text}
          </ThemedText>
        </View>
      );
    case 'quote':
      return (
        <View style={[styles.quote, { borderColor: colors.lineColor }]}>
          <Spans text={block.text} writing={writing} {...colors} />
        </View>
      );
    case 'item':
      return (
        <View style={[styles.item, { marginLeft: block.depth * Spacing.three }]}>
          <ThemedText style={[styles.text, { color: colors.color }]}>{block.marker}</ThemedText>
          <View style={styles.itemText}>
            <Spans text={block.text} writing={writing} {...colors} />
          </View>
        </View>
      );
    case 'heading':
      return <Spans text={block.text} writing={writing} style={block.level <= 2 ? styles.bigHeading : styles.heading} {...colors} />;
    case 'text':
      return <Spans text={block.text} writing={writing} {...colors} />;
  }
}

/** While a reply is written, only its last block changes: the ones before it aren't drawn again. */
const MemoBlock = memo(
  BlockView,
  (a, b) =>
    a.writing === b.writing &&
    a.color === b.color &&
    a.actionColor === b.actionColor &&
    a.lineColor === b.lineColor &&
    JSON.stringify(a.block) === JSON.stringify(b.block),
);

/** `writing`: more text is coming. */
export default function FormattedText({ text, writing, ...colors }: { text: string; writing: boolean } & Colors) {
  const blocks = parseBlocks(text);
  return (
    <View style={styles.blocks}>
      {blocks.map((block, i) => (
        <MemoBlock key={i} block={block} writing={writing && i === blocks.length - 1} {...colors} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  blocks: { gap: Spacing.two },
  text: { fontSize: 16, lineHeight: 23, fontWeight: 400 },
  bold: { fontWeight: 700 },
  italic: { fontStyle: 'italic' },
  strike: { textDecorationLine: 'line-through' },
  code: { fontFamily: Fonts.mono, fontSize: 14, lineHeight: 20, fontWeight: 400 },
  heading: { fontSize: 17, lineHeight: 24, fontWeight: 700 },
  bigHeading: { fontSize: 20, lineHeight: 28, fontWeight: 700 },
  rule: { height: 1, alignSelf: 'stretch', marginVertical: Spacing.one },
  box: { borderWidth: 1, borderRadius: Spacing.two, padding: Spacing.two },
  quote: { borderLeftWidth: 3, paddingLeft: Spacing.two },
  item: { flexDirection: 'row', gap: Spacing.two },
  itemText: { flexShrink: 1 },
});
