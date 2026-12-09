import { openDatabaseAsync } from 'expo-sqlite';

import { DB_NAME, type Db } from './db';
import { migrate } from './schema';

let opening: Promise<Db> | null = null;

/** The app's database, opened and migrated once. */
export function getDb(): Promise<Db> {
  if (!opening) {
    opening = (async () => {
      const db: Db = await openDatabaseAsync(DB_NAME);
      await migrate(db);
      return db;
    })();
    opening.catch(() => (opening = null));
  }
  return opening;
}
