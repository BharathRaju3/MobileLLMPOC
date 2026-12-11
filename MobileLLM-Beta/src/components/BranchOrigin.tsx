/** Where a branched chat came from. Shown above its first message and in its settings. */
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { LinkRow } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useChat } from '@/state/chat';
import { useLibrary } from '@/state/library';

export default function BranchOrigin() {
  const parentId = useChat((s) => s.chat?.parentId ?? null);
  const parent = useLibrary((s) => s.chats.find((c) => c.id === parentId));
  if (!parent) return null;
  return (
    <View style={styles.row}>
      <LinkRow
        icon="git-branch-outline"
        title={`Branched from "${parent.title}"`}
        subtitle="Open that chat"
        onPress={() => router.push({ pathname: '/chat/[id]', params: { id: parent.id } })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: Spacing.three },
});
