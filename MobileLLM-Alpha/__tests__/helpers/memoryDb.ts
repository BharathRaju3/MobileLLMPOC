// The app's Db interface over Node's built-in SQLite, so tests run the real SQL.
import { DatabaseSync } from 'node:sqlite';

import type { Db, SqlValue } from '@/db/db';
import { migrate } from '@/db/schema';

export function rawMemoryDb(): Db {
  const d = new DatabaseSync(':memory:');
  return {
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
      d.exec('BEGIN');
      try {
        await task();
        d.exec('COMMIT');
      } catch (e) {
        d.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

export async function memoryDb(): Promise<Db> {
  const db = rawMemoryDb();
  await migrate(db);
  return db;
}
