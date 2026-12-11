/**
 * The app's database: chats, prompts, characters and settings, encrypted at
 * rest with SQLCipher (AES-256, NFR #35). The 256-bit key is random per
 * install and kept in the platform keystore (Android Keystore / iOS Keychain,
 * via expo-secure-store), so the file is unreadable without the app.
 *
 * A database left from a build before encryption is converted once, in place.
 */
import * as Crypto from 'expo-crypto';
import { deleteAsync, moveAsync } from 'expo-file-system/legacy';
import * as SecureStore from 'expo-secure-store';
import { defaultDatabaseDirectory, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import { DB_NAME, type Db } from './db';
import { migrate } from './schema';

const KEY_NAME = 'mobilellm_db_key_v1';
const PLAIN_COPY = 'mobilellm.plain-export.db';
const ENCRYPTED_COPY = 'mobilellm.encrypted.db';

/** Thrown when the database exists but this device's key can't open it. */
export class LockedDatabaseError extends Error {
  constructor() {
    super(
      "Your chats are encrypted with a key this device no longer has (for example, after restoring the app's " +
        'data on another phone), so they can’t be opened.',
    );
    this.name = 'LockedDatabaseError';
  }
}

const dir = (): string => String(defaultDatabaseDirectory).replace(/^file:\/\//, '');
const fileUri = (name: string) => `file://${dir()}/${name}`;
const sqlString = (s: string) => `'${s.replace(/'/g, "''")}'`;

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

/** The raw-key form, so SQLCipher skips its slow passphrase derivation at every start. */
const keyLiteral = (hex: string) => `"x'${hex}'"`;

async function databaseKey(): Promise<string> {
  const stored = await SecureStore.getItemAsync(KEY_NAME);
  if (stored && /^[0-9a-f]{64}$/.test(stored)) return stored;
  const hex = toHex(Crypto.getRandomBytes(32));
  await SecureStore.setItemAsync(KEY_NAME, hex, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
  return hex;
}

/** True if the connection can read the schema (right key, or plaintext with no key). */
async function readable(db: SQLiteDatabase): Promise<boolean> {
  try {
    await db.getFirstAsync('SELECT count(*) FROM sqlite_master');
    return true;
  } catch {
    return false;
  }
}

async function openWithKey(hex: string): Promise<SQLiteDatabase | null> {
  const db = await openDatabaseAsync(DB_NAME);
  await db.execAsync(`PRAGMA key = ${keyLiteral(hex)};`);
  if (await readable(db)) return db;
  await db.closeAsync();
  return null;
}

async function removeFiles(name: string): Promise<void> {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    await deleteAsync(fileUri(name + suffix), { idempotent: true });
  }
}

/**
 * Copy a plaintext database into a new encrypted one and swap it in. The
 * plaintext file is only removed once the encrypted copy is complete.
 */
async function encryptExisting(hex: string): Promise<boolean> {
  const plain = await openDatabaseAsync(DB_NAME);
  if (!(await readable(plain))) {
    await plain.closeAsync();
    return false;
  }
  await removeFiles(ENCRYPTED_COPY);
  const version = (await plain.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version ?? 0;
  await plain.execAsync('PRAGMA wal_checkpoint(TRUNCATE);');
  await plain.execAsync(
    `ATTACH DATABASE ${sqlString(`${dir()}/${ENCRYPTED_COPY}`)} AS encrypted KEY ${keyLiteral(hex)};` +
      "SELECT sqlcipher_export('encrypted');" +
      `PRAGMA encrypted.user_version = ${Number(version)};` +
      'DETACH DATABASE encrypted;',
  );
  await plain.closeAsync();
  // Move the plaintext aside first, so a crash here leaves one readable copy.
  await removeFiles(PLAIN_COPY);
  await moveAsync({ from: fileUri(DB_NAME), to: fileUri(PLAIN_COPY) });
  await removeFiles(DB_NAME);
  await moveAsync({ from: fileUri(ENCRYPTED_COPY), to: fileUri(DB_NAME) });
  await removeFiles(PLAIN_COPY);
  console.log('[db] encrypted the existing database');
  return true;
}

async function openEncrypted(): Promise<SQLiteDatabase> {
  const hex = await databaseKey();
  const db = await openWithKey(hex);
  if (db) return db;
  if (await encryptExisting(hex)) {
    const reopened = await openWithKey(hex);
    if (reopened) return reopened;
  }
  throw new LockedDatabaseError();
}

let opening: Promise<Db> | null = null;
let native: SQLiteDatabase | null = null;

/** The app's database, opened, unlocked and migrated once. */
export function getDb(): Promise<Db> {
  if (!opening) {
    opening = (async () => {
      native = await openEncrypted();
      await migrate(native);
      return native;
    })();
    opening.catch(() => (opening = null));
  }
  return opening;
}

/**
 * Erase every chat, character and setting and start over with a new key: the
 * way out of a LockedDatabaseError. Downloaded models are kept.
 */
export async function eraseDatabase(): Promise<void> {
  await native?.closeAsync().catch(() => {});
  native = null;
  opening = null;
  await removeFiles(DB_NAME);
  await SecureStore.deleteItemAsync(KEY_NAME);
}
