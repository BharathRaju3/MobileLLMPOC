/**
 * Files the user brings in or takes out, through the system's own pickers, so
 * the app needs no storage permission.
 */
import { requireOptionalNativeModule } from 'expo';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { deleteAsync, EncodingType, StorageAccessFramework, writeAsStringAsync } from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import { Platform } from 'react-native';

import { toBase64, toUtf8 } from '@/formats/bytes';
import { isZip, zipWriter } from '@/formats/zip';

/** Cards and lorebooks are small; a huge file is the wrong one. */
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_ZIP_BYTES = 100 * 1024 * 1024;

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
    const tooBig = (limit: number) => new Error(`This file is too big (over ${limit / 1024 / 1024} MB).`);
    const file = new File(uri);
    const total = size ?? file.size;
    if (total > MAX_ZIP_BYTES) throw tooBig(MAX_ZIP_BYTES);
    const bytes = await file.bytes();
    if (bytes.length > MAX_BYTES && !isZip(bytes)) throw tooBig(MAX_BYTES);
    return { name, uri, done, bytes };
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
export async function saveCopy(name: string, path: string, mime = 'application/octet-stream'): Promise<boolean> {
  const document = await newDocument(name, mime);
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

const pathOf = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ''));

/** One of several files to save together. They are made one after the other. */
export interface FileToSave {
  /** With its extension. */
  name: string;
  make: () => Promise<string | Uint8Array>;
}

/** Save several files as one ZIP. Resolves to false when the user cancels. */
export async function saveZip(name: string, files: FileToSave[]): Promise<boolean> {
  const temporary = new File(Paths.cache, 'export.zip');
  try {
    temporary.create({ overwrite: true });
    const handle = temporary.open();
    try {
      const zip = zipWriter((bytes) => handle.writeBytes(bytes));
      for (const file of files) zip.add(file.name, await file.make());
      zip.finish();
    } finally {
      handle.close();
    }
    return await saveCopy(name, pathOf(temporary.uri), 'application/zip');
  } finally {
    await deleteAsync(temporary.uri, { idempotent: true }).catch(() => {});
  }
}

/** A4, in points. Its margins are in the page itself. */
const PDF_PAGE = { width: 595, height: 842 };

/** Android's own printer makes the PDF. */
async function withPdf<T>(html: string, task: (uri: string) => Promise<T>): Promise<T> {
  const { uri } = await Print.printToFileAsync({ html, ...PDF_PAGE });
  try {
    return await task(uri);
  } finally {
    await deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}
export const pdfFrom = (html: string): Promise<Uint8Array> => withPdf(html, (uri) => new File(uri).bytes());
export const savePdf = (name: string, html: string): Promise<boolean> => withPdf(html, (uri) => saveCopy(name, pathOf(uri), 'application/pdf'));

/** For what can only read files. */
export async function withTemporaryFile<T>(name: string, bytes: Uint8Array, task: (uri: string) => Promise<T>): Promise<T> {
  const file = new File(Paths.cache, name);
  try {
    file.create({ overwrite: true });
    file.write(bytes);
    return await task(file.uri);
  } finally {
    await deleteAsync(file.uri, { idempotent: true }).catch(() => {});
  }
}
