import { parentPort, workerData } from 'node:worker_threads';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { record } from '../../components/_shared/assist.ts';
import { bookFile, bookWriter } from './book-db.ts';
import { bookData, bookRows, catalog, refreshCatalog, searchRows } from './catalog.ts';
import { readJob, type Job, type Report, type Result } from './book-protocol.ts';

// 工作线程只收到管理请求、组件目录和宿主目录，不接收按键或个人学习记录。
const setup: unknown = workerData;
if (!record(setup) || typeof setup['root'] !== 'string' || typeof setup['appDir'] !== 'string' || !parentPort) {
  throw Error('词库线程缺少启动参数。');
}
const port = parentPort;
const writer = bookWriter(bookFile(setup['root']));
const snapshot = join(setup['appDir'], 'vendor', 'rime', 'data', 'sogou_new_words.dict.yaml');
const shutdown = new AbortController();
const cancel = shutdown.signal;
let books = catalog();
let cache: { id: string; text: string } | undefined;

async function local() {
  try {
    if ((await stat(snapshot)).size > 20 * 1024 * 1024) throw Error();
    return await readFile(snapshot, { encoding: 'utf8', signal: cancel });
  } catch { throw Error('此版本 FoxPanel 未提供可用的本地新词表。'); }
}

async function rows(id: string, force = false) {
  if (force || cache?.id !== id) {
    cache = undefined;
    const text = await bookData(id, books, { local, cancel });
    cache = { id, text };
  }
  return bookRows(cache.text);
}

function summary() {
  const installed = writer.list();
  const list = books.slice();
  for (const b of installed) {
    if (b.id !== 'mine' && !list.some(x => x.id === b.id)) list.push({ ...b, archived: true });
  }
  return { books: list, installed };
}

async function execute(job: Job): Promise<Report> {
  const { op, book = '', query = '', word = '', pinyin = '', enabled } = job;
  if (op === 'list') return summary();
  if (op === 'refresh') {
    books = await refreshCatalog(fetch, cancel);
    cache = undefined;
    return summary();
  }
  if (op === 'search') {
    const saved = writer.list().some(b => b.id === book);
    if (book !== 'mine' && !saved && !books.some(b => b.id === book)) throw Error('找不到此词库。');
    const entries = saved || book === 'mine' ? writer.rows(book) : await rows(book);
    const hits = searchRows(entries, query, 25);
    return { hits: hits.slice(0, 24), more: hits.length > 24 };
  }
  let note: string;
  if (op === 'add' || op === 'update') {
    const meta = books.find(b => b.id === book);
    if (!meta) throw Error('该词库不在可下载目录中。');
    const count = writer.replace(meta, await rows(book, op === 'update'));
    cache = undefined;
    note = '已启用「' + meta.name + '」，共 ' + count.toLocaleString('en-US') + ' 条。';
  } else if (op === 'save') {
    const row = writer.save(word, pinyin);
    note = '已收录「' + row.word + '」，九键输入 ' + row.code + '。';
  } else {
    writer.change(op, book, job);
    note = op === 'remove' ? '已移除整库，单独收藏的词仍保留。' : op === 'forget' ? '已移除此词。' :
      enabled ? '词库已启用。' : '词库已停用。';
  }
  return { ...summary(), changed: true, note };
}

let queue = Promise.resolve();
port.on('message', (value: unknown) => {
  if (value === null) {
    shutdown.abort();
    queue = queue.finally(() => { writer.close(); port.close(); });
    return;
  }
  const job = readJob(value);
  if (!job || cancel.aborted) return;
  queue = queue.then(async () => {
    let result: Result;
    try {
      result = { id: job.id, ok: true, ...await execute(job) };
    } catch (e) {
      cache = undefined;
      const error = e instanceof Error && /[\u3400-\u9fff]/u.test(e.message) && !('code' in e)
        ? e.message : '词库读写失败，请检查磁盘空间、数据库和权限。';
      result = { id: job.id, ok: false, error };
    }
    if (!cancel.aborted) port.postMessage(result);
  });
});
port.once('close', () => writer.close());
