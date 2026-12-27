// Read-only check. Optional argument (or FOXPANEL_APP): FoxPanel/resources/app.
// Exit codes: 0 = profile ready, 2 = stale profile, 1 = verification failed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';

const text = file => readFileSync(file, 'utf8');
const read = file => JSON.parse(text(file));
const set = '/actions/vrstick';
const devices = ['oculus_touch', 'pico_controller', 'knuckles'];
const stamp = ms => new Date(ms).toLocaleString('zh-CN', { hour12: false });

function runningApp() {
  // Only request the executable location and the start time, never command lines.
  const query = `
    [Console]::OutputEncoding = [Text.Encoding]::UTF8
    Get-Process -Name FoxPanel -ErrorAction SilentlyContinue |
      Where-Object { $_.Path -and $_.StartTime } |
      Sort-Object StartTime | Select-Object -First 1 |
      ForEach-Object { @{exe=$_.Path;start=$_.StartTime.ToUniversalTime().ToString('o')} | ConvertTo-Json -Compress }
  `;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', query],
    { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  if (result.status !== 0 || !result.stdout.trim()) return null;
  const info = JSON.parse(result.stdout.trim());
  return { app: path.join(path.dirname(info.exe), 'resources/app'), start: Date.parse(info.start) };
}

function loadMerger(app) {
  // Only the installed worker's pure parser/merger. Exclude its I/O, SteamVR
  // initialization and worker entry point. Fail closed on an unknown bundle.
  const source = text(path.join(app, 'dist/xr-worker.js'));
  const section = source.indexOf('// src/xr/actions.ts');
  const start = source.indexOf('var NAME_MAX2 = 64;', section);
  const end = source.indexOf('function readFragment(', start);
  assert.ok(section >= 0 && start > section && end > start, '不支持此版本的 XR 合成器');
  const body = source.slice(start, end);
  assert.ok(body.includes('function mergeActions('), '找不到 mergeActions');
  return (fragments, appKey) => runInNewContext(`
    const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
    const errorText = String;
    ${body}
    mergeActions(JSON.parse(input), appKey)
  `, { input: JSON.stringify(fragments), appKey },
  { timeout: 2000, contextCodeGeneration: { strings: false, wasm: false } });
}

function fragment(component, dir) {
  const vr = path.join(dir, 'vr');
  const bindings = {};
  for (const name of readdirSync(vr)) {
    const match = /^bindings_([a-z0-9_]+)\.json$/.exec(name);
    if (match) bindings[match[1]] = read(path.join(vr, name));
  }
  return { component, actions: read(path.join(vr, 'actions.json')), bindings };
}

const axes = [[set,'Left'],[set,'Right'],[set+'left','Left'],[set+'right','Right']];
const axisName = (group,hand) => group+'/in/'+hand+'Stick';
function declaresAxis(manifest) {
  return axes.every(([group,hand])=>manifest?.action_sets?.some(s => s.name === group) &&
    manifest.actions?.some(a => a.name === axisName(group,hand) && a.type === 'vector2'));
}

function bindsAxis(manifest, file, type, appKey) {
  const input = type === 'knuckles' ? 'thumbstick' : 'joystick';
  return file?.app_key === appKey && file.controller_type === type &&
    manifest?.default_bindings?.some(b => b.controller_type === type && b.binding_url === 'bindings_' + type + '.json') &&
    axes.every(([group,hand])=>{
      const sources = file.bindings?.[group]?.sources;
      return sources?.length === (group===set ? 2 : 1) && sources.some(s => s.mode === 'joystick' &&
        s.path === '/user/hand/'+hand.toLowerCase()+'/input/' + input &&
        s.inputs?.position?.output?.toLowerCase() === axisName(group,hand).toLowerCase());
    });
}

function verify() {
  const live = runningApp();
  const input = process.argv[2] || process.env.FOXPANEL_APP || live?.app;
  assert.ok(input, '请通过参数或 FOXPANEL_APP 指定 FoxPanel 的 resources/app 目录。');
  const app = path.resolve(input);
  const profile = path.join(process.env.APPDATA, 'FoxPanel');
  const components = path.join(profile, 'components');
  const local = path.join(components, 'ayano.vrstickt9');
  const installed = read(path.join(local, 'component.json'));
  const active = live && live.app.toLowerCase() === app.toLowerCase();
  const appKey = text(path.join(app, 'dist/main.js')).match(/var APP_KEY = "([^"]+)";/)?.[1];
  assert.ok(appKey, '无法确定 FoxPanel XR 应用标识');
  console.log('FoxPanel %s · ayano.vrstickt9 %s', read(path.join(app, 'package.json')).version, installed.version);
  console.log('FoxPanel 最早可见进程启动时间', active ? stamp(live.start) : '未检测到');

  // FoxPanel merges installed components in group order, including disabled ones.
  const dirs = new Map(['steamvr', 'playspace', 'screen-translate'].map(name =>
    ['yanuo.' + name, path.join(components, 'node_modules/@konkon-lab/foxpanel-component-' + name)]));
  dirs.set('ayano.vrstickt9', local);
  const flatten = list => list.flatMap(item => typeof item === 'string' ? [item] : flatten(item.items ?? []));
  const order = flatten(read(path.join(profile, 'config.json')).settings.components.groups ?? []);
  const ids = [...new Set([...order.filter(id => dirs.has(id)), ...dirs.keys()])];
  const merge = loadMerger(app);
  const expected = merge(ids.map(id => fragment(id, dirs.get(id))), appKey);
  assert.equal(expected.warnings.length, 0, 'XR 动作清单合成产生警告');
  assert.ok(declaresAxis(expected.manifest), '启动时的合成清单缺少摇杆动作集');
  for (const pair of axes) {
    const name=axisName(...pair);
    assert.ok(expected.actions.get('ayano.vrstickt9')?.some(a => a.name === name && a.type === 'vector2'),
      name+' 未分配给 ayano.vrstickt9');
  }
  for (const type of devices) {
    assert.ok(bindsAxis(expected.manifest, expected.bindings[type], type, appKey), '启动时的摇杆绑定不符 ' + type);
  }
  console.log('启动清单合成通过，三种手柄均有双杆、仅左杆和仅右杆绑定。');
  const source = statSync(path.join(local, 'vr/actions.json'));
  const deployed = Math.max(source.birthtimeMs, source.mtimeMs);
  console.log('安装目录轴声明落盘时间', stamp(deployed));
  const xr = path.join(profile, 'xr');
  const file = path.join(xr, 'actions.json');
  const current = existsSync(file) ? read(file) : null;
  let ready = !!declaresAxis(current);
  console.log('当前 xr/actions.json', current ? stamp(statSync(file).mtimeMs) : '不存在',
    ready ? '已登记单杆和双杆动作集' : '尚未登记全部动作集');
  for (const type of devices) {
    const binding = path.join(xr, 'bindings_' + type + '.json');
    const ok = existsSync(binding) && bindsAxis(current, read(binding), type, appKey);
    console.log(type, ok ? '单杆和双杆绑定就绪' : '尚未加载全部摇杆绑定');
    ready &&= !!ok;
  }
  if (ready) {
    console.log('当前磁盘清单与启动合成结果的摇杆声明和绑定一致。未验证运行中帧或真机输入。');
  } else {
    if (active && live.start < deployed) console.log('现有进程早于本次轴声明部署，组件热更新可能尚未刷新 XR 清单。');
    console.log('当前磁盘清单未就绪。完整退出 FoxPanel 后重开，再运行本检查。');
    process.exitCode = 2;
  }
}

try {
  verify();
} catch (error) {
  // Do not print the contents of malformed user configuration or JSON.
  console.error('核验失败', error instanceof assert.AssertionError ? error.message : error.code ?? error.name);
  process.exitCode = 1;
}
