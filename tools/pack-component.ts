// 先构建入口，再执行 node tools/pack-component.ts [--legacy] [组件目录…]。
// 正式包和实验包共用运行文件。适配 0.4.2 时只在暂存目录中转换清单。
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempDisposableSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const output = join(root, 'dist');
const tar = process.platform === 'win32' ? join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe') : 'bsdtar';
const skip = new Set(['src', 'node_modules', 'package.json']);
const t9 = 'ayano.vrstickt9';

type Data = Record<string, unknown>;

function isRecord(value: unknown): value is Data {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readObject(file: string): Data {
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isRecord(value)) throw Error(`文件应为 JSON 对象：${file}`);
  return value;
}

function field(raw: Data, key: string): string {
  const value = raw[key];
  if (typeof value !== 'string' || !value.trim()) throw Error(`缺少字段 ${key}`);
  return value;
}

function checkPath(value: unknown): string {
  if (typeof value !== 'string' || isAbsolute(value) || /[:\\]/.test(value) ||
      value.split('/').some(part => !part || part.startsWith('.'))) {
    throw Error(`清单引用的文件路径无效：${String(value)}`);
  }
  return value;
}

function manifestOf(dir: string) {
  const raw = readObject(join(dir, 'component.json'));
  const id = field(raw, 'id');
  const version = field(raw, 'version');
  if (!/^[a-z0-9-]+\.[a-z0-9-]+$/.test(id)) throw Error(`组件 ID 格式不正确：${id}`);
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error(`组件版本格式不正确：${version}`);
  field(raw, 'author');
  field(raw, 'license');
  field(raw, 'sdk');
  const refs: string[] = [];
  for (const key of ['main', 'page', 'window', 'media', 'icon', 'skin', 'data']) {
    if (raw[key] !== undefined) refs.push(checkPath(raw[key]));
  }
  const panel = raw['panel'];
  if (isRecord(panel)) refs.push(checkPath(panel['page']));
  return { raw, id, version, refs };
}

// 跟随 SteamVR 动作清单收集绑定，避免遗漏或混入已停用的控制器文件。
function runtimeFiles(dir: string, raw: Data): string[] {
  const icon = checkPath(raw['icon']);
  const files = [
    'main.js', 'panel.js', 'canvas.js', 'hud.js', 'depth.js', 'input.js', 'layout.js',
    icon, 'LICENSE.md', 'README.md', 'vr/actions.json',
  ];
  const bindings = readObject(join(dir, 'vr/actions.json'))['default_bindings'];
  if (!Array.isArray(bindings) || !bindings.length) throw Error('SteamVR 动作清单缺少默认绑定');
  for (const binding of bindings) {
    if (!isRecord(binding)) throw Error('SteamVR 绑定声明无效');
    const path = field(binding, 'binding_url');
    if (!/^bindings_[a-z0-9_]+\.json$/.test(path)) throw Error(`绑定文件名无效：${path}`);
    files.push('vr/' + path);
  }
  if (new Set(files).size !== files.length) throw Error('运行文件或绑定重复');
  return files;
}

// 其他组件按 FoxPanel 的目录结构打包，排除源码、依赖、隐藏文件和开发用包信息。
function componentFiles(dir: string, prefix = ''): string[] {
  const files: string[] = [];
  for (const item of readdirSync(join(dir, prefix), { withFileTypes: true })) {
    if (item.name.startsWith('.') || (!prefix && skip.has(item.name))) continue;
    const file = prefix + item.name;
    if (item.isDirectory()) files.push(...componentFiles(dir, file + '/'));
    else if (item.isFile() && file !== 'component.json') files.push(file);
  }
  return files;
}

function legacyManifest(raw: Data): Data {
  const provides = raw['provides'];
  if (!isRecord(provides) || !isRecord(provides['vrstickt9-hud'])) throw Error('缺少输入画布的服务声明');
  // 0.4.2 的服务列表只能表达名称，不允许静默丢弃版本等服务元数据。
  if (Object.values(provides).some(meta => !isRecord(meta) || Object.keys(meta).length > 0)) {
    throw Error('服务声明包含 0.4.2 不支持的元数据');
  }
  const legacy: Data = { ...raw, provides: Object.keys(provides) };
  delete legacy['sdk'];
  return legacy;
}

function pack(dir: string, legacy: boolean): void {
  const { raw, id, version, refs } = manifestOf(dir);
  if (legacy && id !== t9) throw Error('--legacy 仅适用于 Ayanoo 九键输入法');
  const files = id === t9 ? runtimeFiles(dir, raw) : componentFiles(dir);
  for (const ref of refs) if (!files.includes(ref)) throw Error(`包内缺少清单引用的文件：${ref}`);

  const target = legacy ? '0.4.2-experimental' : '0.5';
  const name = id === t9 ? `AyanooT9-${version}-FoxPanel-${target}.zip` : id + '.zip';
  mkdirSync(output, { recursive: true });
  using stage = mkdtempDisposableSync(join(output, 'component-'));
  const manifest = join(stage.path, 'component.json');
  if (legacy) writeFileSync(manifest, JSON.stringify(legacyManifest(raw), null, 2) + '\n');
  else copyFileSync(join(dir, 'component.json'), manifest);
  for (const file of files) {
    const source = join(dir, file);
    if (!lstatSync(source).isFile()) throw Error(`不是普通文件：${file}`);
    const dest = join(stage.path, file);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(source, dest);
  }
  // 先生成完整压缩包，打包中断时保留上一次的成品。
  execFileSync(tar, ['-a', '-c', '-f', name, '--', 'component.json', ...files], { cwd: stage.path, windowsHide: true });
  renameSync(join(stage.path, name), join(output, name));
  console.log(relative(root, join(output, name)));
}

function directories(args: string[], legacy: boolean): string[] {
  if (args.length) return args.map(arg => resolve(arg));
  if (legacy) return [join(root, t9)];
  return readdirSync(root, { withFileTypes: true })
    .filter(item => item.isDirectory() && !item.name.startsWith('.') && !['node_modules', 'dist', 'test', 'tools'].includes(item.name))
    .map(item => join(root, item.name))
    .filter(dir => existsSync(join(dir, 'component.json')));
}

const args = process.argv.slice(2);
const legacy = args.includes('--legacy');
const dirs = directories(args.filter(arg => arg !== '--legacy'), legacy);
if (!dirs.length) throw Error('未找到组件目录');
for (const dir of dirs) {
  try { pack(dir, legacy); }
  catch (error) {
    console.error(`${dir}：${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
