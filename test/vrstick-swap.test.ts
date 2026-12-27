import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PadKey } from '@konkon-lab/foxpanel-sdk';
import type { Hand, InputKeyboard } from '../ayano.vrstickt9/src/input.ts';
import { keyCode, keyboard as base, simulateHost, simulateInput, type Options } from './ime-fixture.ts';

const candidates = Array.from('一二三四五六七八', (text, i) => ({ text, index: i + 100 }));

function fixture(settings: Options = {}, state: InputKeyboard = base) {
  const simulation = simulateInput({ swapSticks: true, ...settings });
  const { flow } = simulation;
  flow.update(state);
  flow.left(0, 0, 0);
  return {
    ...simulation,
    tilt: (slot: number | null, time?: number) => flow.signal({ kind: 'tilt', slot }, time),
    key: (hand: Hand, key: PadKey, down = true, time?: number) =>
      flow.signal({ kind: 'key', hand, key, down }, time),
  };
}

test('交换后右杆回中输入，左杆按八方向选词，初始无需右杆先推一次', () => {
  const { flow, tilt, key, view, actions, pulses } = fixture();
  assert.equal(view().swapSticks, true);
  assert.match(view().hint, /右杆输入/);
  tilt(0, 10);
  tilt(2, 15);
  assert.equal(view().leftIndex, 2);
  tilt(null, 20);
  tilt(null, 21);
  assert.deepEqual(actions.splice(0), [{ kind: 'key', code: 'KeyM', shift: false }]);
  assert.deepEqual(pulses.splice(0), ['right']);
  flow.update({ ...base, candidates });
  assert.match(view().hint, /左杆选词/);
  assert.equal(view().rightIndex, 0);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const move = (r: number) => flow.left(r * Math.sin(a), r * Math.cos(a));
    const previous = view().rightIndex;
    move(0.59);
    assert.equal(view().rightIndex, previous);
    move(0.7);
    move(0.4);
    assert.equal(view().rightIndex, i);
    assert.equal(actions.length, 0);
    move(0.34);
    move(0);
    assert.equal(view().rightIndex, i);
    assert.deepEqual(actions, []);
    key('right', 'trigger');
    key('right', 'trigger', false);
    assert.deepEqual(actions.splice(0), [{ kind: 'select', index: 100 + i }]);
    assert.deepEqual(pulses.splice(0), previous === i ? ['right'] : ['left', 'right']);
  }
});

test('交换后取消、追踪中断和刷新候选都不会提交旧手势', () => {
  const { flow, tilt, key, actions, view } = fixture();
  tilt(2);
  key('right', 'high');
  key('right', 'high', false);
  flow.left(0, 0);
  tilt(4);
  tilt(null);
  assert.equal(actions.length, 0);
  tilt(2);
  tilt(null);
  assert.equal(keyCode(actions.pop()), 'KeyM');
  tilt(2);
  flow.binding(false);
  tilt(null);
  assert.match(view().hint, /左摇杆未绑定/);
  flow.binding(true);
  flow.update({ ...base, candidates });
  flow.left(1, 0);
  flow.left(0, 0);
  flow.left(1, 0);
  assert.equal(view().rightIndex, 2);
  flow.update({ ...base, candidates: candidates.map((item) => ({ ...item })) });
  assert.equal(view().rightIndex, 2);
  flow.left(0, 1);
  flow.left(0, 0);
  assert.equal(actions.length, 0);
  flow.left(0, 1);
  flow.left(0, 0);
  assert.deepEqual(actions, []);
  key('right', 'trigger');
  assert.deepEqual(actions, [{ kind: 'select', index: 100 }]);
});

test('交换只影响摇杆，扳机、A/B 和 X/Y 仍按原手柄触发', () => {
  const { flow, key, actions, pulses } = fixture();
  key('left', 'trigger', true, 1);
  assert.deepEqual(actions, []);
  key('left', 'trigger', false, 30);
  key('right', 'low');
  key('left', 'low');
  key('left', 'high');
  assert.deepEqual(actions.splice(0).map(keyCode), ['KeyJ', 'Backspace', 'ArrowLeft', 'ArrowRight']);
  flow.update({ ...base, candidates });
  key('right', 'trigger');
  assert.deepEqual(actions, [{ kind: 'select', index: 100 }]);
  assert.deepEqual(pulses, ['left', 'right']);
});

test('面键单独互换或与摇杆同时互换，X 退格、Y 取消、A/B 编辑或翻页', () => {
  for (const swapSticks of [false, true]) {
    const { key, tilt, view, actions, flow, pulses } = fixture({ swapSticks, swapButtons: true });
    assert.equal(view().swapButtons, true);
    const tap = (hand: Hand, k: PadKey) => {
      key(hand, k);
      key(hand, k, false);
    };
    key('left', 'low');
    key('left', 'low');
    key('left', 'low', false);
    tap('right', 'low');
    tap('right', 'high');
    assert.deepEqual(actions.splice(0).map(keyCode), ['Backspace', 'ArrowLeft', 'ArrowRight']);
    if (swapSticks) tilt(2);
    else flow.left(1, 0);
    assert.match(view().hint, /Y 取消/);
    tap('left', 'high');
    if (swapSticks) tilt(null);
    else flow.left(0, 0);
    assert.deepEqual(actions, []);
    flow.tick(performance.now() + 1400); // 等待取消提示消失。
    flow.update({ ...base, candidates: [...candidates, { text: '九', index: 108 }] });
    assert.match(view().hint, /右扳机确认.*A \/ B 翻页/);
    tap('right', 'high');
    assert.equal(view().page, 2);
    tap('right', 'low');
    assert.equal(view().page, 1);
    assert.deepEqual(pulses.splice(0), ['right', 'right']);
    if (swapSticks) flow.left(1, 0);
    else tilt(2);
    assert.equal(view().rightIndex, 2);
    assert.match(view().hint, /右扳机确认/);
    tap('left', 'high');
    if (swapSticks) flow.left(0, 0);
    else tilt(null);
    assert.equal(view().rightIndex, 0);
    assert.deepEqual(actions, []);
    assert.deepEqual(pulses.splice(0), [swapSticks ? 'left' : 'right']);
    tap('right', 'trigger');
    tap('left', 'trigger');
    assert.deepEqual(actions, [
      { kind: 'select', index: 100 },
      { kind: 'key', code: 'KeyJ', shift: false },
    ]);
    assert.deepEqual(pulses, ['right', 'left']);
  }
});

test('面键互换后数字补位由 A/B 输入 9/0，Y 能取消已就绪的双握发送', () => {
  const { key, flow, view, actions } = fixture(
    { swapButtons: true, initialMode: 'digits' },
    { ...base, text: '测试' }
  );
  assert.match(view().hint, /A 输入 9.*B 输入 0/);
  key('right', 'low');
  key('right', 'high');
  assert.equal(actions.length, 2, '交换面键后，B 按下立即补 0');
  key('right', 'high', false);
  assert.deepEqual(actions.splice(0), [
    { kind: 'text', text: '9' },
    { kind: 'text', text: '0' },
  ]);
  key('left', 'trigger', true, 0);
  assert.equal(view().mode, 'digits');
  key('left', 'trigger', false, 1);
  assert.equal(view().mode, 't9');
  key('left', 'grip', true, 1);
  key('right', 'grip', true, 2);
  flow.tick(1210);
  assert.match(view().hint, /Y 取消/);
  key('left', 'high', true, 1211);
  key('left', 'high', false, 1212);
  key('left', 'grip', false, 1212);
  key('right', 'grip', false, 1213);
  assert.deepEqual(actions, []);
});

test('模式长按阈值可调，交换后由右杆停留触发，左扳机返回', () => {
  for (const [modeMs, expected] of [
    [50, 350],
    [780, 780],
    [3000, 1200],
    [NaN, 650],
  ] as const) {
    const { flow, tilt, view, pulses, key } = fixture({ modeMs });
    tilt(7, 10);
    flow.tick(10 + expected - 1);
    assert.ok(!view().layerHint);
    assert.deepEqual(pulses, []);
    flow.tick(10 + expected);
    assert.ok(view().layerHint);
    assert.equal(view().mode, 't9');
    assert.deepEqual(pulses, ['right']);
    tilt(null, 10 + expected);
    assert.ok(!view().layerHint);
    assert.equal(view().mode, 'symbols2');
    key('left', 'trigger', true, 20 + expected);
    assert.equal(view().mode, 'symbols2');
    key('left', 'trigger', false, 50 + expected);
    assert.equal(view().mode, 't9');
    assert.equal(pulses.at(-1), 'left');
  }
});

test('双握发送时长限于 800–2400 ms，到达阈值后仍需松手', () => {
  for (const [sendMs, expected] of [
    [500, 800],
    [1500, 1500],
    [5000, 2400],
    [undefined, 1200],
  ] as const) {
    const { key, flow, view, actions, pulses } = fixture({ sendMs }, { ...base, text: '测试' });
    key('left', 'grip', true, 5);
    key('right', 'grip', true, 10);
    assert.ok(view().hint.includes(expected / 1000 + ' 秒'));
    flow.tick(10 + expected - 1);
    assert.deepEqual(pulses, []);
    flow.tick(10 + expected);
    assert.deepEqual(pulses, ['right']);
    assert.equal(actions.length, 0);
    key('right', 'grip', false, 11 + expected);
    key('left', 'grip', false, 12 + expected);
    assert.deepEqual(actions, [{ kind: 'send' }]);
  }
});

test('XR 入口读取互换开关，振动关闭或按设置强度落在实际操作的手上', (t) => {
  for (const [vibration, strength] of [
    [0, 0],
    [65, 0.65],
    [undefined, 0.3],
    [150, 1],
  ] as const) {
    const { frame, signal, hud, dispose, pulses, actions } = simulateHost(t, base, {
      swapSticks: true,
      swapButtons: true,
      vibration,
    });
    frame({
      session: 'tracking',
      controllers: { left: {}, right: {} },
      actions: { '/actions/vrstick/in/LeftStick': { left: { x: 0, y: 0, bound: true } } },
    });
    assert.equal(hud().swapSticks, true);
    assert.equal(hud().swapButtons, true);
    signal({ kind: 'tilt', slot: 2 });
    signal({ kind: 'tilt', slot: null });
    assert.equal(keyCode(actions[0]), 'KeyM');
    signal({ kind: 'key', hand: 'left', key: 'low', down: true });
    assert.equal(keyCode(actions[1]), 'Backspace');
    assert.deepEqual(pulses, strength ? [['right', '/actions/vrstick/out/Haptic', 0.023, strength]] : []);
    dispose();
  }
});
