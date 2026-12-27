// 临时浏览器配置，不读取现有浏览器会话。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempDisposableSync, realpathSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const chrome = [
  process.env['T9_BROWSER'],
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].find(file => file && existsSync(file));
if (!chrome) throw Error('请用 T9_BROWSER 指定本机的 Chrome 或 Edge');
const root = resolve(import.meta.dirname, '..');
const dist = realpathSync(join(root, 'dist'));
for (const name of ['vrstick-panel-layout', 'vrstick-hands-preview', 'vrstick-preview']) {
  const build = spawnSync(process.execPath, [join(root, 'test', name + '.mjs')], {cwd: root, stdio: 'inherit'});
  if (build.status !== 0) throw Error(name + ' 测试页构建失败');
  const url = pathToFileURL(join(dist, name + '-test.html')).href;
  using profile = mkdtempDisposableSync(join(dist, 't9-browser-'));
  if (dirname(realpathSync(profile.path)) !== dist) throw Error('测试目录越界');
  const result = spawnSync(chrome, [
    '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-extensions', '--disable-sync', '--user-data-dir=' + profile.path,
    '--virtual-time-budget=120000', '--dump-dom', url,
  ], {windowsHide: true, encoding: 'utf8', timeout: 65000, maxBuffer: 8 * 1024 * 1024});
  const status = result.stdout?.match(/<output[^>]*>([^<]*)<\/output>/)?.[1];
  if (result.status || status !== 'PASS') {
    console.error(result.error?.message ?? result.stderr?.slice(-500));
    throw Error(name + ' ' + (status ?? '测试未启动'));
  }
  console.log(name + ' ' + status);
}
