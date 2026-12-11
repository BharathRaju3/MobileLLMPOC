/**
 * Files the user brings in or takes out, through the system's own pickers, so
 * the app needs no storage permission.
 */
import { requireOptionalNativeModule } from 'expo';
import * as DocumentPicker from 'expo-document-picker';
import { deleteAsync, EncodingType, readAsStringAsync, StorageAccessFramework, writeAsStringAsync } from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import { fromBase64, toBase64, toUtf8 } from '@/formats/bytes';

/** Cards and lorebooks are small; a huge file is the wrong one. */
const MAX_BYTES = 20 * 1024 * 1024;

export interface PickedFile {
  name: string;
  /** A temporary copy; call done() when finished with it. */
  uri: string;
  bytes: Uint8Array;
  done: () => Promise<void>;
}

/** Null when the user cancels. */
export async function pickFile(types: string[]): Promise<PickedFile | null> {
  const picked = await DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true, multiple: false });
  if (picked.canceled) return null;
  const { name, uri, size } = picked.assets[0];
  const done = () => deleteAsync(uri, { idempotent: true }).catch(() => {});
  try {
    if ((size ?? 0) > MAX_BYTES) throw new Error('This file is too big (over 20 MB).');
    return { name, uri, done, bytes: fromBase64(await readAsStringAsync(uri, { encoding: EncodingType.Base64 })) };
  } catch (e) {
    await done();
    throw e;
  }
}

/** A name that works on every file system. */
export const safeFileName = (name: string) =>
  name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || 'Untitled';

/** Ask for a folder and make an empty file there. Null when the user cancels. */
async function newDocument(name: string, mime: string): Promise<string | null> {
  if (Platform.OS !== 'android') throw new Error('Saving files only works on Android for now.');
  const folder = await StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!folder.granted) return null;
  // Android adds the extension that belongs to the type.
  return StorageAccessFramework.createFileAsync(folder.directoryUri, safeFileName(name), mime);
}

/** modules/phone */
const phone = requireOptionalNativeModule<{ copyToDocument(path: string, document: string): Promise<void> }>('Phone');

/** Save a copy of one of the app's files, however big, in a folder the user picks. Resolves to false when they cancel. */
export async function saveCopy(name: string, path: string): Promise<boolean> {
  const document = await newDocument(name, 'application/octet-stream');
  if (!document) return false;
  try {
    if (!phone) throw new Error('This build of the app is missing a part.');
    await phone.copyToDocument(path, document);
  } catch (e) {
    await deleteAsync(document, { idempotent: true }).catch(() => {}); // half a file is worse than none
    throw e;
  }
  return true;
}

/** Let the user pick a file of any size. Resolves to a temporary copy, or null when they cancel. */
export async function pickCopy(): Promise<{ name: string; uri: string } | null> {
  const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  return picked.canceled ? null : { name: picked.assets[0].name, uri: picked.assets[0].uri };
}

/** Ask for a folder and save the file there. Resolves to false when the user cancels. */
export async function saveFile(name: string, mime: string, content: string | Uint8Array): Promise<boolean> {
  const uri = await newDocument(name, mime);
  if (!uri) return false;
  const bytes = typeof content === 'string' ? toUtf8(content) : content;
  await writeAsStringAsync(uri, toBase64(bytes), { encoding: EncodingType.Base64 });
  return true;
}
