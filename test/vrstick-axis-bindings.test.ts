import test from 'node:test';
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import component from '../ayano.vrstickt9/component.json' with { type: 'json' };
import manifest from '../ayano.vrstickt9/vr/actions.json' with { type: 'json' };
import oculus from '../ayano.vrstickt9/vr/bindings_oculus_touch.json' with { type: 'json' };
import pico from '../ayano.vrstickt9/vr/bindings_pico_controller.json' with { type: 'json' };
import knuckles from '../ayano.vrstickt9/vr/bindings_knuckles.json' with { type: 'json' };
import type { Hand, InputKeyboard } from '../ayano.vrstickt9/src/input.ts';
import type { Config } from '../ayano.vrstickt9/src/types.ts';
import { mountAxes, required, type Key, type Samples } from './axis-fixture.ts';

const set = '/actions/vrstick';
const left = set + 'left',
  right = set + 'right';
const hands: Hand[] = ['left', 'right'];
const axes: Record<string, Hand[]> = { [set]: hands, [left]: ['left'], [right]: ['right'] };
const stick = (group: string, hand: Hand) => group + '/in/' + (hand === 'left' ? 'LeftStick' : 'RightStick');

test('SteamVR 双杆和两个单杆动作集分别声明所需轴，保留振动和中英文名称', () => {
  for (const [group, active] of Object.entries(axes)) {
    assert.ok(manifest.action_sets.some((s) => s.name === group && s.usage === 'leftright'));
    const vibration = group + '/out/Haptic';
    const names = [...active.map((hand) => stick(group, hand)), vibration];
    const actions = manifest.actions.filter((a) => a.name.startsWith(group + '/'));
    assert.deepEqual(actions.map((a) => a.name).sort(), names.sort());
    for (const action of actions) {
      assert.equal(action.type, action.name === vibration ? 'vibration' : 'vector2');
      assert.equal(action.requirement, 'optional');
    }
    for (const tag of ['zh_cn', 'en_us']) {
      const labels: Record<string, string> | undefined = manifest.localization.find(
        (row) => row.language_tag === tag
      );
      for (const name of [group, ...names]) assert.match(labels?.[name] ?? '', /\S/);
    }
  }
});

for (const [type, axis, data] of [
  ['oculus_touch', 'joystick', oculus],
  ['pico_controller', 'joystick', pico],
  ['knuckles', 'thumbstick', knuckles],
] as const) {
  test(`${type} 的左、右摇杆分别映射至本手的输入轴，双手均有振动反馈`, () => {
    const binding = manifest.default_bindings.find((row) => row.controller_type === type);
    assert.equal(binding?.binding_url, `bindings_${type}.json`);
    const bindings: Record<string, (typeof oculus.bindings)['/actions/vrstick']> = data.bindings;
    assert.equal(data.controller_type, type);
    assert.equal(data.app_key, component.id);
    for (const [group, active] of Object.entries(axes)) {
      const { sources, haptics } = required(bindings[group], group);
      assert.equal(sources.length, active.length, group);
      assert.equal(haptics.length, 2, group);
      for (const hand of hands) {
        const root = '/user/hand/' + hand;
        const source = sources.filter((s) => s.path === root + '/input/' + axis);
        assert.equal(source.length, active.includes(hand) ? 1 : 0, group);
        if (source[0]) {
          assert.equal(source[0].mode, 'joystick');
          assert.deepEqual(source[0].inputs, { position: { output: stick(group, hand).toLowerCase() } });
        }
        assert.ok(
          haptics.some((h) => h.path === root + '/output/haptic' && h.output === group + '/out/haptic')
        );
      }
    }
  });
}

function simulate(t: TestContext, config: Partial<Config>, draft: Partial<InputKeyboard> = {}) {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const host = mountAxes(config, draft);
  t.after(host.stop);
  function tick(ly = 0, ry = 0, active = host.sets.at(-1), lx = 0, rx = 0) {
    now += 100;
    // 只返回组件请求的动作集，切换时可以模拟上一帧迟到的轴数据。
    const samples: Samples = {};
    assert.ok(active);
    for (const { name } of active) {
      for (const hand of required(axes[name], name)) {
        samples[stick(name, hand)] = {
          [hand]: { bound: true, x: hand === 'left' ? lx : rx, y: hand === 'left' ? ly : ry },
        };
      }
    }
    host.tracking(samples);
  }
  const b = (down: boolean) => host.signal({ kind: 'key', hand: 'right', key: 'high', down });
  const tap = (hand: Hand, key: Key) => {
    for (const down of [true, false]) host.signal({ kind: 'key', hand, key, down });
  };
  return { ...host, tick, b, tap };
}

const blocked = (name: string) => ({ name, block: true });
for (const swapSticks of [false, true]) {
  test((swapSticks ? '右' : '左') + '手单轮盘以实际动作集切换英文，轻推选 JKL，按扇区方向输入大小写', (t) => {
    const { tick, sets, actions, view } = simulate(t, { swapSticks, candidateBar: true, modeMs: 600 });
    const point = (degrees: number, strength = 1) => {
      const theta = degrees * Math.PI / 180;
      const x = Math.sin(theta) * strength;
      const y = Math.cos(theta) * strength;
      if (swapSticks) tick(0, y, undefined, 0, x);
      else tick(y, 0, undefined, x);
    };
    tick();
    for (let i = 0; i < 7; i++) point(0);
    assert.equal(view().layerHint?.target, 'english');
    tick();
    assert.equal(view().english, true);
    for (let i = 0; i < 3; i++) point(90, .42);
    assert.equal(view().leftIndex, 8);
    tick();
    assert.equal(view().letters, 'JKL');
    point(270);
    assert.equal(view().leftIndex, 4);
    tick();
    point(225);
    tick();
    assert.equal(view().letters, 'PQRS');
    point(157.5);
    assert.equal(view().leftIndex, 3);
    tick();
    assert.deepEqual(actions, [{ kind: 'text', text: 'K' }, { kind: 'text', text: 's' }]);
    assert.deepEqual(sets, [[blocked(swapSticks ? right : left)]]);
  });
}

test('单轮盘模式用右手打字时仅在快捷设置中接管左杆，游戏中推住的左杆须先回中', (t) => {
  const { sets, pulses, actions, tick, b, view } = simulate(t, { candidateBar: true, swapSticks: true });
  tick(-1);
  assert.deepEqual(sets, [[blocked(right)]]);
  assert.equal(view().rightAnalog, true);
  b(true);
  for (let i = 0; i < 5; i++) tick(-1);
  assert.deepEqual(sets, [[blocked(right)]]);
  tick(-1);
  b(false);
  assert.deepEqual(sets.at(-1), [blocked(right), blocked(left)]);
  tick(-1);
  tick(-1);
  assert.equal(view().quick?.index, 0);
  tick();
  tick(-1);
  tick(-1);
  assert.equal(view().quick?.index, 1);
  assert.deepEqual(pulses.at(-1), ['left', right + '/out/Haptic']);
  tick();
  tick(1);
  assert.equal(view().quick?.index, 0);
  b(true);
  b(false);
  assert.equal(view().quick, null);
  assert.deepEqual(sets, [[blocked(right)], [blocked(right), blocked(left)], [blocked(right)]]);
  assert.deepEqual(actions, []);
  tick(1);
  tick(1, 1);
  tick(1);
  assert.deepEqual(actions, [{ kind: 'key', code: 'KeyA', shift: false }]);
  assert.deepEqual(pulses.at(-1), ['right', right + '/out/Haptic']);
});

for (const group of [left, set]) {
  test(group + ' 打字和打开快捷设置始终使用同一动作集', (t) => {
    const { sets, actions, tick, b, view } = simulate(t, { candidateBar: group === left, swapSticks: false });
    tick();
    tick(1);
    tick();
    assert.deepEqual(actions, [{ kind: 'key', code: 'KeyA', shift: false }]);
    b(true);
    for (let i = 0; i < 7; i++) tick();
    b(false);
    tick(-1);
    assert.equal(view().quick?.index, 1);
    b(true);
    b(false);
    assert.equal(view().quick, null);
    assert.deepEqual(sets, [[blocked(group)]]);
  });
}

for (const swapSticks of [false, true]) {
  test((swapSticks ? '右' : '左') + '手打字中切换轮盘立即更新动作集，旧帧不清空选词，退出需先回中', (t) => {
    const single = [blocked(swapSticks ? right : left)];
    const menu = swapSticks ? [blocked(right), blocked(left)] : single;
    const dual = [blocked(set)];
    const candidates = Array.from('你泥尼拟妮逆', (text, i) => ({ text, index: i * 3 + 2 }));
    const { sets, actions, tick, b, tap, tilt, view } = simulate(
      t,
      { candidateBar: true, swapSticks },
      { text: '原文', composition: 'ni', candidates }
    );
    function toggle(toSingle: boolean, index: number) {
      b(true);
      for (let i = 0; i < 7; i++) tick();
      b(false);
      const previous = sets.at(-1);
      assert.deepEqual(previous, toSingle ? dual : menu);
      tick(1);
      tick();
      assert.equal(view().quick?.index, 5);
      assert.equal(view().quick?.performanceMode, false);
      assert.deepEqual(sets.at(-1), previous);
      tick(1);
      tick();
      assert.equal(view().quick?.index, 4);
      tap('right', 'low');
      assert.deepEqual(sets.at(-1), toSingle ? menu : dual);
      // SteamVR 在动作集切换后还可能送来上一帧的数据。
      tick(0, 0, previous);
      tick();
      assert.equal(view().quick?.candidateBar, toSingle);
      assert.equal(view().candidateBar, toSingle);
      assert.equal(view().selected, required(candidates[index], '候选词').text);
      b(true);
      b(false);
      assert.equal(view().quick, null);
      assert.deepEqual(sets.at(-1), toSingle ? single : dual);
      if (swapSticks) tick(0, 1);
      else tick(1);
      tick();
      assert.equal(view().text, '原文');
      assert.equal(view().composition, 'ni');
      assert.equal(view().selected, required(candidates[index], '候选词').text);
      assert.deepEqual(actions, []);
    }
    tick();
    assert.deepEqual(sets.at(-1), single);
    tap('left', 'high');
    toggle(false, 1);
    if (swapSticks) {
      tick(-1);
      tick();
    } else {
      tilt(4);
      tilt(null);
    }
    assert.equal(view().selected, required(candidates[4], '候选词').text);
    toggle(true, 4);
    tap('left', 'high');
    assert.equal(view().selected, required(candidates[5], '候选词').text);
    assert.deepEqual(actions, []);
    tap('right', 'trigger');
    assert.deepEqual(actions, [{ kind: 'select', index: required(candidates[5], '候选词').index }]);
  });
}

test('宿主不支持画布切换时保留原性能设置、动作集和草稿', (t) => {
  const { tick, b, tap, sets, actions, view } = simulate(t, { performanceMode: true }, { text: '未发送' });
  tick();
  b(true);
  for (let i = 0; i < 7; i++) tick();
  b(false);
  tick(1);
  tick();
  assert.equal(view().quick?.index, 5);
  tap('right', 'low');
  assert.equal(view().quick?.performanceMode, true);
  assert.match(view().quick?.note ?? '', /未生效/);
  b(true);
  b(false);
  assert.equal(view().quick, null);
  assert.equal(view().text, '未发送');
  assert.deepEqual(sets, [[blocked(set)]]);
  assert.deepEqual(actions, []);
});

test('从单轮盘启动后切回双轮盘，空闲副杆能立即恢复符号输入', (t) => {
  const { tick, b, tap, tilt, actions, view } = simulate(t, { candidateBar: true, swapSticks: false });
  tick();
  tilt(0);
  tilt(null);
  b(true);
  for (let i = 0; i < 7; i++) tick();
  b(false);
  tick(1);
  tick();
  tick(1);
  tick();
  tap('right', 'low');
  b(true);
  b(false);
  tick();
  assert.equal(view().auxMode, 'symbols');
  assert.deepEqual(actions, []);
  tilt(0);
  tilt(null);
  assert.deepEqual(actions, [{ kind: 'text', text: '，' }]);
});
