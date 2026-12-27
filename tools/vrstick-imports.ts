import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// FoxPanel 只更新入口的 URL。同版本重装时，让输入、定位和绘制一起失效。
const localImport = /(\bfrom\s+['"]\.\/[\w.-]+\.js)(?:\?v=[^'"]*)?(?=['"])/g;
export function refreshVrstickImports(dir: string, version: string) {
  const files = readdirSync(dir).filter(name => name.endsWith('.js')).sort();
  const sources = files.map(name => [name, readFileSync(join(dir, name), 'utf8')] as const);
  const hash = createHash('sha256');
  for (const [name, code] of sources) {
    // 排除上一次写入的版本标记，重复构建不改动文件。
    hash.update(name).update('\0').update(code.replace(localImport, '$1').replaceAll('\r\n', '\n')).update('\0');
  }
  const tag = version + '-' + hash.digest('hex').slice(0, 12);
  for (const [name, code] of sources) {
    const next = code.replace(localImport, '$1?v=' + tag);
    if (next !== code) writeFileSync(join(dir, name), next);
  }
  return tag;
}
