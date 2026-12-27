import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseManifest, needsOf } from '../vendor/foxpanel/src/shared/manifest.ts';
import { record } from '../components/_shared/assist.ts';

const root = join(import.meta.dirname, '..');
const ids = ['ayano.vrstickt9', 'ayano.inputassist'];
const read = (...parts: string[]) => readFileSync(join(root, ...parts), 'utf8');
const json = (...parts: string[]): unknown => JSON.parse(read(...parts));

test('按宿主解析组件清单，核对版本、入口和可选的依赖', () => {
  for (const id of ids) {
    const dir = id;
    const raw = json(dir, 'component.json');
    assert.ok(record(raw));
    const result = parseManifest(raw);
    if (!result.ok) assert.fail(result.errors.join('\n'));
    const m = result.manifest, pkg = json(dir, 'package.json');
    assert.ok(record(pkg));
    assert.equal(m.id, id);
    assert.equal(m.version, pkg['version']);
    assert.equal(raw['sdk'], '^0.5.0-beta.1');
    const code = readdirSync(join(root, dir)).filter(f => f.endsWith('.js')).map(f => read(dir, f)).join('\n');
    const calls = [...code.matchAll(/\bctx\.relay\.(serve|use|every)\(["']([\w-]+)["']/g)];
    assert.equal(calls.length, [...code.matchAll(/\bctx\.relay\b/g)].length);
    for (const [, method, name] of calls) {
      assert.ok(name && Object.hasOwn(method === 'serve' ? m.provides : m.requires, name), id + ' ' + name);
    }
    if (m.id === 'ayano.vrstickt9') {
      assert.ok(m.requires['input-assist']?.optional);
      assert.ok(!needsOf(m).includes('input-assist'));
      assert.doesNotMatch(code, /node:sqlite|node:fs|fetch\(|raw\.githubusercontent|habits\.sqlite3|lexicons\.sqlite3|createLearning|createEngine|new Worker\(/);
      assert.doesNotMatch(read(dir, 'component.json'), /contextAssist|personalLearning|useLexicons/);
    } else {
      assert.equal(m.process, 'own');
      assert.ok(Object.hasOwn(m.provides, 'input-assist'));
      assert.deepEqual(needsOf(m), []);
      assert.deepEqual(Object.keys(m.requires), ['components']);
      assert.doesNotMatch(code, /ctx\.xr|use\(["']keyboard["']|clipboard\.read/);
    }
  }
});

test('组件不引用其他组件的标识，创建和终止线程只通过共享连接', () => {
  for (const id of [...ids, '_shared']) {
    const dir = id === '_shared' ? join('components', id) : id;
    const src = id === '_shared' ? dir : join(dir, 'src');
    const files = readdirSync(join(root, src)).filter(f => f.endsWith('.ts'));
    for (const name of files) {
      const code = read(src, name);
      for (const other of ids) if (id !== other) assert.ok(!code.includes(other), name + ' ' + other);
      assert.doesNotMatch(code, /openvr_api|yanuo\.[a-z]|from ['"]electron['"]/i);
      if (id === '_shared' && name === 'worker-link.ts') continue;
      assert.doesNotMatch(code, /new Worker\(|\.terminate\(/);
      assert.doesNotMatch(code, /@ts-(ignore|nocheck)|eslint-disable/);
    }
    if (id !== '_shared') for (const other of ids) {
      if (other !== id) assert.ok(!read(dir, 'component.json').includes(other));
    }
  }
});

test('新增的公开协议只从 SDK 入口再导出，名称与清单一致', () => {
  const source = read('sdk/index.ts').trim();
  const exports = /^export type \{([^}]+)\} from '\.\/input-assist\.ts';$/.exec(source);
  assert.ok(exports?.[1]);
  assert.deepEqual(exports[1].split(',').map(s => s.trim()).sort(), json('test/sdk-exports.json'));
  assert.match(read('sdk/input-assist.ts'), /interface RemoteMap\s*\{\s*'input-assist'/);
});
