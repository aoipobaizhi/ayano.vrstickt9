import { createReadStream } from 'node:fs';
import { join } from 'node:path';

// 只取宿主自带词表中的高频词，逐块读取。未读完时仍可立即响应查词。
export function openClover(appDir: string) {
  const data = new Map<string, string[]>();
  const file = join(appDir, 'vendor', 'rime', 'data', 'clover.phrase.dict.yaml');
  const stream = createReadStream(file, { encoding: 'utf8', highWaterMark: 16384 });
  let closed = false;
  async function read() {
    let rest = '', count = 0;
    for await (const raw of stream) {
      const chunk: unknown = raw;
      if (closed || typeof chunk !== 'string') break;
      const rows = (rest + chunk).split('\n');
      rest = rows.pop() ?? '';
      if (rest.length > 4096) return;
      for (const line of rows) {
        const first = line.indexOf('\t');
        if (first < 0 || line.startsWith('#')) continue;
        const freq = Number(line.slice(line.lastIndexOf('\t') + 1));
        if (!Number.isFinite(freq)) continue;
        if (freq < 30000 || ++count > 100000) return;
        const word = line.slice(0, first);
        if (!/^[\u3400-\u9fff]{2,7}$/u.test(word)) continue;
        for (let i = word.length === 2 ? 1 : 2; i < Math.min(5, word.length); i++) {
          const left = word.slice(0, i), tail = word.slice(i);
          const list = data.get(left);
          if (!list) data.set(left, [tail]);
          else if (list.length < 6 && !list.includes(tail)) list.push(tail);
        }
      }
    }
  }
  const ready = read().catch(() => {});
  return {
    get: (word: string) => data.get(word),
    ready,
    close() { closed = true; stream.destroy(); data.clear(); },
  };
}
