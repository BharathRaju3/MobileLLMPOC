/**
 * Add or edit a model that doesn't run on the phone: a cloud service, or
 * LM Studio or Ollama on a computer nearby. Anything that speaks the OpenAI
 * chat API works. "Test" also lists the models the server offers.
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { explain } from '@/components/ChatMenu';
import KeyboardAvoider from '@/components/KeyboardAvoider';
import { PickerSheet } from '@/components/Sheets';
import { ThemedText } from '@/components/themed-text';
import { Banner, Button, Field, Hint } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { apiHost, isLocalApi, listApiModels, normalizeBaseUrl } from '@/engine/api';
import type { ApiConfig } from '@/engine/types';
import { useDiscardGuard } from '@/hooks/use-discard-guard';
import { useTheme } from '@/hooks/use-theme';
import { streamFetch } from '@/state/engine';
import { useLibrary } from '@/state/library';

const SERVICES = [
  { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { name: 'OpenAI', url: 'https://api.openai.com/v1' },
  { name: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  { name: 'LM Studio', url: 'http://192.168.1.2:1234/v1' },
  { name: 'Ollama', url: 'http://192.168.1.2:11434/v1' },
];

const DEFAULT_CONTEXT = 32768;
const MIN_CONTEXT = 2048;
const MAX_CONTEXT = 2_000_000;

export default function ApiModelScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const existing = useLibrary((s) => s.models.find((m) => m.id === id && m.api));
  const [initial] = useState({
    name: existing?.name ?? '',
    url: existing?.api?.baseUrl ?? '',
    key: existing?.api?.key ?? '',
    model: existing?.api?.model ?? '',
    context: String(existing?.api?.contextTokens ?? DEFAULT_CONTEXT),
  });
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState<'test' | 'save' | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [offered, setOffered] = useState<string[]>([]);
  const [choosing, setChoosing] = useState(false);
  const changed = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => draft[k] !== initial[k]);
  const leaving = useDiscardGuard(changed);
  const set = (patch: Partial<typeof initial>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setResult(null);
  };

  /** Throws with what is wrong with the address. */
  const config = (): ApiConfig => ({
    baseUrl: normalizeBaseUrl(draft.url),
    key: draft.key.trim(),
    model: draft.model.trim(),
    contextTokens: Math.min(MAX_CONTEXT, Math.max(MIN_CONTEXT, Math.round(Number(draft.context)) || DEFAULT_CONTEXT)),
  });

  const test = async () => {
    setBusy('test');
    setResult(null);
    try {
      const models = await listApiModels(streamFetch, config());
      setOffered(models.sort((a, b) => a.localeCompare(b)));
      if (models.length && !draft.model.trim()) setChoosing(true);
      const known = !draft.model.trim() || !models.length || models.includes(draft.model.trim());
      setResult({
        ok: known,
        text: known
          ? `Connected. ${models.length ? `The server offers ${models.length} models.` : 'The server lists no models: type the name yourself.'}`
          : `Connected, but the server doesn't list "${draft.model.trim()}". Choose one it offers.`,
      });
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!changed) return router.back();
    if (!draft.url.trim() || !draft.model.trim()) {
      return Alert.alert('Almost there', `Fill in "${draft.url.trim() ? 'Model' : 'Address'}" to save.`);
    }
    setBusy('save');
    try {
      const api = config();
      await useLibrary.getState().saveApiModel(existing?.id ?? null, draft.name.trim() || api.model, api);
      leaving();
      router.back();
    } catch (e) {
      setBusy(null);
      explain("Couldn't save")(e);
    }
  };

  let where = 'the service you choose';
  let local = false;
  try {
    const api = config();
    where = apiHost(api);
    local = isLocalApi(api);
  } catch {
    // Not an address yet.
  }

  return (
    <KeyboardAvoider>
      <Stack.Screen options={{ title: existing ? 'Edit connection' : 'Connect a model' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Banner
          color="warning"
          text={
            local
              ? `Chats with this model are sent to ${where}, on your own network. They are not encrypted on the way, so use a network you trust.`
              : `Chats with this model leave your phone: the messages, character and persona are sent to ${where}. Its terms and prices apply.`
          }
        />
        <View style={styles.chips}>
          {SERVICES.map((s) => (
            <Pressable
              key={s.name}
              accessibilityRole="button"
              onPress={() => set({ url: s.url })}
              style={[styles.chip, { borderColor: draft.url === s.url ? theme.accent : theme.border }]}>
              <ThemedText type="small">{s.name}</ThemedText>
            </Pressable>
          ))}
        </View>
        <Field
          label="Address"
          value={draft.url}
          onChangeText={(url) => set({ url })}
          placeholder="https://…"
          hint="For LM Studio or Ollama, replace the numbers with your computer's address, and let the server accept connections from your network."
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
        <Field
          label="API key"
          value={draft.key}
          onChangeText={(key) => set({ key })}
          placeholder="Leave empty if the server needs none"
          hint="Stored encrypted on this phone, and only sent to the address above."
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          secureTextEntry
        />
        <Button
          title="Test the connection"
          kind="secondary"
          icon="pulse-outline"
          disabled={!draft.url.trim() || busy === 'save'}
          loading={busy === 'test'}
          onPress={() => void test()}
        />
        {result && <Hint text={result.text} color={result.ok ? 'success' : 'danger'} />}

        <Field
          label="Model"
          value={draft.model}
          onChangeText={(model) => set({ model })}
          placeholder="The server's name for it"
          autoCapitalize="none"
          autoCorrect={false}
        />
        {offered.length > 0 && <Button title="Choose from the server's list" kind="secondary" icon="list" onPress={() => setChoosing(true)} />}
        <Field
          label="Name in this app"
          value={draft.name}
          onChangeText={(name) => set({ name })}
          placeholder={draft.model || 'Optional'}
          maxLength={60}
        />
        <Field
          label="Chat memory (tokens)"
          value={draft.context}
          onChangeText={(context) => set({ context: context.replace(/\D/g, '') })}
          keyboardType="number-pad"
          maxLength={7}
          hint="How much of a chat is sent with each message. More costs more with paid services. The model must support it."
        />
        <Button
          title="Save"
          icon="checkmark"
          disabled={busy === 'test'}
          loading={busy === 'save'}
          onPress={() => void save()}
        />
      </ScrollView>
      {choosing && (
        <PickerSheet
          title="Models on this server"
          options={offered.map((m) => ({ id: m, title: m }))}
          selectedId={draft.model}
          onSelect={(model) => set({ model })}
          onClose={() => setChoosing(false)}
        />
      )}
    </KeyboardAvoider>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.three, gap: Spacing.two, paddingBottom: Spacing.six },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center' },
});
