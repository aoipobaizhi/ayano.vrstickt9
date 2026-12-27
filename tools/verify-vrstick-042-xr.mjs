// node tools/verify-vrstick-042-xr.mjs <FoxPanel 0.4.2 源码目录> [解压后的组件目录]
// 只读。直接使用宿主的 TypeScript 合成器，不启动 XR 或写入 SteamVR 配置。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

assert.ok(process.argv[2], '请提供 FoxPanel 0.4.2 的源码目录');
const root = path.resolve(process.argv[2]);
const local = path.resolve(process.argv[3] ?? path.join(import.meta.dirname, '../ayano.vrstickt9'));
const read = (dir, file) => readFileSync(path.join(dir, file), 'utf8');
const { version } = JSON.parse(read(root, 'package.json'));
assert.match(version, /^0\.4\.2(?:-beta\.1)?$/);
const appKey = read(root, 'src/main/xr-thread.ts').match(/export const APP_KEY\s*=\s*['"]([^'"]+)['"]/)?.[1];
assert.ok(appKey, '无法读取宿主的 SteamVR 应用键');
const { readFragment, mergeActions } = await import(pathToFileURL(path.join(root, 'src/xr/actions.ts')));

function fragment(dir) {
  const { id } = JSON.parse(read(dir, 'component.json'));
  const part = readFragment(id, dir);
  assert.ok(part, id + ' 缺少 vr/actions.json');
  return part;
}
const stock = ['steamvr', 'playspace', 'screen-translate'].map(name => fragment(path.join(root, 'components', name)));
const t9 = fragment(local);
assert.equal(t9.component, 'ayano.vrstickt9');
const merged = mergeActions([...stock, t9], appKey);
assert.deepEqual(merged.warnings, []);
const groups = {
  '/actions/vrstick': ['Left', 'Right'],
  '/actions/vrstickleft': ['Left'],
  '/actions/vrstickright': ['Right']
};
const axes = Object.entries(groups).flatMap(([set, hands]) => {
  assert.equal(merged.sets.get(set), t9.component);
  assert.ok(merged.manifest.action_sets.some(s => s.name === set && s.usage === 'leftright'), set);
  return hands.map(hand => set + '/in/' + hand + 'Stick');
});
const axisNames = actions => actions.filter(a => a.type === 'vector2').map(a => a.name).sort();
assert.deepEqual(axisNames(merged.actions.get(t9.component)), axes.sort());
assert.deepEqual(axisNames(merged.manifest.actions).filter(name => name.startsWith('/actions/vrstick')), axes);

for (const device of ['oculus_touch', 'pico_controller', 'knuckles']) {
  const file = merged.bindings[device];
  assert.equal(file?.controller_type, device);
  assert.equal(file.app_key, appKey);
  assert.ok(merged.manifest.default_bindings.some(b =>
    b.controller_type === device && b.binding_url === 'bindings_' + device + '.json'), device);
  for (const set of ['/actions/main', '/actions/pad']) {
    const original = stock[0].bindings[device].bindings[set];
    assert.ok(original, device + ' 缺少 SteamVR 绑定 ' + set);
    assert.deepEqual(file.bindings[set], original);
  }
  const input = device === 'knuckles' ? 'thumbstick' : 'joystick';
  for (const [set, hands] of Object.entries(groups)) {
    const sources = file.bindings[set]?.sources;
    assert.equal(sources?.length, hands.length, device + ' ' + set);
    for (const hand of hands) {
      const stick = '/user/hand/' + hand.toLowerCase() + '/input/' + input;
      const source = sources.find(s => s.path === stick);
      assert.equal(source?.mode, 'joystick', device + ' ' + set + ' ' + hand);
      assert.equal(source.inputs?.position?.output?.toLowerCase(), set + '/in/' + hand.toLowerCase() + 'stick');
    }
  }
  console.log('PASS FoxPanel', version, device, '双杆、单左杆、单右杆与原生面板绑定');
}
