// 仅在内存中驱动 FoxPanel 的面板解析器与 SteamVR PadView。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createContext, runInContext } from 'node:vm';
import component from '../ayano.vrstickt9/component.json' with { type: 'json' };
import { isRecord } from '../ayano.vrstickt9/src/types.ts';

const app = process.argv[2] || process.env['FOXPANEL_APP'];
assert.ok(app, '请通过参数或 FOXPANEL_APP 指定 FoxPanel 的 resources/app 目录。');
const main = readFileSync(path.join(app, 'dist/main.js'), 'utf8');
const vr = readFileSync(path.join(app, 'dist/components/yanuo.steamvr/main.js'), 'utf8');
const { id, panel } = component;
const { width, height, pieces } = panel;

function section(source: string, start: string, end: string) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, '不支持此版 FoxPanel 的代码段 ' + start);
  return source.slice(from, to);
}

function pose(x: number, y: number, z: number, angle = 0) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return { pose: [c, -s, 0, x, s, c, 0, y, 0, 0, 1, z] };
}

const mounts = { head: pose(0, 1.6, 0), left: pose(-0.25, 1.25, -0.52), right: pose(0.25, 1.23, -0.58) };
// 逐只交叉双手并翻转手腕，最后仅移动头显。
const left = pose(0.1, 1.36, -0.4, 1),
  right = pose(-0.2, 1.2, -0.48, -1.3);
const frames = [
  mounts,
  { ...mounts, left },
  { ...mounts, left, right },
  { head: pose(0.08, 1.7, 0.05), left, right },
];

function simulate() {
  const layers = new Map<string, Record<string, unknown>>();
  const errors: string[] = [];
  const runtime = createContext(
    {
      id,
      panel,
      errors,
      performance: { now: () => 0 },
      deps: {
        open: () => ({ onState() {}, setPainting() {}, close() {} }),
        log(message: string) {
          throw Error(message);
        },
      },
      layers: {
        space: 'standing',
        put(item: unknown) {
          assert.ok(isRecord(item) && typeof item['key'] === 'string');
          layers.set(item['key'], item);
        },
        patch(key: string, patch: unknown) {
          assert.ok(layers.has(key) && isRecord(patch));
          layers.set(key, { ...layers.get(key), ...patch });
        },
        remove(key: string) {
          layers.delete(key);
        },
      },
    },
    { codeGeneration: { strings: false, wasm: false } }
  );
  const run = (code: string): unknown => runInContext(code, runtime, { timeout: 1500 });
  run(
    [
      section(main, 'var PANEL_ANCHORS =', 'var isFiniteNumber ='),
      section(main, 'var PANEL_PIECES_MAX =', 'var FIELDS ='),
      section(main, 'function isInnerPath(', 'function parseManifest('),
      section(vr, '// src/shared/xr-mat.ts', 'var relativeTo ='),
      section(vr, '// src/shared/fault-window.ts', '// components/steamvr/src/png.ts'),
      'const info = { ...parsePanel(panel, errors), id };',
    ].join('\n')
  );
  assert.deepEqual(errors, []);
  run('const view = new PadView(deps); view.attach({ layers });');
  const keys = pieces.map((_, index) => {
    runtime['index'] = index;
    const key = run('pieceKey(id, index)');
    assert.ok(typeof key === 'string');
    return key;
  });
  function step(frame: typeof mounts, on: boolean) {
    runtime['mounts'] = frame;
    runtime['on'] = on;
    run('view.frame(info, on, 0, mounts);');
    return keys.map((key) => {
      const layer = layers.get(key);
      assert.ok(layer, '裁片图层缺失 ' + key);
      return layer;
    });
  }
  const samples = frames.map((frame) => step(frame, true));
  const hidden = step(mounts, false);
  run('view.detach();');
  assert.equal(layers.size, 0);
  return { samples, hidden };
}

function numberAt(values: number[], index: number) {
  const value = values[index];
  assert.ok(value !== undefined && Number.isFinite(value));
  return value;
}

function rect(values: number[]): [number, number, number, number] {
  assert.equal(values.length, 4);
  return [numberAt(values, 0), numberAt(values, 1), numberAt(values, 2), numberAt(values, 3)];
}

function numbers(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(Number.isFinite);
}

const { samples, hidden } = simulate();
assert.deepEqual(
  pieces.map((p) => p.anchor),
  ['head', 'left', 'right']
);
for (const [index, piece] of pieces.entries()) {
  const { anchor, at, meters } = piece;
  assert.ok(anchor === 'head' || anchor === 'left' || anchor === 'right');
  const [x, y, w, h] = rect(piece.rect);
  for (const previous of pieces.slice(0, index)) {
    const [a, b, c, d] = rect(previous.rect);
    assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y, anchor + ' 裁片重叠');
  }
  for (const [i, mount] of frames.entries()) {
    const layer = samples[i]?.[index];
    assert.ok(layer);
    const { shown, source, bounds, place } = layer;
    assert.equal(shown, true);
    assert.ok(isRecord(source));
    assert.equal(source['panel'], id);
    assert.equal(layer['meters'], meters);
    assert.ok(numbers(bounds));
    assert.deepEqual([...bounds], [x / width, y / height, (x + w) / width, (y + h) / height]);
    assert.ok(isRecord(place));
    const mat = place['mat'];
    assert.ok(numbers(mat) && mat.length === 12);
    const device = mount[anchor].pose;
    const eye = [3, 7, 11].map((k) => numberAt(mount.head.pose, k) - numberAt(mat, k));
    for (const [j, r] of [0, 4, 8].entries()) {
      const expected =
        numberAt(device, r + 3) + at.reduce((v, offset, k) => v + offset * numberAt(device, r + k), 0);
      assert.ok(Math.abs(numberAt(mat, r + 3) - expected) < 1e-9, anchor + ' 未跟随设备');
      assert.ok(
        Math.abs(numberAt(mat, r + 2) - numberAt(eye, j) / Math.hypot(...eye)) < 1e-9,
        anchor + ' 未面向头显'
      );
    }
    assert.ok(numberAt(mat, 5) > 0 && Math.abs(numberAt(mat, 4)) < 1e-9, anchor + ' 随手腕滚转');
  }
  assert.equal(hidden[index]?.['shown'], false);
}
console.log(
  'PASS FoxPanel parsePanel + SteamVR PadView · 三块独立裁片、交叉双手、转腕、头显移动、隐藏与释放（模拟姿态）'
);
