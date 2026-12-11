// The app's Db interface over Node's built-in SQLite, so tests run the real SQL.
import { DatabaseSync } from 'node:sqlite';

import { reliable, type Db, type SqlValue } from '@/db/db';
import { migrate } from '@/db/schema';

export const rawMemoryDb = (): Db => fileDb(':memory:').db;

export function fileDb(path: string): { db: Db; close: () => void } {
  const d = new DatabaseSync(path);
  const db = reliable({
    async execAsync(sql: string) {
      d.exec(sql);
    },
    async runAsync(sql: string, params: SqlValue[]) {
      const r = d.prepare(sql).run(...params);
      return { changes: Number(r.changes) };
    },
    async getAllAsync<T>(sql: string, params: SqlValue[]) {
      return d.prepare(sql).all(...params) as T[];
    },
    async getFirstAsync<T>(sql: string, params: SqlValue[]) {
      return (d.prepare(sql).get(...params) ?? null) as T | null;
    },
    async withTransactionAsync(task: () => Promise<void>) {
      // Like expo-sqlite: a BEGIN that fails rolls back too.
      try {
        d.exec('BEGIN');
        await task();
        d.exec('COMMIT');
      } catch (e) {
        d.exec('ROLLBACK');
        throw e;
      }
    },
  });
  return { db, close: () => d.close() };
}

export async function memoryDb(): Promise<Db> {
  const db = rawMemoryDb();
  await migrate(db);
  return db;
}
