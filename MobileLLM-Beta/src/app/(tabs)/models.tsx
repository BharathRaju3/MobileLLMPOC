/**
 * AI Models (Project_Docs/Beta/UI_UX/SiteMap.jpg: AI Models → List of Models → Select / Download).
 *
 * - What this phone can run, before anything is downloaded (PRD story 2, US-44)
 * - Storage checked before a download starts (US-37, NFR #22)
 * - Explicit Load / Unload (US-32), delete with "Free up X GB?" (US-43)
 * - Import a .litertlm file already on the phone (story B13, US-38)
 * - Connect a model behind an API: a cloud service or a computer nearby
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { modelDetails, modelIcon } from '@/components/ModelPicker';
import { ThemedText } from '@/components/themed-text';
import { Banner, Button, Chip, IconButton, ScreenHeader } from '@/components/ui';
import { BottomTabInset, Spacing, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { CATALOG, catalogModel, type CatalogModel } from '@/models/catalog';
import { checkStorage, estimateMinRamGb, formatBytes, rateModel, type Rating } from '@/models/compatibility';
import { deleteModel, deviceSummary, downloadModel, freeDiskBytes, importModel, useDownloads } from '@/models/manage';
import { connectionNote, currentConnection } from '@/models/network';
import { engine, useEngine } from '@/state/engine';
import { useLibrary } from '@/state/library';
import { useServer } from '@/state/server';
import type { InstalledModel } from '@/types/ChatTypes';

const RATING: Record<Rating, { label: string; color: ThemeColor }> = {
  optimal: { label: 'Optimal', color: 'success' },
  good: { label: 'Good', color: 'accent' },
  poor: { label: 'Poor', color: 'warning' },
  unsupported: { label: 'Unsupported', color: 'danger' },
};

function ProgressBar({ value }: { value: number }) {
  const theme = useTheme();
  return (
    <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]}>
      <View style={[styles.fill, { backgroundColor: theme.accent, width: `${Math.round(value * 100)}%` }]} />
    </View>
  );
}

function InstalledCard({ model, isDefault }: { model: InstalledModel; isDefault: boolean }) {
  const theme = useTheme();
  const setDefaultModel = useLibrary((s) => s.setDefaultModel);
  const { loadedModelId, loadingModelId, loadError, backend, generating } = useEngine();
  const loaded = loadedModelId === model.id;
  const loading = loadingModelId === model.id;
  const error = loadError?.modelId === model.id ? loadError.message : null;
  const rating = model.api ? null : rateModel(deviceSummary(), catalogModel(model.catalogId ?? '')?.minRamGb ?? estimateMinRamGb(model.sizeBytes));

  const confirmDelete = () =>
    Alert.alert(
      `Delete ${model.name}?`,
      `${model.api ? 'The address and key are removed from this phone.' : `Free up ${formatBytes(model.sizeBytes)}?`}${loaded ? ' It is in use right now and will be unloaded first.' : ''} Chats that used it stay, but need another model to continue.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            deleteModel(model, catalogModel(model.catalogId ?? '')?.url).catch((e) =>
              Alert.alert('Couldn’t delete the model', String(e)),
            ),
        },
      ],
    );

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.cardTop}>
        {model.api && <Ionicons name={modelIcon(model)} size={22} color={theme.textSecondary} />}
        <View style={{ flex: 1, gap: 2 }}>
          <ThemedText type="smallBold">{model.name}</ThemedText>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {modelDetails(model)}
            {!model.api && loaded && backend ? ` · running on ${backend.toUpperCase()}` : ''}
          </ThemedText>
        </View>
        {model.api && (
          <IconButton
            icon="create-outline"
            label={`Edit ${model.name}`}
            disabled={generating && loaded}
            onPress={() => router.push({ pathname: '/api-model/[id]', params: { id: model.id } })}
          />
        )}
        <IconButton
          icon={isDefault ? 'star' : 'star-outline'}
          color={isDefault ? 'warning' : 'textSecondary'}
          label={isDefault ? `${model.name} is your preferred model` : `Make ${model.name} your preferred model`}
          onPress={() => setDefaultModel(model.id)}
        />
        <IconButton icon="trash-outline" label={`Delete ${model.name}`} onPress={confirmDelete} disabled={generating && loaded} />
      </View>
      {rating && <Chip text={RATING[rating.rating].label} color={RATING[rating.rating].color} />}
      {error && (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {error}
        </ThemedText>
      )}
      <View style={styles.actions}>
        {loaded ? (
          <>
            <View style={styles.loadedTag}>
              <Ionicons name="checkmark-circle" size={18} color={theme.success} />
              <ThemedText type="smallBold" style={{ color: theme.success }}>
                {model.api ? 'In use' : 'Loaded'}
              </ThemedText>
            </View>
            <Button title={model.api ? 'Stop using' : 'Unload'} kind="secondary" disabled={generating} onPress={() => engine.unload()} />
          </>
        ) : (
          <Button
            title={loading ? 'Loading…' : model.api ? 'Use this model' : 'Load model'}
            icon="flash-outline"
            loading={loading}
            disabled={!!loadingModelId || generating}
            onPress={() => engine.ensureLoaded(model).catch(() => {})}
          />
        )}
      </View>
    </View>
  );
}

function CatalogCard({ model }: { model: CatalogModel }) {
  const theme = useTheme();
  const progress = useDownloads((s) => s.progress[model.id]);
  const error = useDownloads((s) => s.errors[model.id]);
  const compat = rateModel(deviceSummary(), model.minRamGb);
  const downloading = progress !== undefined;

  const download = async () => {
    const storage = checkStorage(model.sizeBytes, freeDiskBytes());
    if (storage.kind === 'insufficient') {
      Alert.alert('Not enough space', storage.message);
      return;
    }
    const connection = await currentConnection();
    if (connection === 'offline') {
      Alert.alert("You're offline", 'Connect to the internet to download a model. Chatting with installed models works offline.');
      return;
    }
    const notes = [connectionNote(connection, model.sizeBytes)];
    if (compat.rating === 'poor') notes.push(compat.summary);
    if (storage.kind === 'tight') notes.push(storage.message);
    Alert.alert(`Download ${model.name}?`, notes.join('\n\n'), [
      { text: 'Cancel', style: 'cancel' },
      { text: connection === 'mobile' ? 'Download on mobile data' : 'Download', onPress: () => void downloadModel(model) },
    ]);
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.cardTop}>
        <View style={{ flex: 1, gap: 2 }}>
          <ThemedText type="smallBold">{model.name}</ThemedText>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {formatBytes(model.sizeBytes)} · needs {model.minRamGb} GB RAM · {model.license}
          </ThemedText>
        </View>
        <Chip text={RATING[compat.rating].label} color={RATING[compat.rating].color} />
      </View>
      <ThemedText type="small">{model.blurb}</ThemedText>
      <ThemedText type="small" style={{ color: theme[RATING[compat.rating].color] }}>
        {compat.summary}
      </ThemedText>
      {error && (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {error}
        </ThemedText>
      )}
      {downloading ? (
        <View style={{ gap: Spacing.one }}>
          <ProgressBar value={progress} />
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            Downloading… {Math.round(progress * 100)}% of {formatBytes(model.sizeBytes)}. You can use the app meanwhile.
          </ThemedText>
        </View>
      ) : (
        <View style={styles.actions}>
          <Button
            title={error ? 'Resume download' : 'Download'}
            icon="download-outline"
            disabled={compat.rating === 'unsupported'}
            onPress={() => void download()}
          />
        </View>
      )}
    </View>
  );
}

export default function ModelsScreen() {
  const theme = useTheme();
  const models = useLibrary((s) => s.models);
  const defaultModelId = useLibrary((s) => s.defaultModelId);
  const [importing, setImporting] = useState(false);
  const serving = useServer((s) => s.status === 'on');
  const device = deviceSummary();
  const available = CATALOG.filter((c) => !models.some((m) => m.catalogId === c.id));

  const onImport = async () => {
    setImporting(true);
    try {
      const model = await importModel();
      if (model) Alert.alert('Model added', `${model.name} (${formatBytes(model.sizeBytes)}) is ready to load.`);
    } catch (e) {
      Alert.alert('Couldn’t add that file', e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScreenHeader title="Models" />
      <ScrollView contentContainerStyle={{ paddingBottom: BottomTabInset + Spacing.four }}>
        <ThemedText type="small" style={[styles.device, { color: theme.textSecondary }]}>
          {device.label} · {formatBytes(freeDiskBytes())} free
        </ThemedText>

        {models.length === 0 && (
          <Banner
            color="accent"
            text="Models you download run entirely on your phone: chats with them never leave it. Start with a recommended model below."
          />
        )}

        {models.length > 0 && (
          <>
            <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
              Your models
            </ThemedText>
            {models.map((m) => (
              <InstalledCard key={m.id} model={m} isDefault={m.id === defaultModelId} />
            ))}
          </>
        )}

        {available.length > 0 && (
          <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
            Get a model
          </ThemedText>
        )}
        {available.map((m) => (
          <CatalogCard key={m.id} model={m} />
        ))}

        <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
          Already have one?
        </ThemedText>
        <View style={styles.importRow}>
          <Button title="Import a .litertlm file" kind="secondary" icon="folder-open-outline" loading={importing} onPress={onImport} />
        </View>

        <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
          Cloud, or your own computer
        </ThemedText>
        <ThemedText type="small" style={[styles.device, { color: theme.textSecondary }]}>
          Use a bigger model through an API: OpenRouter, OpenAI and others, or LM Studio or Ollama on a computer nearby. Chats with
          it are sent there.
        </ThemedText>
        <View style={styles.importRow}>
          <Button
            title="Connect a model"
            kind="secondary"
            icon="cloud-outline"
            onPress={() => router.push({ pathname: '/api-model/[id]', params: { id: 'new' } })}
          />
        </View>

        <ThemedText type="smallBold" style={[styles.section, { color: theme.textSecondary }]}>
          For your other apps
        </ThemedText>
        <ThemedText type="small" style={[styles.device, { color: serving ? theme.success : theme.textSecondary }]}>
          {serving ? 'On: other apps with the key can use your model.' : 'Let other apps use a model on this phone, through an API like OpenAI\'s.'}
        </ThemedText>
        <View style={styles.importRow}>
          <Button title="Share a model" kind="secondary" icon="share-social-outline" onPress={() => router.push('/server')} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  device: { marginHorizontal: Spacing.three, marginBottom: Spacing.two },
  section: { marginHorizontal: Spacing.three, marginTop: Spacing.four, marginBottom: Spacing.two },
  card: { marginHorizontal: Spacing.three, marginBottom: Spacing.two, padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  actions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, flexWrap: 'wrap' },
  loadedTag: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6 },
  importRow: { marginHorizontal: Spacing.three, flexDirection: 'row' },
});
