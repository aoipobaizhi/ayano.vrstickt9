import { join } from 'node:path';
import { connect, transaction } from './database.ts';
import type { History } from './learning.ts';

const schema = `
  CREATE TABLE IF NOT EXISTS habits (
    preceding TEXT NOT NULL CHECK(length(preceding)<=4),
    code TEXT NOT NULL CHECK(length(code)<=36),
    word TEXT NOT NULL CHECK(length(word) BETWEEN 1 AND 8),
    uses INTEGER NOT NULL CHECK(uses BETWEEN 1 AND 10000),
    used INTEGER NOT NULL CHECK(used>0),
    PRIMARY KEY (preceding,code,word)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS habits_recent ON habits(used DESC);
`;

// 个人记录只在增强组件自己的进程中读写。磁盘不可用时只在本次使用中记忆。
export function openHabits(root: string, unavailable: () => void): History | undefined {
  let db: ReturnType<typeof connect> | undefined;
  function close() {
    try { db?.close(); } catch {}
    db = undefined;
  }
  function failed() {
    close();
    unavailable();
  }
  try {
    db = connect(join(root, 'habits.sqlite3'), schema);
    const read = db.prepare('SELECT preceding AS "left",code,word,uses,used FROM habits ORDER BY used DESC LIMIT ?');
    const write = db.prepare(`
      INSERT INTO habits(preceding,code,word,uses,used) VALUES (?,?,?,?,?)
      ON CONFLICT(preceding,code,word) DO UPDATE SET uses=excluded.uses, used=excluded.used
    `);
    const trim = db.prepare('DELETE FROM habits WHERE rowid IN (SELECT rowid FROM habits ORDER BY used DESC LIMIT -1 OFFSET ?)');
    return {
      load(limit) {
        try { return db ? read.all(limit).reverse() : []; }
        catch { failed(); return []; }
      },
      save(row, limit) {
        if (!db) return;
        try {
          transaction(db, () => {
            write.run(row.left, row.code, row.word, row.uses, row.used);
            if (row.used > limit) trim.run(limit);
          });
        } catch { failed(); }
      },
      close,
    };
  } catch { failed(); return undefined; }
}
