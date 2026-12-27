// 只读核对 FoxPanel 启动清单。可用命令行参数或 FOXPANEL_APP 指定 resources/app。
// 退出码 0 表示就绪，2 表示配置过期，1 表示核验失败。
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { isMap } from 'node:util/types';
import { isRecord } from '../ayano.vrstickt9/src/types.ts';

const text = (file: string) => readFileSync(file, 'utf8');
const read = (file: string): unknown => JSON.parse(text(file));
const set = '/actions/vrstick';
const devices = ['oculus_touch', 'pico_controller', 'knuckles'];
const stamp = (ms: number) => new Date(ms).toLocaleString('zh-CN', { hour12: false });

function runningApp() {
  // 只读取进程路径与启动时间。
  const query = `
    [Console]::OutputEncoding = [Text.Encoding]::UTF8
    Get-Process -Name FoxPanel -ErrorAction SilentlyContinue |
      Where-Object { $_.Path -and $_.StartTime } |
      Sort-Object StartTime | Select-Object -First 1 |
      ForEach-Object { @{exe=$_.Path;start=$_.StartTime.ToUniversalTime().ToString('o')} | ConvertTo-Json -Compress }
  `;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', query], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10000,
  });
  if (result.status !== 0 || !result.stdout.trim()) return null;
  const info: unknown = JSON.parse(result.stdout.trim());
  if (!isRecord(info) || typeof info['exe'] !== 'string' || typeof info['start'] !== 'string') return null;
  const start = Date.parse(info['start']);
  return Number.isFinite(start)
    ? { app: path.join(path.dirname(info['exe']), 'resources/app'), start }
    : null;
}

function loadMerger(app: string) {
  // 只提取动作清单解析和合并代码，不初始化 SteamVR，不启动工作线程。
  const source = text(path.join(app, 'dist/xr-worker.js'));
  const section = source.indexOf('// src/xr/actions.ts');
  const start = source.indexOf('var NAME_MAX2 = 64;', section);
  const end = source.indexOf('function readFragment(', start);
  assert.ok(section >= 0 && start > section && end > start, '不支持此版本的 XR 合成器');
  const body = source.slice(start, end);
  assert.ok(body.includes('function mergeActions('), '找不到 mergeActions');
  return (fragments: ReturnType<typeof fragment>[], appKey: string): unknown =>
    runInNewContext(
      `
    const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
    const errorText = String;
    ${body}
    mergeActions(JSON.parse(input), appKey)
  `,
      { input: JSON.stringify(fragments), appKey },
      { timeout: 2000, contextCodeGeneration: { strings: false, wasm: false } }
    );
}

function fragment(component: string, dir: string) {
  const vr = path.join(dir, 'vr');
  const bindings: Record<string, unknown> = {};
  for (const name of readdirSync(vr)) {
    const match = /^bindings_([a-z0-9_]+)\.json$/.exec(name);
    if (match?.[1]) bindings[match[1]] = read(path.join(vr, name));
  }
  return { component, actions: read(path.join(vr, 'actions.json')), bindings };
}

const axes = [
  [set, 'Left'],
  [set, 'Right'],
  [set + 'left', 'Left'],
  [set + 'right', 'Right'],
] as const;
const axisName = (group: string, hand: string) => group + '/in/' + hand + 'Stick';

function rows(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every(isRecord);
}

function declaresAxis(manifest: unknown) {
  if (!isRecord(manifest)) return false;
  const { action_sets: sets, actions } = manifest;
  return (
    rows(sets) &&
    rows(actions) &&
    axes.every(
      ([group, hand]) =>
        sets.some((s) => s['name'] === group) &&
        actions.some((a) => a['name'] === axisName(group, hand) && a['type'] === 'vector2')
    )
  );
}

function bindsAxis(manifest: unknown, file: unknown, type: string, appKey: string) {
  if (!isRecord(manifest) || !isRecord(file)) return false;
  if (file['app_key'] !== appKey || file['controller_type'] !== type) return false;
  const input = type === 'knuckles' ? 'thumbstick' : 'joystick';
  const defaults = manifest['default_bindings'],
    bindings = file['bindings'];
  return (
    isRecord(bindings) &&
    rows(defaults) &&
    defaults.some(
      (b) => b['controller_type'] === type && b['binding_url'] === 'bindings_' + type + '.json'
    ) &&
    axes.every(([group, hand]) => {
      const binding = bindings[group];
      if (!isRecord(binding)) return false;
      const sources = binding['sources'];
      return (
        rows(sources) &&
        sources.length === (group === set ? 2 : 1) &&
        sources.some((source) => {
          const inputs = source['inputs'];
          if (!isRecord(inputs) || !isRecord(inputs['position'])) return false;
          const output = inputs['position']['output'];
          return (
            source['mode'] === 'joystick' &&
            source['path'] === '/user/hand/' + hand.toLowerCase() + '/input/' + input &&
            typeof output === 'string' &&
            output.toLowerCase() === axisName(group, hand).toLowerCase()
          );
        })
      );
    })
  );
}

function version(file: string) {
  const data = read(file);
  assert.ok(isRecord(data) && typeof data['version'] === 'string', '版本字段无效');
  return data['version'];
}

function flatten(group: unknown): string[] {
  if (group == null) return [];
  assert.ok(Array.isArray(group), '组件分组格式无效');
  return group.flatMap((item: unknown) => {
    if (typeof item === 'string') return [item];
    assert.ok(isRecord(item), '组件分组条目无效');
    return flatten(item['items']);
  });
}

function verify() {
  const live = runningApp();
  const input = process.argv[2] || process.env['FOXPANEL_APP'] || live?.app;
  assert.ok(input, '请通过参数或 FOXPANEL_APP 指定 FoxPanel 的 resources/app 目录。');
  const app = path.resolve(input);
  const appData = process.env['APPDATA'];
  assert.ok(appData, '请在 Windows 用户环境中运行');
  const profile = path.join(appData, 'FoxPanel');
  const components = path.join(profile, 'components');
  const local = path.join(components, 'ayano.vrstickt9');
  const installed = version(path.join(local, 'component.json'));
  const active = live && live.app.toLowerCase() === app.toLowerCase();
  const appKey = text(path.join(app, 'dist/main.js')).match(/var APP_KEY = "([^"]+)";/)?.[1];
  assert.ok(appKey, '无法确定 FoxPanel XR 应用标识');
  console.log('FoxPanel %s · ayano.vrstickt9 %s', version(path.join(app, 'package.json')), installed);
  console.log('FoxPanel 最早可见进程启动时间', active ? stamp(live.start) : '未检测到');

  // FoxPanel 按设置中的分组顺序合并已安装组件，含停用项。
  const dirs = new Map(
    ['steamvr', 'playspace', 'screen-translate'].map((name) => [
      'yanuo.' + name,
      path.join(components, 'node_modules/@konkon-lab/foxpanel-component-' + name),
    ])
  );
  dirs.set('ayano.vrstickt9', local);
  const config = read(path.join(profile, 'config.json'));
  assert.ok(isRecord(config) && isRecord(config['settings']), 'FoxPanel 配置缺少设置');
  const settings = config['settings']['components'];
  assert.ok(isRecord(settings), 'FoxPanel 配置缺少组件设置');
  const order = flatten(settings['groups']);
  const ids = [...new Set([...order.filter((id) => dirs.has(id)), ...dirs.keys()])];
  const merge = loadMerger(app);
  const expected = merge(
    ids.map((id) => {
      const dir = dirs.get(id);
      assert.ok(dir, '组件目录不存在');
      return fragment(id, dir);
    }),
    appKey
  );
  assert.ok(isRecord(expected), '合成结果无效');
  const { warnings, manifest, actions, bindings } = expected;
  assert.ok(Array.isArray(warnings) && warnings.length === 0, 'XR 动作清单合成产生警告');
  assert.ok(declaresAxis(manifest), '启动时的合成清单缺少摇杆动作集');
  assert.ok(isMap(actions) && isRecord(bindings), '动作或绑定列表无效');
  const assigned: unknown = actions.get('ayano.vrstickt9');
  assert.ok(rows(assigned), '未加载 ayano.vrstickt9 的摇杆动作');
  for (const [group, hand] of axes) {
    const name = axisName(group, hand);
    assert.ok(
      assigned.some((a) => a['name'] === name && a['type'] === 'vector2'),
      name + ' 未分配给 ayano.vrstickt9'
    );
  }
  for (const type of devices) {
    assert.ok(bindsAxis(manifest, bindings[type], type, appKey), '启动时的摇杆绑定不符 ' + type);
  }
  console.log('启动清单合成通过，三种手柄均有双杆、仅左杆和仅右杆绑定。');
  const source = statSync(path.join(local, 'vr/actions.json'));
  const deployed = Math.max(source.birthtimeMs, source.mtimeMs);
  console.log('安装目录轴声明落盘时间', stamp(deployed));
  const xr = path.join(profile, 'xr');
  const file = path.join(xr, 'actions.json');
  const current = existsSync(file) ? read(file) : null;
  let ready = declaresAxis(current);
  console.log(
    '当前 xr/actions.json',
    current ? stamp(statSync(file).mtimeMs) : '不存在',
    ready ? '已登记单杆和双杆动作集' : '尚未登记全部动作集'
  );
  for (const type of devices) {
    const binding = path.join(xr, 'bindings_' + type + '.json');
    const ok = existsSync(binding) && bindsAxis(current, read(binding), type, appKey);
    console.log(type, ok ? '单杆和双杆绑定就绪' : '尚未加载全部摇杆绑定');
    ready &&= ok;
  }
  if (ready) {
    console.log('当前磁盘清单与启动合成结果的摇杆声明和绑定一致。未验证运行中帧或真机输入。');
  } else {
    if (active && live.start < deployed)
      console.log('现有进程早于本次轴声明部署，组件热更新可能尚未刷新 XR 清单。');
    console.log('当前磁盘清单未就绪。完整退出 FoxPanel 后重开，再运行本检查。');
    process.exitCode = 2;
  }
}

try {
  verify();
} catch (error) {
  // 不输出损坏的用户配置和 JSON 字段内容。
  const code = isRecord(error) ? error['code'] : undefined;
  const reason = typeof code === 'string' ? code : error instanceof Error ? error.name : '未知错误';
  console.error('核验失败', error instanceof assert.AssertionError ? error.message : reason);
  process.exitCode = 1;
}
