/** Save everything in one encrypted file, or bring it back from one. */
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet } from 'react-native';

import { discardBackup, makeBackup, MIN_PASSWORD, pickBackup, restoreBackup } from '@/backup';
import { explain } from '@/components/ChatMenu';
import KeyboardAvoider from '@/components/KeyboardAvoider';
import { Banner, Button, Field, Hint, SectionTitle, Toggle } from '@/components/ui';
import { Spacing } from '@/constants/theme';

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

export default function BackupScreen() {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [visible, setVisible] = useState(false);
  const [file, setFile] = useState<{ name: string; uri: string } | null>(null);
  const [filePassword, setFilePassword] = useState('');
  const [busy, setBusy] = useState<'make' | 'restore' | null>(null);
  useEffect(() => (file ? () => void discardBackup(file.uri) : undefined), [file]);

  const typed = { secureTextEntry: !visible, autoCapitalize: 'none', autoCorrect: false, autoComplete: 'off' } as const;

  const make = async () => {
    if (password.length < MIN_PASSWORD) return Alert.alert('Choose a longer password', `Use at least ${MIN_PASSWORD} characters. Several words are easy to remember and hard to guess.`);
    if (password !== again) return Alert.alert('The passwords differ', 'Type the same password twice.');
    setBusy('make');
    try {
      if (!(await makeBackup(password))) return;
      setPassword('');
      setAgain('');
      Alert.alert('Backup saved', 'Keep a copy somewhere else too: a backup on a lost phone is lost with it.');
    } catch (e) {
      explain("Couldn't make the backup")(e);
    } finally {
      setBusy(null);
    }
  };

  const choose = async () => {
    const picked = await pickBackup();
    if (picked) setFile(picked);
  };

  const restore = async () => {
    if (!file) return;
    setBusy('restore');
    try {
      const { chats, characters } = await restoreBackup(file.uri, filePassword);
      router.dismissTo('/');
      Alert.alert(
        'Backup restored',
        `${plural(chats, 'chat')} and ${plural(characters, 'character or persona')} are back. API keys are never in a backup: if you connected a model, enter its key again in the Models tab.`,
      );
    } catch (e) {
      setBusy(null);
      explain("Couldn't restore the backup")(e);
    }
  };
  const confirmRestore = () => {
    if (!filePassword) return Alert.alert('It needs the password', 'Type the password this backup was made with.');
    Alert.alert('Replace everything in the app?', 'All chats, characters, personas and settings in the app now are deleted, and those in the backup take their place. Downloaded models stay.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Replace', style: 'destructive', onPress: () => void restore() },
    ]);
  };

  return (
    <KeyboardAvoider>
      <Stack.Screen options={{ title: 'Backup and restore' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <SectionTitle text="Make a backup" />
        <Hint text="One file with all your chats, characters, personas, pictures, lorebooks, prompts and settings. Models and API keys are not in it." />
        <Field label="Password" value={password} onChangeText={setPassword} {...typed} />
        <Field label="Password again" value={again} onChangeText={setAgain} {...typed} />
        <Banner color="warning" text="A forgotten password can't be recovered, by anyone. Without it the backup can't be opened." />
        <Button title="Make a backup" icon="archive-outline" loading={busy === 'make'} disabled={busy === 'restore'} onPress={() => void make()} />

        <SectionTitle text="Restore a backup" />
        <Hint text={file ? file.name : 'Brings back everything in a backup, in place of what is in the app now.'} />
        <Button
          title={file ? 'Choose another file' : 'Choose a backup file'}
          kind="secondary"
          icon="folder-open-outline"
          disabled={!!busy}
          onPress={() => void choose().catch(explain("Couldn't open that file"))}
        />
        {file && (
          <>
            <Field label="Password of the backup" value={filePassword} onChangeText={setFilePassword} {...typed} />
            <Button title="Restore" icon="refresh" loading={busy === 'restore'} disabled={busy === 'make'} onPress={confirmRestore} />
          </>
        )}
        <Toggle label="Show passwords" value={visible} onChange={setVisible} />
      </ScrollView>
    </KeyboardAvoider>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
});
