import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function transaction<T>(db: DatabaseSync, body: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = body();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    throw error;
  }
}

// 两种库各自持有连接。只读连接无等待，未来版本保留原文件。
export function connect(file: string, schema?: string): DatabaseSync {
  if (schema) mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { readOnly: !schema, allowExtension: false });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON;');
    const version = db.prepare('PRAGMA user_version').get()?.['user_version'];
    if (version !== 1 && !(schema && version === 0)) throw Error('数据库版本不兼容，已保留原文件。');
    if (schema) {
      db.exec('PRAGMA busy_timeout=500; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
      if (version === 0) transaction(db, () => {
        db.exec(schema);
        db.exec('PRAGMA user_version=1');
      });
    } else db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=0;');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
