/**
 * The slice of expo-sqlite's SQLiteDatabase the repositories use. Keeping it
 * this small lets the unit tests run the same SQL on Node's built-in sqlite.
 */
export type SqlValue = string | number | null;

export interface Db {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params: SqlValue[]): Promise<{ changes: number }>;
  getAllAsync<T>(source: string, params: SqlValue[]): Promise<T[]>;
  getFirstAsync<T>(source: string, params: SqlValue[]): Promise<T | null>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

/**
 * Expo could lose the statement object just made, before the SQL runs (seen twice on
 * a POCO F7, with two different messages). It says nothing about the data.
 * patches/expo-modules-core fixes the cause; this stays in case it isn't the only one.
 */
export const isLostStatement = (e: unknown): boolean =>
  e instanceof Error && e.message.includes('prepareAsync') && /shared ?object/i.test(e.message);

/** Try a query again after a lost statement. Safe for writes too: nothing has run yet. */
export async function retryLost<T>(query: () => Promise<T>): Promise<T> {
  for (let retries = 3; ; retries--) {
    try {
      return await query();
    } catch (e) {
      if (!retries || !isLostStatement(e)) throw e;
      console.warn('[db] lost statement, trying again');
    }
  }
}

/**
 * What the app uses: queries retry a lost statement, and transactions wait for each other.
 *
 * Transactions run one at a time because they share one connection, so a second one
 * that starts early fails ("cannot start a transaction within a transaction"),
 * and expo-sqlite's rollback of it would undo the first one's work too.
 * A transaction must not start another: it would wait for itself.
 */
export function reliable(db: Db): Db {
  let last: Promise<unknown> = Promise.resolve();
  return {
    execAsync: (source) => db.execAsync(source),
    runAsync: (source, params) => retryLost(() => db.runAsync(source, params)),
    getAllAsync: (source, params) => retryLost(() => db.getAllAsync(source, params)),
    getFirstAsync: (source, params) => retryLost(() => db.getFirstAsync(source, params)),
    withTransactionAsync: (task) => {
      const run = last.then(() => db.withTransactionAsync(task));
      last = run.catch(() => undefined);
      return run;
    },
  };
}

export const DB_NAME = 'mobilellm.db';
