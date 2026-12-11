/** Who made a character or lorebook, and what they say about it. Read by people only. */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import MessageBody from '@/components/MessageBody';
import { Button, Field, Hint, SectionTitle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const MAX_AUTHOR = 100;
/** Some creators write whole pages, with styles. */
const MAX_INFO = 60_000;

export default function MadeBy({
  author,
  info,
  onChange,
}: {
  author: string;
  info: string;
  onChange: (patch: { author?: string; info?: string }) => void;
}) {
  const theme = useTheme();
  // Shown as its creator meant it, until someone wants to change it.
  const [editing, setEditing] = useState(!info.trim());
  return (
    <>
      <SectionTitle text="Author and information" />
      <Hint text="For people: the model never reads this. It is part of the file when you export." />
      <Field label="Author" value={author} onChangeText={(text) => onChange({ author: text })} placeholder="Who made it" maxLength={MAX_AUTHOR} />
      {editing ? (
        <Field
          label="Information"
          value={info}
          onChangeText={(text) => onChange({ info: text })}
          placeholder="What others should know, e.g. how to play it, or what changed"
          multiline
          maxLength={Math.max(MAX_INFO, info.length)}
        />
      ) : (
        <>
          <View style={[styles.info, { backgroundColor: theme.backgroundElement }]}>
            <MessageBody text={info} color={theme.text} actionColor={theme.textSecondary} lineColor={theme.border} linkColor={theme.accent} />
          </View>
          <Button title="Edit the information" kind="secondary" icon="create-outline" onPress={() => setEditing(true)} />
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  info: { borderRadius: Spacing.three, padding: Spacing.three },
});
