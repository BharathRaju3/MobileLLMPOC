/**
 * Character and persona pictures: picked from the gallery, cropped square by
 * the system editor, shrunk to 640 px and kept in app storage
 * (documentDirectory/avatars/), so they survive the gallery photo being deleted.
 */
import { copyAsync, deleteAsync, documentDirectory, EncodingType, makeDirectoryAsync, readAsStringAsync, writeAsStringAsync } from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { uuidv7 } from 'uuidv7';

/** Enough to look at in a chat, where it can be opened. */
const AVATAR_SIZE = 640;
const AVATAR_DIR = `${documentDirectory}avatars/`;

/** Let the user pick and crop a picture. Resolves to its file:// URI in app storage, or null if cancelled. */
export async function pickAvatar(): Promise<string | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 1,
  });
  if (result.canceled || !result.assets?.[0]) return null;

  return saveAvatar(result.assets[0].uri);
}

/** Use the picture of an imported character card: the top square, where the face usually is. */
export async function avatarFromCard(uri: string): Promise<string> {
  const { width, height } = await ImageManipulator.manipulate(uri).renderAsync();
  const side = Math.min(width, height);
  const crop = { originX: Math.floor((width - side) / 2), originY: 0, width: side, height: side };
  const square = await ImageManipulator.manipulate(uri).crop(crop).renderAsync();
  const saved = await square.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
  try {
    return await saveAvatar(saved.uri);
  } finally {
    await deleteAsync(saved.uri, { idempotent: true });
  }
}

/** A picture as a PNG, in base64, to put a character card into. */
export async function pictureAsPng(uri: string): Promise<string> {
  const image = await ImageManipulator.manipulate(uri).renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.PNG, base64: true });
  await deleteAsync(saved.uri, { idempotent: true });
  if (!saved.base64) throw new Error("The picture couldn't be read.");
  return saved.base64;
}

async function saveAvatar(square: string): Promise<string> {
  // Never bigger than it was: that only takes space.
  const { width } = await ImageManipulator.manipulate(square).renderAsync();
  const size = Math.min(width, AVATAR_SIZE);
  const image = await ImageManipulator.manipulate(square).resize({ width: size, height: size }).renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });

  await makeDirectoryAsync(AVATAR_DIR, { intermediates: true });
  const dest = `${AVATAR_DIR}${uuidv7()}.jpg`;
  await copyAsync({ from: saved.uri, to: dest });
  await deleteAsync(saved.uri, { idempotent: true });
  return dest;
}

/** A saved picture in base64, for a backup. */
export const readAvatar = (uri: string) => readAsStringAsync(uri, { encoding: EncodingType.Base64 });

/** Save a picture from a backup. */
export async function writeAvatar(base64: string): Promise<string> {
  await makeDirectoryAsync(AVATAR_DIR, { intermediates: true });
  const dest = `${AVATAR_DIR}${uuidv7()}.jpg`;
  await writeAsStringAsync(dest, base64, { encoding: EncodingType.Base64 });
  return dest;
}

/** Remove a picture this module saved. Ignores anything outside the avatars folder. */
export async function deleteAvatar(uri: string | null): Promise<void> {
  if (!uri || !uri.startsWith(AVATAR_DIR)) return;
  await deleteAsync(uri, { idempotent: true });
}
