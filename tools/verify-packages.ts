import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempDisposableSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseManifest } from '../vendor/foxpanel/src/shared/manifest.ts';
import { record } from '../components/_shared/assist.ts';

const root = join(import.meta.dirname, '..');
const tar = process.platform === 'win32' ? join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe') : 'bsdtar';
using stage = mkdtempDisposableSync(join(tmpdir(), 'ayano-package-'));
if (dirname(realpathSync(stage.path)) !== realpathSync(tmpdir())) throw Error('验证临时目录越界。');
const shared = ['component.json', 'main.js', 'icon.svg', 'LICENSE.md', 'README.md'];

// 先核对完整文件列表再解包。保留与工作区文件逐字节一致的入口作为集成测试的实际输入。
for (const [id, title] of [['ayano.vrstickt9', 'AyanooT9'], ['ayano.inputassist', 'AyanooInputAssist']] as const) {
  const dir = join(root, id);
  const raw: unknown = JSON.parse(readFileSync(join(dir, 'component.json'), 'utf8'));
  const result = parseManifest(raw);
  if (!result.ok) assert.fail(result.errors.join(', '));
  const { version } = result.manifest;
  const archive = join(root, 'dist', title + '-' + version + '-FoxPanel-0.5.zip');
  const expected = [...shared];
  if (id === 'ayano.vrstickt9') {
    expected.push('canvas.js', 'depth.js', 'hud.js', 'input.js', 'layout.js', 'panel.js', 'vr/actions.json');
    const actions: unknown = JSON.parse(readFileSync(join(dir, 'vr/actions.json'), 'utf8'));
    assert.ok(record(actions) && Array.isArray(actions['default_bindings']));
    for (const binding of actions['default_bindings']) {
      assert.ok(record(binding) && typeof binding['binding_url'] === 'string' && /^bindings_[a-z0-9_]+\.json$/.test(binding['binding_url']));
      expected.push('vr/' + binding['binding_url']);
    }
  } else expected.push('book-worker.js', 'window.js', 'FoxPanel-LICENSE');
  const entries = execFileSync(tar, ['-tf', archive], { encoding: 'utf8', windowsHide: true }).trim().split(/\r?\n/);
  assert.deepEqual(entries.sort(), expected.sort(), '安装包内的文件不符合预期');
  const target = join(stage.path, id);
  mkdirSync(target);
  execFileSync(tar, ['-xf', archive, '-C', target], { windowsHide: true });
  for (const entry of entries) {
    assert.ok(readFileSync(join(dir, entry)).equals(readFileSync(join(target, entry))), entry);
  }
  console.log('通过', basename(archive), entries.length, '个文件');
}

const app = process.argv[2] || process.env['FOXPANEL_APP'];
if (app) {
  execFileSync(process.execPath, [join(root, 'tools/verify-assist-ime.ts'), app, ...process.argv.slice(3)], {
    env: { ...process.env, AYANO_TEST_COMPONENTS: stage.path }, windowsHide: true, stdio: 'inherit', timeout: 200_000,
  });
}
