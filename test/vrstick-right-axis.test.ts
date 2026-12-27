import test from 'node:test';
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import {
  createInput,
  type Hand,
  type HudModel,
  type InputAction,
  type InputOptions,
} from '../ayano.vrstickt9/src/input.ts';
import { base, mountAxes, required, type Key, type Samples } from './axis-fixture.ts';

const keyAction = (code: string) => ({ kind: 'key', code, shift: false });

function input(options: Partial<InputOptions> = {}) {
  let hud: HudModel | undefined;
  const actions: InputAction[] = [];
  const flow = createInput({
    swapSticks: true,
    ...options,
    draw(vm) {
      hud = vm;
    },
    act(a) {
      actions.push(a);
    },
  });
  flow.update(base);
  flow.left(0, 0, 0);
  flow.right(0, 0, 0);
  return {
    flow,
    actions,
    view: () => required(hud, 'draw'),
    key: (hand: Hand, key: Key, down: boolean, time: number) =>
      flow.signal({ kind: 'key', hand, key, down }, time),
  };
}

test('右杆内圈八方向停满 110 ms 再回中，只输入一次 5', () => {
  for (const [i, r] of [0.22, 0.23, 0.599, 0.54, 0.26, 0.47, 0.52, 0.36].entries()) {
    const { flow, actions, view } = input();
    const angle = (i * Math.PI) / 4;
    const push = (t: number) => flow.right(r * Math.sin(angle), r * Math.cos(angle), t);
    push(10);
    push(119);
    assert.equal(view().leftIndex, null);
    assert.equal(view().innerPending, true);
    flow.right(0, 0, 120);
    assert.equal(view().innerPending, false);
    assert.deepEqual(actions, []);
    push(200);
    push(310);
    assert.equal(view().leftIndex, 8);
    assert.equal(view().innerPending, false);
    push(500);
    assert.deepEqual(actions, []);
    flow.right(0, 0, 510);
    flow.right(0, 0, 520);
    assert.deepEqual(actions, [keyAction('KeyJ')]);
  }
});

test('右杆小幅漂移无输入，外圈慢回中经过内圈仍保留外圈键', () => {
  const { flow, actions, view } = input();
  flow.right(0.2, 0, 10);
  flow.right(0.2, 0, 300);
  assert.equal(view().innerPending, false);
  flow.right(0, 0, 310);
  assert.deepEqual(actions, []);
  flow.right(0.6, 0, 400);
  assert.equal(view().leftIndex, 2);
  flow.right(1, 0, 410);
  flow.right(0.54, 0, 420);
  flow.right(0.23, 0, 720);
  assert.equal(view().leftIndex, 2);
  assert.deepEqual(actions, []);
  flow.right(0.2, 0, 730);
  assert.deepEqual(actions, []);
  flow.right(0.17, 0, 740);
  assert.deepEqual(actions, [keyAction('KeyM')]);
});

test('两手的 5 键范围独立可调，内界 18–40%，外界 47–75%，低于 18% 才回中', () => {
  for (const swapSticks of [false, true]) {
    const min = swapSticks ? 0.22 : 0.26,
      max = swapSticks ? 0.6 : 0.47;
    for (const [lo, hi, inner, outer] of [
      [undefined, undefined, min, max],
      [NaN, Infinity, min, max],
      [5, 20, 0.18, 0.47],
      [31, 53, 0.31, 0.53],
      [35, 71, 0.35, 0.71],
      [60, 99, 0.4, 0.75],
    ] as const) {
      const { flow, actions, view } = input({
        swapSticks,
        leftInnerPct: swapSticks ? 37 : lo,
        leftOuterPct: swapSticks ? 63 : hi,
        rightInnerPct: swapSticks ? lo : 28,
        rightOuterPct: swapSticks ? hi : 68,
      });
      const move = swapSticks ? flow.right : flow.left;
      move(0, inner - 0.001, 10);
      move(0, inner - 0.001, 120);
      assert.equal(view().innerPending, false);
      assert.equal(view().leftIndex, null);
      move(0, inner, 130);
      move(0, inner, 240);
      assert.equal(view().leftIndex, 8);
      move(0, 0.18, 250);
      assert.deepEqual(actions, []);
      move(0, 0.179, 260);
      move(0, outer - 0.001, 270);
      move(0, outer - 0.001, 380);
      assert.equal(view().leftIndex, 8);
      move(0, 0, 390);
      move(0, outer, 400);
      assert.equal(view().leftIndex, 0);
      move(0, 0, 410);
      assert.deepEqual(actions, [keyAction('KeyJ'), keyAction('KeyJ'), keyAction('KeyA')]);
    }
  }
});

test('选词左杆 60% 选中，低于 35% 才重新接受手势，回中不提交', () => {
  const { flow, actions, view, key } = input({ swapSticks: true, leftInnerPct: 18, leftOuterPct: 47 });
  flow.update({
    ...base,
    candidates: [
      { text: '你', index: 33 },
      { text: '米', index: 40 },
      { text: '呢', index: 47 },
    ],
  });
  flow.left(0.54, 0, 10);
  flow.left(0.59, 0, 120);
  assert.equal(view().rightIndex, 0);
  flow.left(0.6, 0, 130);
  assert.equal(view().rightIndex, 2);
  flow.left(0.35, 0, 140);
  flow.left(0.34, 0, 150);
  assert.equal(view().rightIndex, 2);
  assert.deepEqual(actions, []);
  key('right', 'trigger', true, 160);
  key('right', 'trigger', false, 161);
  assert.deepEqual(actions.splice(0), [{ kind: 'select', index: 47 }]);
  flow.left(0.7, 0.7, 170);
  key('right', 'trigger', true, 180);
  key('right', 'trigger', false, 181);
  flow.left(0, 0.35, 190);
  flow.left(0, 0.8, 200);
  key('right', 'trigger', true, 210);
  key('right', 'trigger', false, 211);
  assert.deepEqual(actions.splice(0), [{ kind: 'select', index: 40 }]);
  flow.left(0, 0.34, 220);
  flow.left(0, 0.8, 230);
  assert.equal(view().rightIndex, 0);
  key('right', 'trigger', true, 240);
  assert.deepEqual(actions, [{ kind: 'select', index: 33 }]);
});

test('右杆选词时仍走原生方向，左杆输入保留 26% 和 47% 两道阈值', () => {
  const { flow, actions, view, key } = input({ swapSticks: false, rightOuterPct: 75 });
  flow.left(0.23, 0, 10);
  flow.left(0.23, 0, 130);
  flow.left(0, 0, 140);
  assert.deepEqual(actions, []);
  flow.left(0.26, 0, 150);
  flow.left(0.26, 0, 260);
  flow.left(0, 0, 270);
  flow.left(0.47, 0, 280);
  flow.left(0, 0, 290);
  assert.deepEqual(actions.splice(0), [keyAction('KeyJ'), keyAction('KeyM')]);
  flow.update({
    ...base,
    candidates: [
      { text: '你', index: 33 },
      { text: '米', index: 47 },
    ],
  });
  flow.right(0, 0.54, 300);
  flow.right(0, 0.54, 420);
  flow.right(0, 0, 430);
  assert.deepEqual(actions, []);
  assert.equal(view().rightIndex, 0);
  flow.signal({ kind: 'tilt', slot: 1 }, 440);
  assert.equal(view().rightIndex, 1);
  flow.signal({ kind: 'tilt', slot: null }, 450);
  assert.equal(view().rightIndex, 1);
  assert.deepEqual(actions, []);
  key('right', 'trigger', true, 460);
  assert.deepEqual(actions, [{ kind: 'select', index: 47 }]);
});

test('右杆外圈、内圈待定与内圈已选时按 B 均需先回中才能重新输入', () => {
  for (const [r, elapsed] of [
    [1, 10],
    [0.36, 50],
    [0.36, 110],
  ] as const) {
    const { flow, actions, key, view } = input();
    flow.right(r, 0, 10);
    flow.right(r, 0, 10 + elapsed);
    key('right', 'high', true, 130);
    assert.equal(view().leftIndex, null);
    assert.deepEqual(view().heldKeys, ['right-high']);
    key('right', 'high', false, 140);
    flow.left(0, 0, 150);
    flow.right(r, 0, 150);
    flow.right(r, 0, 300);
    flow.right(0, 0, 310);
    assert.deepEqual(actions, [], JSON.stringify({ r, elapsed }));
    assert.deepEqual(view().heldKeys, []);
    flow.right(0, 1, 320);
    flow.right(0, 0, 330);
    assert.deepEqual(actions, [keyAction('KeyA')]);
  }
});

test('交换后左扳机仍输入 5，右扳机空格或确认候选，左杆仍可选词', () => {
  const { flow, actions, key, view } = input();
  key('left', 'trigger', true, 10);
  key('left', 'trigger', false, 11);
  key('right', 'trigger', true, 20);
  key('right', 'trigger', false, 21);
  flow.update({
    ...base,
    candidates: [
      { text: '你', index: 31 },
      { text: '米', index: 47 },
    ],
  });
  key('right', 'trigger', true, 30);
  key('right', 'trigger', false, 31);
  flow.left(0.7, 0.7, 40);
  assert.equal(view().rightIndex, 1);
  key('right', 'trigger', true, 45);
  key('right', 'trigger', false, 46);
  flow.left(0, 0, 50);
  assert.deepEqual(actions, [
    keyAction('KeyJ'),
    { kind: 'text', text: ' ' },
    { kind: 'select', index: 31 },
    { kind: 'select', index: 47 },
  ]);
});

function xr(t: TestContext) {
  const host = mountAxes({ swapSticks: true });
  t.after(host.stop);
  function push(x: number, y: number, bound: boolean | null = true) {
    const axes: Samples = { '/actions/vrstick/in/LeftStick': { left: { x: 0, y: 0, bound: true } } };
    if (bound !== null) axes['/actions/vrstick/in/RightStick'] = { right: { x, y, bound } };
    host.tracking(axes);
  }
  return { ...host, push };
}

test('XR 右轴已绑定时忽略原生 tilt，提前回中和迟到的 tilt 均不会重打', (t) => {
  const { push, tilt, actions, view } = xr(t);
  push(0, 0);
  push(1, 0);
  tilt(0);
  tilt(null);
  assert.equal(view().leftIndex, 2);
  assert.deepEqual(actions, []);
  push(0, 0);
  tilt(2);
  tilt(null);
  assert.deepEqual(actions, [keyAction('KeyM')]);
});

test('XR 右轴未绑定或动作缺失时，仍可使用原生 tilt 打字', (t) => {
  for (const bound of [false, null]) {
    const { push, tilt, actions, view } = xr(t);
    push(0, 0, bound);
    push(1, 0, bound);
    push(0, 0, bound);
    assert.equal(view().rightDeclared, bound !== null);
    assert.equal(view().rightAnalog, false);
    assert.deepEqual(actions, []);
    tilt(0);
    tilt(null);
    assert.deepEqual(actions, [keyAction('KeyA')]);
  }
});

test('XR 从旧清单切换到右轴，先回中再选键，忽略滞后的方向信号', (t) => {
  const { push, tilt, actions, view } = xr(t);
  push(0, 0, null);
  tilt(2);
  assert.equal(view().rightDeclared, false);
  push(0.35, 0, true);
  assert.equal(view().rightDeclared, true);
  assert.equal(view().rightAnalog, true);
  tilt(null);
  push(0, 0, true);
  assert.deepEqual(actions, []);
  push(1, 0);
  push(0, 0);
  assert.deepEqual(actions, [keyAction('KeyM')]);
});

test('XR 断联清除物理按键与待提交右杆，重连先回中再接受新手势', (t) => {
  const { push, signal, event, actions, view, draws } = xr(t);
  push(0, 0);
  signal({ kind: 'key', hand: 'right', key: 'low', down: true });
  assert.deepEqual(view().heldKeys, ['right-low']);
  assert.deepEqual(actions.splice(0), [keyAction('Backspace')]);
  push(1, 0);
  assert.equal(view().leftIndex, 2);
  const before = draws();
  event({ kind: 'disconnected' });
  assert.equal(draws() - before, 1, '断联只刷新一次输入状态');
  assert.equal(view().leftIndex, null);
  assert.deepEqual(view().heldKeys, []);
  push(1, 0);
  push(0, 0);
  assert.deepEqual(actions, []);
  push(0, 1);
  push(0, 0);
  assert.deepEqual(actions, [keyAction('KeyA')]);
});
