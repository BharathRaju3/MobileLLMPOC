/**
 * Everything that touches model files: device facts, downloads, imports, deletion.
 */
import * as Device from 'expo-device';
import * as DocumentPicker from 'expo-document-picker';
import { Paths } from 'expo-file-system';
import { copyAsync, deleteAsync, documentDirectory, makeDirectoryAsync } from 'expo-file-system/legacy';
import { getDeviceInfo, inspectModel, ModelRegistry } from 'react-native-litert-lm';
import { create } from 'zustand';

import { getDb } from '@/db';
import * as repo from '@/db/repo';
import { keepScreenOn } from '@/state/awake';
import { engine } from '@/state/engine';
import { useLibrary } from '@/state/library';
import type { InstalledModel } from '@/types/ChatTypes';

import type { CatalogModel } from './catalog';
import { checkStorage, formatBytes, type DeviceSpecs } from './compatibility';

export interface DeviceSummary extends DeviceSpecs {
  label: string;
  gpuAvailable: boolean;
}

let cachedDevice: DeviceSummary | null = null;

export function deviceSummary(): DeviceSummary {
  if (cachedDevice) return cachedDevice;
  let totalRamBytes = Device.totalMemory ?? 0;
  let gpuAvailable = false;
  let soc = '';
  try {
    const info = getDeviceInfo();
    totalRamBytes = info.totalMemoryBytes || totalRamBytes;
    gpuAvailable = info.gpuAvailable;
    soc = info.socModel ?? '';
  } catch {
    // Native module unavailable (e.g. web): fall back to expo-device.
  }
  const name = [Device.manufacturer, Device.modelName].filter(Boolean).join(' ');
  cachedDevice = {
    totalRamBytes,
    cpuArchitectures: Device.supportedCpuArchitectures ?? [],
    isEmulator: !Device.isDevice,
    gpuAvailable,
    label: [name || 'This phone', `${Math.round(totalRamBytes / 1024 ** 3)} GB RAM`, soc].filter(Boolean).join(' · '),
  };
  return cachedDevice;
}

export function freeDiskBytes(): number {
  return Paths.availableDiskSpace;
}

const stripScheme = (p: string) => (p.startsWith('file://') ? decodeURIComponent(p.slice('file://'.length)) : p);
const toUri = (p: string) => (p.startsWith('file://') ? p : `file://${p}`);

// ------------------------------------------------------------- downloads -----

interface DownloadsState {
  /** catalogId → progress 0..1 */
  progress: Record<string, number>;
  errors: Record<string, string>;
}

export const useDownloads = create<DownloadsState>(() => ({ progress: {}, errors: {} }));

/**
 * Download a catalog model. Resumes a partial download, verifies SHA-256, then
 * registers the model. Call checkStorage() first and ask the user if needed.
 */
export async function downloadModel(model: CatalogModel): Promise<void> {
  const { progress } = useDownloads.getState();
  if (model.id in progress) return; // already running (NFR #25)
  useDownloads.setState((s) => ({
    progress: { ...s.progress, [model.id]: 0 },
    errors: omit(s.errors, model.id),
  }));
  const release = keepScreenOn('download');
  try {
    const path = await ModelRegistry.resolveModel(model.url, {
      sha256: model.sha256,
      onProgress: (p) => useDownloads.setState((s) => ({ progress: { ...s.progress, [model.id]: p } })),
    });
    const db = await getDb();
    if (!(await repo.getModel(db, model.id))) {
      await repo.addModel(db, {
        name: model.name,
        source: 'catalog',
        catalogId: model.id,
        filePath: stripScheme(path),
        sizeBytes: model.sizeBytes,
      });
    }
    await useLibrary.getState().refresh();
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    useDownloads.setState((s) => ({
      errors: {
        ...s.errors,
        [model.id]: `Download stopped: ${reason}. Tap Download to resume where it left off.`,
      },
    }));
  } finally {
    useDownloads.setState((s) => ({ progress: omit(s.progress, model.id) }));
    release();
  }
}

function omit<T>(record: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _, ...rest } = record;
  return rest;
}

// --------------------------------------------------------------- imports -----

export class ImportError extends Error {}

/** Ask the user for a .litertlm file, copy it into the app, check it's a chat model, register it. */
export async function importModel(): Promise<InstalledModel | null> {
  const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: false, multiple: false });
  if (picked.canceled) return null;
  const asset = picked.assets[0];
  if (!/\.litertlm$/i.test(asset.name)) {
    throw new ImportError(`"${asset.name}" isn't a model this app can run. Pick a .litertlm file.`);
  }
  const db = await getDb();
  const size = asset.size ?? 0;
  const existing = (await repo.listModels(db)).find(
    (m) => m.name === displayName(asset.name) && m.sizeBytes === size,
  );
  if (existing) throw new ImportError(`${existing.name} is already in your models.`);
  if (size > 0) {
    const verdict = checkStorage(size, freeDiskBytes());
    if (verdict.kind === 'insufficient') throw new ImportError(verdict.message);
  }

  const dir = `${documentDirectory}models/`;
  await makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
  const dest = `${dir}${Date.now()}-${asset.name.replace(/[^\w.-]/g, '_')}`;
  const release = keepScreenOn('import');
  try {
    await copyAsync({ from: asset.uri, to: dest });
    const info = await inspectModel(dest).catch(() => null);
    if (!info || info.type === 'embedding') {
      throw new ImportError('Invalid model format: this file is not a chat model.');
    }
    return await repo.addModel(db, {
      name: displayName(asset.name),
      source: 'imported',
      catalogId: null,
      filePath: stripScheme(dest),
      sizeBytes: info.fileSizeBytes || size,
    });
  } catch (e) {
    await deleteAsync(dest, { idempotent: true }).catch(() => {});
    throw e instanceof ImportError ? e : new ImportError(`Couldn't import the file: ${String(e)}`);
  } finally {
    release();
    await useLibrary.getState().refresh();
  }
}

const displayName = (fileName: string) => fileName.replace(/\.litertlm$/i, '');

/**
 * Startup check that the DB and the files agree: register catalog files that
 * finished downloading but weren't recorded (app killed at the last moment),
 * and drop entries whose file is gone.
 */
export async function reconcileModels(catalog: CatalogModel[]): Promise<void> {
  const db = await getDb();
  const installed = await repo.listModels(db);
  for (const m of catalog) {
    if (!installed.some((i) => i.catalogId === m.id) && ModelRegistry.isCached(m.url)) {
      await repo.addModel(db, {
        name: m.name,
        source: 'catalog',
        catalogId: m.id,
        filePath: stripScheme(ModelRegistry.getFilePath(m.url)),
        sizeBytes: m.sizeBytes,
      });
    }
  }
  for (const i of installed) {
    if (i.api) continue; // no file to check
    let size: number;
    try {
      size = ModelRegistry.getFileSizeBytes(i.filePath);
    } catch {
      continue; // can't tell: keep it
    }
    if (size < 0) await repo.removeModel(db, i.id);
  }
}

// -------------------------------------------------------------- deletion -----

export async function deleteModel(model: InstalledModel, catalogUrl?: string): Promise<void> {
  if (engine.getState().loadedModelId === model.id) await engine.unload();
  if (model.api) {
    // Only an address: nothing on the phone to delete.
  } else if (model.source === 'catalog' && catalogUrl) {
    ModelRegistry.deleteFile(catalogUrl);
  } else {
    await deleteAsync(toUri(model.filePath), { idempotent: true });
  }
  await repo.removeModel(await getDb(), model.id);
  await useLibrary.getState().refresh();
}

export { formatBytes };
