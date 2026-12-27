import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bookData, bookRows, catalog, entryOf, matchBooks, refreshCatalog, searchRows } from '../ayano.inputassist/src/catalog.ts';
import { bookFile, bookReader, bookWriter } from '../ayano.inputassist/src/book-db.ts';
import { readJob, isResult } from '../ayano.inputassist/src/book-protocol.ts';
import { openHabits } from '../ayano.inputassist/src/habits.ts';
import { createExtension } from '../tools/assist-fixture.ts';

const temp = () => mkdtempDisposableSync(join(tmpdir(), 'test-dictionary-'));
const data = '---\nname: example\n...\n星狐小窝\txīng hú xiǎo wō\t10\n星狐\txing hu\t2\n星狐\txing hu\t12\n';
const meta = { id: 'wx.fangyan', name: '国内方言', origin: '万象拼音' };

test('固定公开目录可以按来源、名称和关键词检索，不允许指定网址和路径', async () => {
  const list = catalog();
  assert.equal(list.filter(b => !b.local).length, 14);
  assert.equal(list.filter(b => b.local).length, 1);
  assert.equal(matchBooks(list, '万象 方言')[0]?.id, meta.id);
  assert.equal(matchBooks(list, 'iDvel').length, 3);
  const paths: string[] = [];
  const request = async (url: string, options: RequestInit) => {
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.body, undefined);
    paths.push(url);
    return new Response(data);
  };
  assert.equal(await bookData(meta.id, list, { request }), data);
  await assert.rejects(bookData('wx.../external', [{ ...meta, id: 'wx.../external' }], { request }));
  await assert.rejects(bookData('https://example.org', list, { request }));
  await assert.rejects(bookData('local.new', list, { request }));
  assert.deepEqual(paths, ['https://raw.githubusercontent.com/amzxyz/rime-wanxiang-data/wanxiang/dicts/fangyan.dict.yaml']);
});

test('在线目录忽略无效标识和 HTML，超限、异常编码、请求失败时停止导入', async () => {
  const books = await refreshCatalog(async () => new Response(JSON.stringify([
    { id: 'valid', name: '测试词库', url: 'https://example.org' },
    { id: 'bad', name: '<img>' }, { id: '../invalid', name: '不可用' }, null,
  ])));
  assert.equal(books.length, 16);
  assert.ok(books.at(-1)?.file?.endsWith('/dicts/valid.dict.yaml'));
  for (const response of [new Response('[]'), new Response('no'), new Response('{}', { status: 502 }),
    new Response('[]', { headers: { 'content-length': '99999' } }), new Response(Uint8Array.of(255))]) {
    await assert.rejects(refreshCatalog(async () => response));
  }
  await assert.rejects(refreshCatalog(async () => { throw Error('offline'); }));
});

test('词表兼容长注释、CRLF、带声调拼音和 ü，过滤非中文、错位音节和超长词', () => {
  const sample = ('#x\n'.repeat(8000) + data + '旅途\tlǚ tú\t90\n' +
    'bad\txing hu\n名字\tming\n一二三四五六七八九\tyi er san si wu liu qi ba jiu\n').replaceAll('\n', '\r\n');
  const result = [...bookRows(sample)];
  assert.equal(result.length, 4);
  assert.equal(result.at(-1)?.pinyin, 'lv tu');
  assert.equal(entryOf('绿', 'lu:')?.code, '58');
  assert.equal(entryOf('你好', 'nihao'), undefined);
  assert.equal(entryOf('星狐', 'xing hu', Infinity)?.weight, 0);
  assert.throws(() => [...bookRows('name: broken\n...')]);
  assert.throws(() => [...bookRows('星狐\txing hu\t1')]);
  for (const query of ['星狐', 'xinghu', 'xīng hú', '946448']) {
    assert.deepEqual(searchRows(result, query).map(row => row.word), ['星狐', '星狐小窝']);
  }
});

test('未添加时不建库，事务回滚不破坏已停用的词库，重启仍保留自选词', () => {
  using dir = temp();
  const file = bookFile(dir.path), writer = bookWriter(file), reader = bookReader(dir.path);
  try {
    assert.deepEqual(writer.list(), []);
    assert.equal(existsSync(file), false);
    assert.equal(writer.replace(meta, bookRows(data)), 2);
    reader.reload();
    assert.equal(reader.lookup('946448')[0]?.word, '星狐');
    writer.change('enable', meta.id, { enabled: false });
    function* broken() {
      yield* bookRows(data.replaceAll('星狐', '雪山'));
      throw Error('模拟中断');
    }
    assert.throws(() => writer.replace(meta, broken()));
    assert.throws(() => writer.replace(meta, []));
    assert.equal(writer.list()[0]?.enabled, false);
    assert.equal(reader.lookup('946448').length, 0);
    writer.change('enable', meta.id, { enabled: true });
    assert.equal(reader.lookup('946448')[0]?.word, '星狐');
    assert.deepEqual(reader.tails('星狐'), [{ text: '小窝', pinned: false }]);
    const row = writer.save('星狐', 'xing hu');
    writer.save('星狐', 'xing hu');
    assert.equal(reader.lookup(row.code)[0]?.pinned, true);
    writer.change('remove', meta.id, {});
    writer.close();
    reader.reload();
    assert.deepEqual(reader.lookup(row.code).map(r => r.word), ['星狐']);
    assert.equal(writer.list()[0]?.count, 1);
    writer.change('forget', 'mine', row);
    assert.deepEqual(writer.list(), []);
  } finally { reader.close(); writer.close(); }
});

test('不覆盖更高版本的个人学习库或词库', () => {
  using dir = temp();
  let errors = 0;
  for (const file of [bookFile(dir.path), join(dir.path, 'habits.sqlite3')]) {
    const db = new DatabaseSync(file);
    db.exec('PRAGMA user_version=25; CREATE TABLE preserved (n INTEGER); INSERT INTO preserved VALUES(9)');
    db.close();
    if (file === bookFile(dir.path)) {
      const reader = bookReader(dir.path, () => { errors++; });
      assert.equal(reader.active, false);
      reader.close();
      assert.throws(() => bookWriter(file).save('星狐', 'xing hu'));
    } else assert.equal(openHabits(dir.path, () => { errors++; }), undefined);
    const original = new DatabaseSync(file, { readOnly: true });
    assert.equal(original.prepare('SELECT n FROM preserved').get()?.['n'], 9);
    original.close();
  }
  assert.equal(errors, 2);
});

test('管理消息只保留本操作需要的字段，异常消息不会进入数据库', () => {
  const query = { id: 'job-9', op: 'search', book: 'wx.fangyan', query: '星狐' };
  assert.deepEqual(readJob({ ...query, url: 'http://example.org', context: '其他数据' }), query);
  for (const patch of [{ id: '' }, { book: 'https://example.org' }, { query: [] },
    { query: 'a'.repeat(90) }, { op: 'enable', enabled: 1 }, { op: 'remove', book: 'mine' }]) {
    assert.equal(readJob({ ...query, ...patch }), null);
  }
  assert.equal(isResult({ id: query.id, ok: true, hits: [null], more: true }), false);
  assert.equal(isResult({ id: query.id, ok: true, books: [{}], installed: [] }), false);
  assert.equal(isResult({ id: query.id, ok: true, hits: [], more: false, changed: true }), false);
});

test('工作线程只在用户操作时读写，错误后仍可添加，关闭时释放数据库', async () => {
  using dir = temp();
  const extension = await createExtension(dir.path, dir.path, { contextAssist: false, personalLearning: false });
  const file = bookFile(extension.root);
  try {
    assert.equal((await extension.request({ op: 'list' })).books?.length, 15);
    assert.equal(existsSync(file), false);
    await assert.rejects(extension.request({ op: 'save', word: '星狐', pinyin: 'xinghu' }));
    await extension.request({ op: 'save', word: '星狐', pinyin: 'xing hu' });
    const hits = (await extension.request({ op: 'search', book: 'mine', query: '946448' })).hits;
    assert.equal(hits?.[0]?.word, '星狐');
  } finally { await extension.close(); }
  const db = new DatabaseSync(file);
  try { db.exec('BEGIN EXCLUSIVE; ROLLBACK'); } finally { db.close(); }
});
