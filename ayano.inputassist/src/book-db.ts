import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { isCode, isLeft } from '../../components/_shared/assist.ts';
import { entryOf, type Entry, type Book, type Installed } from './catalog.ts';
import { connect, transaction } from './database.ts';

export const bookFile = (root: string) => join(root, 'lexicons.sqlite3');
const mine: Book = { id: 'mine', name: '自选词条', origin: '本机' };
const schema = `
  CREATE TABLE books(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, origin TEXT NOT NULL, file TEXT NOT NULL,
    enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), count INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE terms(
    book TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    word TEXT NOT NULL CHECK(length(word) BETWEEN 1 AND 8),
    code TEXT NOT NULL CHECK(length(code) BETWEEN 1 AND 36),
    pinyin TEXT NOT NULL, weight INTEGER NOT NULL,
    PRIMARY KEY(book,code,word)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX by_code ON terms(code,weight DESC);
  CREATE INDEX by_word ON terms(word);
`;

function refreshCount(db: DatabaseSync, id: string): number {
  const n = db.prepare('SELECT count(*) AS n FROM terms WHERE book=?').get(id)?.['n'];
  if (typeof n !== 'number' || !Number.isSafeInteger(n)) throw Error('无法统计词条数量。');
  if (n === 0) db.prepare('DELETE FROM books WHERE id=?').run(id);
  else db.prepare('UPDATE books SET count=? WHERE id=?').run(n, id);
  return n;
}

// 管理线程延迟创建数据库。先删再写放在同一事务，导入失败后原词库和开关不变。
export function bookWriter(file: string) {
  let connection: DatabaseSync | undefined;
  function open() {
    connection ??= connect(file, schema);
    return connection;
  }
  function list(): Installed[] {
    if (!connection && !existsSync(file)) return [];
    const result: Installed[] = [];
    for (const row of open().prepare('SELECT * FROM books ORDER BY id LIMIT 128').all()) {
      const { id, name, origin, file, enabled, count } = row;
      if (typeof id !== 'string' || typeof name !== 'string' || typeof origin !== 'string' ||
          typeof file !== 'string' || typeof count !== 'number' || (enabled !== 0 && enabled !== 1)) continue;
      result.push({ id, name, origin, file, enabled: !!enabled, count });
    }
    return result;
  }
  function replace(meta: Book, rows: Iterable<Entry>) {
    const db = open();
    return transaction(db, () => {
      const { id, name, origin, file = '' } = meta;
      db.prepare(`INSERT INTO books VALUES (?,?,?,?,1,0)
        ON CONFLICT(id) DO UPDATE SET enabled=1,name=excluded.name,origin=excluded.origin,file=excluded.file`)
        .run(id, name, origin, file);
      if (id !== 'mine') db.prepare('DELETE FROM terms WHERE book=?').run(id);
      const put = db.prepare(`INSERT INTO terms VALUES (?,?,?,?,?)
        ON CONFLICT(book,code,word) DO UPDATE SET weight=max(weight,excluded.weight)`);
      let count = 0;
      for (const row of rows) {
        if (++count > 620_000) throw Error('词库条目超出上限。');
        put.run(id, row.word, row.code, row.pinyin, row.weight);
      }
      if (!count) throw Error('词库中没有可用词条。');
      return refreshCount(db, id);
    });
  }
  function save(word: string, pinyin: string) {
    const row = entryOf(word, pinyin);
    if (!row) throw Error('请填 1 至 8 个汉字，每字一个拼音，以空格隔开。');
    replace(mine, [row]);
    return row;
  }
  function change(op: string, id: string, data: { enabled?: boolean; code?: string; word?: string }) {
    if (!list().some(b => b.id === id)) throw Error('请先添加词库。');
    const db = open();
    if (op === 'enable' && typeof data.enabled === 'boolean' && id !== 'mine') {
      db.prepare('UPDATE books SET enabled=? WHERE id=?').run(+data.enabled, id);
    } else if (op === 'remove' && id !== 'mine') {
      db.prepare('DELETE FROM books WHERE id=?').run(id);
    } else if (op === 'forget' && id === 'mine' && data.code && data.word) {
      const { code, word } = data;
      transaction(db, () => {
        db.prepare("DELETE FROM terms WHERE book='mine' AND code=? AND word=?").run(code, word);
        refreshCount(db, 'mine');
      });
    } else throw Error('不支持此操作。');
  }
  function* rows(id: string): Generator<Entry> {
    if (!connection && !existsSync(file)) return;
    const read = open().prepare('SELECT word,code,pinyin,weight FROM terms WHERE book=? ORDER BY code,word');
    for (const row of read.iterate(id)) {
      const entry = entryOf(row['word'], row['pinyin'], row['weight']);
      if (entry && entry.code === row['code']) yield entry;
    }
  }
  return { list, save, replace, change, rows, close() { connection?.close(); connection = undefined; } };
}

type Hit = Entry & { pinned: boolean };

// 增强服务只查带索引的编码和词头。单字前缀只查自选词，限制大词库的扫描量。
export function bookReader(root: string, onError: () => void = () => {}) {
  const file = bookFile(root);
  let db: DatabaseSync | undefined;
  let byCode: StatementSync | undefined, byWord: StatementSync | undefined, byInitial: StatementSync | undefined;
  function close() {
    db?.close();
    db = byCode = byWord = byInitial = undefined;
  }
  function reload() {
    close();
    if (!existsSync(file)) return;
    try {
      db = connect(file);
      if (!db.prepare('SELECT 1 FROM books WHERE enabled=1').get()) { close(); return; }
      byCode = db.prepare(`SELECT t.word,t.code,t.pinyin,t.book='mine' AS pinned
        FROM terms t JOIN books b ON t.book=b.id
        WHERE t.code=? AND b.enabled=1 ORDER BY pinned DESC,t.weight DESC,t.word LIMIT 16`);
      byWord = db.prepare(`SELECT t.word,t.code,t.pinyin,t.book='mine' AS pinned
        FROM terms t JOIN books b ON t.book=b.id
        WHERE t.word>? AND t.word<? AND b.enabled=1
        ORDER BY pinned DESC,t.weight DESC,length(t.word),t.word LIMIT 12`);
      byInitial = db.prepare(`SELECT word,code,pinyin,1 AS pinned FROM terms
        WHERE book='mine' AND word>? AND word<? ORDER BY word LIMIT 12`);
    } catch { close(); onError(); }
  }
  function find(query: StatementSync | undefined, ...args: string[]): Hit[] {
    if (!query) return [];
    const found = new Map<string, Hit>();
    try {
      for (const row of query.all(...args)) {
        const entry = entryOf(row['word'], row['pinyin']);
        if (entry && entry.code === row['code'] && !found.has(entry.word)) {
          found.set(entry.word, { ...entry, pinned: row['pinned'] === 1 });
        }
      }
    } catch { return []; }
    return [...found.values()];
  }
  reload();
  return {
    reload, close,
    get active() { return !!db; },
    lookup(code: string) { return isCode(code) ? find(byCode, code) : []; },
    tails(left: string) {
      if (!left || !isLeft(left)) return [];
      return find(left.length === 1 ? byInitial : byWord, left, left + '\uffff')
        .map(row => ({ text: row.word.slice(left.length), pinned: row.pinned }));
    },
  };
}
