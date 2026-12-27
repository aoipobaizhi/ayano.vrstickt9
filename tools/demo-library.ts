import { catalog, refreshCatalog, bookData, bookRows, searchRows, entryOf } from '../ayano.inputassist/src/catalog.ts';
import type { Book, Entry, Installed } from '../ayano.inputassist/src/catalog.ts';
import type { Dispatch } from '../ayano.inputassist/src/book-protocol.ts';
import type { Lexicon } from '../ayano.inputassist/src/engine.ts';

interface Pack { meta: Book; enabled: boolean; terms: Entry[]; codes: Entry[] }
type Field = 'word' | 'code';

// 练习页没有宿主和 SQLite，按词头和编码二分查找。离开页面即释放。
export function createDemoLibrary(changed: () => void) {
  const packs = new Map<string, Pack>(), saved = new Map<string, Entry>();
  let books = catalog().filter(b => !b.local);
  let cache: { id: string; terms: Entry[] } | undefined;
  function summary() {
    const installed: Installed[] = Array.from(packs.values(), p => ({ ...p.meta, enabled: p.enabled, count: p.terms.length }));
    if (saved.size) installed.push({ id: 'mine', name: '自选词', origin: '本页', count: saved.size, enabled: true });
    return { books, installed };
  }
  async function get(id: string, force = false) {
    if (!force && cache?.id === id) return cache.terms;
    cache = undefined;
    const data = await bookData(id, books);
    const terms: Entry[] = [];
    for (const row of bookRows(data)) {
      terms.push(row);
      if (!(terms.length % 16_000)) await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    cache = { id, terms };
    return terms;
  }
  function range(list: Entry[], field: Field, key: string, match: (value: string) => boolean) {
    let from = 0, to = list.length;
    while (from < to) {
      const mid = (from + to) >>> 1;
      if ((list[mid]?.[field] ?? '') < key) from = mid + 1;
      else to = mid;
    }
    const out: Entry[] = [];
    for (let i = from; i < list.length && out.length < 24; i++) {
      const item = list[i];
      if (!item || !match(item[field])) break;
      out.push(item);
    }
    return out;
  }
  function find(field: Field, key: string, match: (v: string) => boolean) {
    const all: (Entry & { pinned: boolean })[] = [];
    for (const entry of saved.values()) if (match(entry[field])) all.push({ ...entry, pinned: true });
    if (field === 'code' || key.length > 1) for (const pack of packs.values()) {
      if (!pack.enabled) continue;
      for (const entry of range(field === 'code' ? pack.codes : pack.terms, field, key, match)) {
        all.push({ ...entry, pinned: false });
      }
    }
    const seen = new Set<string>();
    return all.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.weight - a.weight)
      .filter(row => !seen.has(row.word) && seen.add(row.word)).slice(0, 16);
  }
  const reader: Lexicon = {
    lookup(code) { return find('code', code, c => c === code); },
    tails(key) {
      return find('word', key, word => word.startsWith(key)).filter(row => row.word !== key)
        .map(row => ({ text: row.word.slice(key.length), pinned: row.pinned }));
    },
  };
  const request: Dispatch = async ({ op, book = '', query = '', word, pinyin, enabled, code }) => {
    const meta = books.find(b => b.id === book);
    if (op === 'list') return summary();
    if (op === 'refresh') {
      books = (await refreshCatalog()).filter(b => !b.local);
      return summary();
    }
    if (op === 'search') {
      const items = book === 'mine' ? saved.values() : packs.get(book)?.terms ?? await get(book);
      const hits = searchRows(items, query, 25);
      return { hits: hits.slice(0, 24), more: hits.length > 24 };
    }
    let note = '';
    if (op === 'add' || op === 'update') {
      if (!meta) throw Error('找不到此词库。');
      const terms = await get(book, op === 'update');
      terms.sort((a, b) => a.word < b.word ? -1 : a.word > b.word ? 1 : 0);
      const codes = terms.slice().sort((a, b) => a.code < b.code ? -1 : a.code > b.code ? 1 : b.weight - a.weight);
      packs.set(book, { meta, terms, codes, enabled: true });
      cache = undefined;
      note = '已添加「' + meta.name + '」，本次练习可用。';
    } else if (op === 'enable') {
      const pack = packs.get(book);
      if (pack) pack.enabled = !!enabled;
    } else if (op === 'remove') packs.delete(book);
    else if (op === 'save') {
      const row = entryOf(word, pinyin);
      if (!row) throw Error('请检查汉字和拼音。');
      saved.set(row.word + '/' + row.code, row);
      note = '已收录「' + row.word + '」。返回输入后，按 ' + row.code + ' 试打。';
    } else if (op === 'forget') saved.delete(word + '/' + code);
    changed();
    return { ...summary(), note };
  };
  return { reader, request };
}
