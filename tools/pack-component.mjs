// 把组件文件夹打成 FoxPanel 可安装的 zip（zip 根目录就是组件文件）。
// 用法：node tools/pack-component.mjs [组件文件夹...]
// 不带参数时打包工作区根目录下所有带 component.json 的文件夹。
// 与 FoxPanel 官方 scripts/pack-component.ts 的 zip 包规则一致：不含 src/、node_modules/ 和组件的 package.json。

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { refreshVrstickImports } from './vrstick-imports.mjs';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'dist');
const SKIP = new Set(['src', 'node_modules', 'package.json']);
const TAR = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function componentDirs() {
  const args = process.argv.slice(2);
  if (args.length > 0) return args.map(dir => path.resolve(dir));
  const skip = new Set(['dist', 'test', 'tools', 'node_modules']);
  return fs.readdirSync(root, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith('.') && !skip.has(e.name) && fs.existsSync(path.join(root, e.name, 'component.json')))
    .map(e => path.join(root, e.name));
}

function validate(dir) {
  const file = path.join(dir, 'component.json');
  if (!fs.existsSync(file)) throw new Error(`没有 component.json：${dir}`);
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (typeof manifest.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(manifest.id)) {
    throw new Error(`清单 id 不合法：${JSON.stringify(manifest.id)}`);
  }
  for (const key of ['author', 'license']) {
    if (typeof manifest[key] !== 'string' || !manifest[key].trim()) {
      throw new Error(`清单缺少必填字段 ${key}：${file}`);
    }
  }
  const refs = [];
  for (const key of ['main', 'page', 'window', 'media', 'icon', 'skin']) {
    if (typeof manifest[key] === 'string') refs.push(manifest[key]);
  }
  if (typeof manifest.panel?.page === 'string') refs.push(manifest.panel.page);
  for (const rel of refs) {
    if (!fs.existsSync(path.join(dir, rel))) throw new Error(`清单引用的文件不存在：${rel}`);
  }
  return manifest;
}

function pack(dir) {
  const manifest = validate(dir);
  if (dir === path.join(root, 'ayano.vrstickt9')) refreshVrstickImports(dir, manifest.version);
  const files = fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => !SKIP.has(e.name) && !e.name.startsWith('.'))
    .map(e => e.name)
    .sort();
  fs.mkdirSync(outDir, { recursive: true });
  const zip = path.join(outDir, `${manifest.id}.zip`);
  fs.rmSync(zip, { force: true });
  const result = spawnSync(TAR, ['-a', '-c', '-f', zip, '-C', dir, ...files], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`tar 打包失败（退出码 ${result.status}）`);
  console.log(`${path.relative(root, zip)} (${manifest.id} v${manifest.version}, ${(fs.statSync(zip).size / 1024).toFixed(1)} KB)`);
}

const dirs = componentDirs();
if (dirs.length === 0) fail('没有找到组件文件夹');
for (const dir of dirs) {
  try {
    pack(dir);
  } catch (error) {
    fail(`${dir}：${error instanceof Error ? error.message : String(error)}`);
  }
}
