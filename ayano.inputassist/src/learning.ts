import type { AssistSelection } from '@ayano/input-assist';
import { isCode, isLeft, isWord, record } from '../../components/_shared/assist.ts';

export interface Habit {
  left: string;
  code: string;
  word: string;
  uses: number;
  used: number;
}

export interface History {
  load(limit: number): unknown[];
  save(row: Habit, limit: number): void;
  close(): void;
}

export const maximum = 4096;
const keyOf = (r: Pick<Habit, 'left' | 'code' | 'word'>) => [r.left, r.code, r.word].join('/');

function valid(value: unknown): value is Habit {
  if (!record(value)) return false;
  const { left, code, word, uses, used } = value;
  return isWord(word) && isLeft(left) && (isCode(code) || (code === '' && left !== '')) &&
    typeof uses === 'number' && Number.isSafeInteger(uses) && uses >= 1 && uses <= 10_000 &&
    typeof used === 'number' && Number.isSafeInteger(used) && used > 0 && used < Number.MAX_SAFE_INTEGER - maximum;
}

// 每条记录最多进入四个后缀索引。查词只读内存，写入仅由确认事件触发。
export function createLearning(history?: History) {
  const records = new Map<string, Habit>();
  const bySuffix = new Map<string, Set<Habit>>();
  let sequence = 0;
  function index(row: Habit, add: boolean) {
    for (let i = 0; i < Math.max(1, row.left.length); i++) {
      const suffix = row.left.slice(i);
      const bucket = bySuffix.get(suffix) ?? new Set<Habit>();
      if (add) bucket.add(row);
      else bucket.delete(row);
      if (bucket.size) bySuffix.set(suffix, bucket);
      else bySuffix.delete(suffix);
    }
  }
  function retain(row: Habit) {
    const key = keyOf(row);
    const old = records.get(key);
    if (old) {
      index(old, false);
      records.delete(key);
    }
    records.set(key, row);
    index(row, true);
    if (records.size > maximum) {
      const oldest = records.values().next().value;
      if (oldest) {
        index(oldest, false);
        records.delete(keyOf(oldest));
      }
    }
  }
  for (const row of history?.load(maximum) ?? []) {
    if (!valid(row)) continue;
    retain(row);
    sequence = Math.max(sequence, row.used);
  }

  function learn({ left, code, word }: AssistSelection): void {
    if (!isLeft(left) || !isWord(word) || !(isCode(code) || (code === '' && left))) return;
    const last = records.get(keyOf({ left, code, word }));
    const row = { left, code, word, uses: Math.min(10_000, (last?.uses ?? 0) + 1), used: ++sequence };
    retain(row);
    history?.save(row, maximum);
  }

  // 相同前文一次即可命中。较短的共同后缀需要两次，每条记录只按最长后缀计一次。
  function personal(left: string, code: string): string[] {
    if (!records.size || (!left && !code)) return [];
    const votes = new Map<string, { word: string; score: number; recent: number; uses: number; exact: boolean }>();
    for (let i = 0; i <= left.length - Math.min(2, left.length); i++) {
      const bucket = bySuffix.get(left.slice(i));
      if (!bucket) continue;
      for (const rec of bucket) {
        if (code && rec.code !== code) continue;
        if (i && rec.left.endsWith(left.slice(i - 1))) continue;
        const exact = left === rec.left;
        const vote = votes.get(rec.word) ?? { word: rec.word, score: 0, recent: 0, uses: 0, exact: false };
        const distance = (sequence - rec.used) / 128;
        vote.score += (exact ? 4 : 1) * (1 + Math.log2(rec.uses)) / (1 + distance);
        vote.recent = Math.max(vote.recent, rec.used);
        vote.uses += rec.uses;
        vote.exact ||= exact;
        votes.set(rec.word, vote);
      }
    }
    return [...votes.values()].filter(v => v.exact || v.uses >= 2)
      .sort((a, b) => b.score - a.score || b.recent - a.recent).map(v => v.word);
  }
  return {
    learn, personal,
    close() {
      records.clear();
      bySuffix.clear();
      history?.close();
    },
  };
}
