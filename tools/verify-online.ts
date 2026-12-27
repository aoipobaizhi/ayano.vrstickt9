// 只访问公开目录。整个导入、查词、开关、移除过程都在临时目录中运行。
import assert from 'node:assert/strict';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bookFile, bookReader } from '../ayano.inputassist/src/book-db.ts';
import { createExtension } from './assist-fixture.ts';

const input = process.argv[2] || process.env['FOXPANEL_APP'];
assert.ok(input, '请指定 FoxPanel 的 resources/app 目录。');
using tmp = mkdtempDisposableSync(join(tmpdir(), 'ayano-dicts-'));
await using extension = await createExtension(tmp.path, resolve(input), { personalLearning: false, contextAssist: false });
const rpc = extension.request;
const report = await rpc({ op: 'refresh' });
const filter = process.argv.slice(3);
const list = report.books?.filter(b => !filter.length || filter.includes(b.id));
assert.ok(list?.length && list.length >= (filter.length || 15));
let total = 0;
const reader = bookReader(extension.root);
try {
  for (const { id: book } of list) {
    const { hits } = await rpc({ op: 'search', book });
    const first = hits?.[0];
    assert.ok(hits && first);
    const added = await rpc({ op: 'add', book });
    const count = added.installed?.find(b => b.id === book)?.count;
    assert.ok(count && count > 0);
    total += count;
    reader.reload();
    assert.ok(reader.lookup(first.code).length);
    const exact = await rpc({ op: 'search', book, query: first.word });
    assert.equal(exact.hits?.[0]?.word, first.word);
    const times: number[] = [];
    for (let i = 0; i < 150; i++) {
      const row = hits[i % hits.length];
      assert.ok(row);
      const start = performance.now();
      reader.lookup(row.code);
      reader.tails(row.word.slice(0, 2));
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    console.log(book, count, '条，查词和联想 p99', times[148]?.toFixed(3), 'ms');
    if (book === 'wx.taifeng' || book === 'ice.ext') {
      const query = book === 'wx.taifeng' ? '台风达维' : '表情包';
      const row = (await rpc({ op: 'search', book, query })).hits?.[0];
      assert.ok(row && row.word === query);
      await rpc({ op: 'save', ...row });
      await rpc({ op: 'enable', book, enabled: false });
      assert.equal(reader.lookup(row.code)[0]?.word, query);
      await rpc({ op: 'enable', book, enabled: true });
      await rpc({ op: 'remove', book });
      assert.ok(reader.lookup(row.code).some(x => x.pinned && x.word === query));
      await rpc({ op: 'forget', book: 'mine', ...row });
    } else await rpc({ op: 'remove', book });
    reader.reload();
    assert.equal(reader.active, false);
  }
  const db = new DatabaseSync(bookFile(extension.root), { readOnly: true });
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get()?.['integrity_check'], 'ok');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM terms').get()?.['n'], 0);
  } finally { db.close(); }
  assert.deepEqual(extension.logs, []);
  console.log('通过', list.length, '个词库，共', total, '条。');
} finally { reader.close(); }
