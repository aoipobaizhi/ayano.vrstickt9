import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { refreshVrstickImports } from '../tools/vrstick-imports.ts';

import { isRecord } from '../ayano.vrstickt9/src/types.ts';

async function load(url: string) {
  const module: unknown = await import(url);
  assert.ok(isRecord(module));
  const { rows, height } = module;
  assert.equal(typeof rows, 'number');
  assert.equal(typeof height, 'number');
  return { rows, height };
}

test('同版本更新只刷新入口时，导航和间接导入的定位模块同时更新', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ayano-t9-reload-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (name: string, code: string) => writeFileSync(join(dir, name), code);
  const entry = pathToFileURL(join(dir, 'main.js')).href;
  put('package.json', '{"type":"module"}');
  put('main.js', "export {rows} from './input.js?v=1.0.1'; export {height} from './depth.js?v=1.0.1';");
  put('depth.js', "export {height} from './layout.js?v=1.0.1';");
  put('layout.js', 'export const height = -20;');
  put('input.js', 'export const rows = 5;');
  const build = () => refreshVrstickImports(dir, '1.0.1');
  const first = build();
  const old = await load(entry + '?t=1');
  assert.deepEqual([old.rows, old.height], [5, -20]);
  put('input.js', 'export const rows = 6;');
  const second = build();
  assert.notEqual(second, first);
  assert.equal((await load(entry + '?t=2')).rows, 6);
  put('layout.js', 'export const height = 4;');
  const third = build();
  assert.notEqual(third, second);
  assert.equal(build(), third);
  const updated = await load(entry + '?t=3');
  assert.deepEqual([updated.rows, updated.height], [6, 4]);
});
