import { digits, isWord, record } from '../../components/_shared/assist.ts';

const ICE = 'iDvel/rime-ice';
const WX = 'amzxyz/rime-wanxiang-data';
const RAW = 'https://raw.githubusercontent.com/';
const timeLimit = 45_000;
const maxBytes = 20 * 1024 * 1024;
const idPattern = /^[a-z][a-z0-9_]{0,31}$/;

type Listing = [string, string, string?, string?];
export interface Book {
  id: string;
  name: string;
  origin: string;
  tags?: string;
  size?: string;
  repository?: string;
  file?: string;
  local?: boolean;
  archived?: boolean;
}
export interface Entry { word: string; pinyin: string; code: string; weight: number }
export interface Installed extends Book { count: number; enabled: boolean }

const ice: Listing[] = [
  ['ext', '扩展词库', '日常聊天 · 网络用语 · 多音词', '3.4 MB'],
  ['base', '基础词库', '常用词 · 日常表达 · 专有名词', '6.1 MB'],
  ['others', '口语与异读', '口语 · 容错读音 · 杂项', '7 KB']
];
const wanxiang: Listing[] = [
  ['duoyin', '多音词组', '日常聊天 · 多种读音', '45 KB'],
  ['fangyan', '国内方言', '方言 · 口头语', '5 KB'],
  ['diming', '国内地名', '城市 · 区县 · 地理', '908 KB'],
  ['mingren', '名人姓名', '人物 · 人名', '283 KB'],
  ['yiren', '艺人姓名', '影视 · 娱乐 · 歌手', '174 KB'],
  ['shici', '诗词大全', '古诗 · 诗句 · 文学', '6.4 MB'],
  ['wuzhong', '动植物名称', '动物 · 植物 · 自然', '2.3 MB'],
  ['taifeng', '台风名称', '天气 · 气象', '3 KB'],
  ['yixue', '医学词库', '医学术语', '318 KB'],
  ['huaxue', '化学词库', '化学术语', '451 KB'],
  ['yaopin', '药品词库', '药品名词', '284 KB']
];

function source(kind: 'ice' | 'wx', [key, name, tags = '', size = '']: Listing): Book {
  const ice = kind === 'ice';
  const repository = ice ? ICE : WX;
  const path = (ice ? 'main/cn_dicts/' : 'wanxiang/dicts/') + key + '.dict.yaml';
  return { id: kind + '.' + key, name, tags, size, origin: ice ? '雾凇拼音' : '万象拼音',
    repository, file: 'https://github.com/' + repository + '/blob/' + path };
}

export function catalog(): Book[] {
  return [
    ...ice.map(item => source('ice', item)),
    ...wanxiang.map(item => source('wx', item)),
    { id: 'local.new', name: '搜狗新词快照', tags: '网络热词 · 本机附带版本', origin: 'FoxPanel', size: '本机', local: true },
  ];
}

export function matchBooks(list: Book[], query: string): Book[] {
  const parts = query.trim().toLowerCase().split(/\s+/);
  return list.filter(item => {
    const search = [item.name, item.origin, item.tags, item.id, item.repository].join(' ').toLowerCase();
    return parts.every(s => search.includes(s));
  });
}

export type RequestFile = (url: string, options: RequestInit) => Promise<Response>;

// 文件大小按解压后的字节数核对，关闭重定向。界面输入不会拼入地址。
async function readPublicFile(url: string, limit: number, request: RequestFile, cancel?: AbortSignal) {
  const timeout = AbortSignal.timeout(timeLimit);
  const signal = cancel ? AbortSignal.any([timeout, cancel]) : timeout;
  let res: Response;
  try {
    res = await request(url, { signal, redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch { throw Error('连接词库失败，请检查 GitHub 网络后重试。'); }
  if (!res.ok || !res.body) {
    await res.body?.cancel().catch(() => {});
    throw Error('词库暂不可用（HTTP ' + res.status + '）。');
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const chunks: string[] = [];
  let bytes = 0;
  const tooLarge = Error('文件过大，已取消下载。');
  try {
    if (Number(res.headers.get('content-length')) > limit) throw tooLarge;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw tooLarge;
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error === tooLarge ? error : Error('下载中断或文件编码不正确，请重试。');
  }
  return chunks.join('');
}

export async function refreshCatalog(request: RequestFile = fetch, cancel?: AbortSignal): Promise<Book[]> {
  const json = await readPublicFile(RAW + WX + '/wanxiang/extra-dicts.json', 32768, request, cancel);
  let extra: unknown;
  try { extra = JSON.parse(json); } catch {}
  if (!Array.isArray(extra) || !extra.length || extra.length > 80) throw Error('在线目录格式不正确，已保留原目录。');
  const books = catalog();
  for (const entry of extra) {
    if (!record(entry)) continue;
    const { id, name } = entry;
    if (typeof id !== 'string' || !idPattern.test(id) ||
        typeof name !== 'string' || !/^[\u3400-\u9fffA-Za-z0-9 ·（）]{1,30}$/u.test(name)) continue;
    if (!books.some(b => b.id === 'wx.' + id)) books.push(source('wx', [id, name, '万象附加词库']));
  }
  return books;
}

export function normalizePinyin(text: string): string {
  return text.toLowerCase().normalize('NFC').replace(/u:|[üǘǚǜǖ]/g, 'v').normalize('NFD')
    .replace(/[\u0300\u0301\u0304\u030c]/g, '').replace(/[’']/g, ' ').trim().replace(/\s+/g, ' ');
}

export function entryOf(text: unknown, spelling: unknown, weight: unknown = 0): Entry | undefined {
  if (typeof text !== 'string' || typeof spelling !== 'string' || spelling.length > 96) return;
  const word = text.trim();
  if (!isWord(word)) return;
  const pinyin = normalizePinyin(spelling);
  if (!/^[a-z]{1,6}(?: [a-z]{1,6}){0,7}$/.test(pinyin) || pinyin.split(' ').length !== word.length) return;
  const code = digits(pinyin);
  if (!code) return;
  const n = typeof weight === 'string' || typeof weight === 'number' ? Number(weight) : 0;
  return { word, pinyin, code, weight: Number.isSafeInteger(n) ? Math.max(0, Math.min(n, 1e9)) : 0 };
}

// 只把 Rime 词表的数据区当作制表符分隔的文本，不解析和执行 YAML 指令。
export function* bookRows(raw: string): Generator<Entry> {
  if (typeof raw !== 'string' || raw.length > maxBytes) throw Error('词库文件过大或格式不正确。');
  const header = raw.slice(0, 256 * 1024);
  const marker = /^\.\.\.[ \t]*\r?$/m.exec(header);
  if (!marker || !/^name:[ \t]*[\w.-]+/m.test(header.slice(0, marker.index))) throw Error('找不到有效的 Rime 词库头。');
  let count = 0;
  let start = marker.index + marker[0].length + 1;
  while (start < raw.length) {
    let end = raw.indexOf('\n', start);
    if (end === -1) end = raw.length;
    if (end > start && end - start < 256 && raw[start] !== '#') {
      const parts = raw.slice(start, end).split('\t');
      const row = entryOf(parts[0], parts[1], parts[2]);
      if (row && row.word.length > 1) {
        if (++count > 620_000) throw Error('词库条目超出上限。');
        yield row;
      }
    }
    start = end + 1;
  }
  if (!count) throw Error('没有找到带拼音的中文词条。');
}

interface Download {
  request?: RequestFile;
  local?: () => Promise<string>;
  cancel?: AbortSignal;
}

export async function bookData(id: string, list: Book[], { request = fetch, local, cancel }: Download = {}) {
  if (!list.some(b => b.id === id)) throw Error('请选择目录中的词库。');
  if (id === 'local.new') {
    if (!local) throw Error('此词库仅在 FoxPanel 中提供。');
    return await local();
  }
  const [kind, key, extra] = id.split('.');
  if ((kind !== 'wx' && kind !== 'ice') || !key || !idPattern.test(key) || extra !== undefined) throw Error('词库来源不正确。');
  const path = kind === 'ice' ? ICE + '/main/cn_dicts/' : WX + '/wanxiang/dicts/';
  return readPublicFile(RAW + path + key + '.dict.yaml', maxBytes, request, cancel);
}

export function searchRows(rows: Iterable<Entry>, query: string, limit = 24): Entry[] {
  if (typeof query !== 'string' || query.length > 64) throw Error('搜索词太长。');
  const text = query.trim(), letters = normalizePinyin(query).replaceAll(' ', '');
  const byCode = /^[2-9]+$/.test(text), byPinyin = /^[a-z]+$/.test(letters);
  const key = byPinyin ? letters : text;
  const hits: [Entry[], Entry[], Entry[]] = [[], [], []], seen = new Set<string>();
  for (const row of rows) {
    const target = byCode ? row.code : byPinyin ? row.pinyin.replaceAll(' ', '') : row.word;
    const pos = target.indexOf(key);
    if (pos < 0) continue;
    const bucket = hits[target === key ? 0 : pos === 0 ? 1 : 2];
    if (bucket.length >= limit) continue;
    const id = row.word + '/' + row.code;
    if (!seen.has(id)) { seen.add(id); bucket.push(row); }
    if (hits[0].length >= limit || (!key && hits[1].length >= limit)) break;
  }
  return hits.flat().slice(0, limit);
}
