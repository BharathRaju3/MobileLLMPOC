/**
 * Character and persona pictures: picked from the gallery, cropped square by
 * the system editor, shrunk to 256 px and kept in app storage
 * (documentDirectory/avatars/), so they survive the gallery photo being deleted.
 */
import { copyAsync, deleteAsync, documentDirectory, makeDirectoryAsync } from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { uuidv7 } from 'uuidv7';

const AVATAR_SIZE = 256;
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

  const image = await ImageManipulator.manipulate(result.assets[0].uri)
    .resize({ width: AVATAR_SIZE, height: AVATAR_SIZE })
    .renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });

  await makeDirectoryAsync(AVATAR_DIR, { intermediates: true });
  const dest = `${AVATAR_DIR}${uuidv7()}.jpg`;
  await copyAsync({ from: saved.uri, to: dest });
  await deleteAsync(saved.uri, { idempotent: true });
  return dest;
}

/** Remove a picture this module saved. Ignores anything outside the avatars folder. */
export async function deleteAvatar(uri: string | null): Promise<void> {
  if (!uri || !uri.startsWith(AVATAR_DIR)) return;
  await deleteAsync(uri, { idempotent: true });
}
