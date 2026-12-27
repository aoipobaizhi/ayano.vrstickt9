import { isCode, isWord, record } from '../../components/_shared/assist.ts';
import { entryOf, type Book, type Entry, type Installed } from './catalog.ts';

export const channel = (id: string) => id + '/lexicons';
export const resultChannel = (id: string) => channel(id) + '/result';

export type Change = 'add' | 'update' | 'enable' | 'remove' | 'save' | 'forget';
export interface BookCommand {
  op: 'list' | 'refresh' | 'search' | Change;
  book?: string;
  query?: string;
  word?: string;
  pinyin?: string;
  code?: string;
  enabled?: boolean;
}
export type Job = BookCommand & { id: string };
export interface Report {
  books?: Book[];
  installed?: Installed[];
  hits?: Entry[];
  more?: boolean;
  changed?: boolean;
  note?: string;
}
export type Result = { id: string; ok: true } & Report | { id: string; ok: false; error: string };
export type Dispatch = (message: BookCommand) => Promise<Report>;

const ticket = (s: unknown): s is string => typeof s === 'string' && /^[a-z0-9-]{3,70}$/i.test(s);
const bookId = (s: unknown): s is string => typeof s === 'string' &&
  /^(?:mine|local\.new|(?:wx|ice)\.[a-z][a-z0-9_]{0,31})$/.test(s);
const short = (v: unknown, n: number) => typeof v === 'string' && v.length <= n;

// 按操作重新组装参数，不转发界面发来的其他内容。
export function readJob(value: unknown): Job | null {
  if (!record(value)) return null;
  const { op, id, book, query, word, pinyin, code, enabled } = value;
  if (!ticket(id)) return null;
  if (op === 'list' || op === 'refresh') return { op, id };
  if (op === 'save' && typeof word === 'string' && typeof pinyin === 'string' && word.length <= 8 && pinyin.length <= 96) {
    return { op, id, word, pinyin };
  }
  if (!bookId(book)) return null;
  if (op === 'search' && (query === undefined || (typeof query === 'string' && query.length <= 64))) {
    return { op, id, book, query: query ?? '' };
  }
  if (op === 'forget' && book === 'mine' && isWord(word) && isCode(code)) return { op, id, book, word, code };
  if (book === 'mine') return null;
  if (op === 'enable' && typeof enabled === 'boolean') return { op, id, book, enabled };
  if (op === 'add' || op === 'update' || op === 'remove') return { op, id, book };
  return null;
}

function validBook(value: unknown): value is Book {
  return record(value) && bookId(value['id']) && short(value['name'], 64) && short(value['origin'], 64) &&
    ['tags', 'file', 'size', 'repository'].every(k => value[k] === undefined || short(value[k], 256)) &&
    ['local', 'archived'].every(k => value[k] === undefined || typeof value[k] === 'boolean');
}

function validInstalled(value: unknown): value is Installed {
  return validBook(value) && 'enabled' in value && typeof value.enabled === 'boolean' &&
    'count' in value && typeof value.count === 'number' && Number.isSafeInteger(value.count) && value.count >= 0;
}

function validEntry(value: unknown): value is Entry {
  if (!record(value)) return false;
  const entry = entryOf(value['word'], value['pinyin'], value['weight']);
  return !!entry && entry.code === value['code'] && entry.word === value['word'] &&
    entry.pinyin === value['pinyin'] && entry.weight === value['weight'];
}

function array(value: unknown, max: number, check: (v: unknown) => boolean) {
  if (!Array.isArray(value) || value.length > max) return false;
  for (const item of value) if (!check(item)) return false;
  return true;
}

export function isResult(value: unknown): value is Result {
  if (!record(value) || !ticket(value['id'])) return false;
  const { ok, error, books, installed, hits, more, changed, note } = value;
  if (ok === false) return short(error, 200);
  if (ok !== true || (note !== undefined && !short(note, 200)) ||
      (changed !== undefined && typeof changed !== 'boolean')) return false;
  if (hits !== undefined || more !== undefined) {
    return books === undefined && installed === undefined && changed === undefined &&
      array(hits, 24, validEntry) && typeof more === 'boolean';
  }
  return array(books, 128, validBook) && array(installed, 128, validInstalled);
}
