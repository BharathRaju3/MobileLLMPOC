/**
 * A character's picture, or their initials on a colour picked from the name
 * (the same name always gets the same colour).
 */
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

const COLORS = ['#5B7FDB', '#3E9E8F', '#C8664B', '#8C6BC9', '#C0507A', '#4F8FBF', '#7A9A3A', '#B7863A'];

function colorFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return COLORS[Math.abs(h) % COLORS.length];
}

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = [...words[0]][0] ?? '';
  const second = words.length > 1 ? ([...words[words.length - 1]][0] ?? '') : '';
  return (first + second).toUpperCase();
}

export default function Avatar({ name, uri, size = 40 }: { name: string; uri: string | null; size?: number }) {
  const round = { width: size, height: size, borderRadius: size / 2 };
  if (uri) {
    return <Image source={{ uri }} style={round} contentFit="cover" accessibilityIgnoresInvertColors />;
  }
  return (
    <View style={[styles.initials, round, { backgroundColor: colorFor(name) }]}>
      <Text style={[styles.text, { fontSize: size * 0.4 }]} allowFontScaling={false}>
        {initialsOf(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  initials: { alignItems: 'center', justifyContent: 'center' },
  text: { color: '#fff', fontWeight: '600' },
});
