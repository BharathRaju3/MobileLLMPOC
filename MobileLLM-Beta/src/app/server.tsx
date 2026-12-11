/** Share a model on this phone with other apps: on or off, where it is found, and its key. */
import * as Clipboard from 'expo-clipboard';
import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { explain } from '@/components/ChatMenu';
import ModelPicker from '@/components/ModelPicker';
import { ThemedText } from '@/components/themed-text';
import { Banner, Button, Hint, IconButton, SectionTitle, Toggle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useLibrary } from '@/state/library';
import { PORT, useServer } from '@/state/server';

function Copyable({ label, value, hidden = false }: { label: string; value: string; hidden?: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.row, { backgroundColor: theme.backgroundElement }]}>
      <View style={{ flex: 1 }}>
        <Hint text={label} />
        <ThemedText selectable={!hidden} numberOfLines={2}>
          {hidden ? `${value.slice(0, 9)}••••••••` : value}
        </ThemedText>
      </View>
      <IconButton icon="copy-outline" label={`Copy: ${label}`} onPress={() => void Clipboard.setStringAsync(value)} />
    </View>
  );
}

export default function ServerScreen() {
  const theme = useTheme();
  const { available, status, wifi, key, modelId, wifiAddress, active, error } = useServer();
  const { prepare, start, stop, setWifi, setModel, newKey } = useServer.getState();
  const models = useLibrary((s) => s.models);
  const defaultModelId = useLibrary((s) => s.defaultModelId);
  const onPhone = models.filter((m) => !m.api);
  const model = onPhone.find((m) => m.id === modelId) ?? onPhone.find((m) => m.id === defaultModelId) ?? onPhone[0];
  useEffect(() => {
    void prepare().catch(explain("Couldn't read the key"));
  }, [prepare]);

  const switchOn = () =>
    Alert.alert(
      'Share this model?',
      'Other apps that have the key can make this phone compute. Long use makes it warm and empties the battery, and the model stays in memory. Your chats are never shared.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Share', onPress: () => void start() },
      ],
    );
  const changeWifi = (on: boolean) => {
    const change = () => void setWifi(on).catch(explain("Couldn't change that"));
    if (!on) return change();
    Alert.alert(
      'Allow other devices?',
      "Anyone on the same Wi-Fi who has the key can use the model. What is sent isn't encrypted, so others on that network could read it, and the key too. Only do this on a network you trust.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Allow', onPress: change },
      ],
    );
  };
  const confirmNewKey = () =>
    Alert.alert('Make a new key?', 'The old one stops working at once, in every app that uses it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'New key', style: 'destructive', onPress: () => void newKey().catch(explain("Couldn't make a new key")) },
    ]);

  return (
    <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'Share a model' }} />
      <Hint text="Other apps can use a model on this phone through an API that works like OpenAI's. Requests are answered and forgotten: nothing is saved or logged, and your chats, characters and settings can't be reached." />
      {!available && <Banner color="warning" text="This build of the app can't share models." />}
      {error && <Banner color="danger" text={error} />}

      <SectionTitle text="Model" />
      <ModelPicker onPhoneOnly selectedId={model?.id ?? null} onSelect={(id) => void setModel(id).catch(explain("Couldn't switch"))} />
      <Hint text="Only models on this phone can be shared. Other apps get this one, whatever name they ask for." />

      <Button
        title={status === 'off' ? 'Start sharing' : 'Stop sharing'}
        kind={status === 'off' ? 'primary' : 'danger'}
        icon={status === 'off' ? 'play' : 'stop'}
        loading={status === 'starting'}
        disabled={!available || !model}
        onPress={status === 'off' ? switchOn : stop}
        style={styles.gap}
      />
      {status === 'on' && (
        <ThemedText type="small" style={{ color: theme.success }}>
          {active ? `On. Answering ${active === 1 ? 'a request' : `${active} requests`}…` : 'On. Waiting for requests.'}
        </ThemedText>
      )}
      <Hint text="It stops when you close the app. With the screen off, Android may slow it down or stop it." />

      <SectionTitle text="Set up the other app" />
      <Copyable label="Address, for apps on this phone" value={`http://127.0.0.1:${PORT}/v1`} />
      {wifi && status === 'on' && (
        <>
          {wifiAddress ? (
            <Copyable label="Address, for other devices on your Wi-Fi" value={`http://${wifiAddress}:${PORT}/v1`} />
          ) : (
            <Hint color="warning" text="This phone isn't connected to Wi-Fi, so other devices can't find it." />
          )}
        </>
      )}
      {key && <Copyable label="API key" value={key} hidden />}
      <Button title="Make a new key" kind="secondary" icon="key-outline" disabled={!key} onPress={confirmNewKey} />

      <SectionTitle text="Other devices" />
      <Toggle label="Allow devices on the same Wi-Fi" value={wifi} onChange={changeWifi} />
      <Hint text="Off: only apps on this phone can connect." />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, padding: Spacing.three, borderRadius: Spacing.three },
  gap: { marginTop: Spacing.three },
});
