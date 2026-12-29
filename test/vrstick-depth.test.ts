import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CanvasOptions, PanelPageState, XrLayer } from '@konkon-lab/foxpanel-sdk';
import type { LayerHint } from '../ayano.vrstickt9/src/input.ts';
import type { Config } from '../ayano.vrstickt9/src/types.ts';
import {
  controllers,
  createDepth,
  hudModel,
  latest,
  plane,
  position,
  quickModel,
  required,
  snapshot,
  type MenuMessage,
} from './xr-fixture.ts';

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const hint = (wheel: LayerHint['wheel'] = 'entry', target: LayerHint['target'] = 'symbols2'): LayerHint => ({
  wheel,
  target,
  slot: 7,
});
const near = (a: number | undefined, b: number) => assert.ok(Math.abs(required(a) - b) < 1e-9, a + ' ≠ ' + b);
const length = (a: readonly number[]) => Math.hypot(...a);

function fixture(config: Partial<Config> = {}) {
  const calls: (readonly XrLayer[])[] = [];
  const opened: [string, CanvasOptions][] = [];
  let notify: (value: PanelPageState) => void = () => assert.fail('未订阅画布状态');
  let closed = 0,
    request = 0;
  const canvas = {
    open(...args: [string, CanvasOptions]) {
      opened.push(args);
      return {
        onState(fn: typeof notify) {
          notify = fn;
        },
        repaint() {
          return ++request;
        },
        close() {
          closed++;
        },
      };
    },
  };
  const handle = {
    setLayers(layers: readonly XrLayer[]) {
      calls.push(layers);
    },
  };
  const messages: MenuMessage[] = [];
  const depth = createDepth(
    { canvas, bus: { send: (...args: MenuMessage) => messages.push(args) } },
    handle,
    { followHands: false, ...config }
  );
  const state = { width: 1000, height: 716, shown: false, repaint: 1, span: 1 };
  const layer = () => required(latest(calls)[0]);
  const { frame, standing } = snapshot({ valid: true, mat: identity }, { [layer().key]: state });
  const vm = hudModel();
  vm.layerHint = hint();
  vm.swapSticks = vm.candidateBar = false;
  return {
    depth,
    calls,
    opened,
    notify,
    handle,
    frame,
    standing,
    vm,
    state,
    messages,
    layer,
    closed: () => closed,
    repaints: () => request,
    step: (now: number) => depth.frame(frame, vm, now),
  };
}

test('数字、中英文气泡在同一张纹理中各占一个方块，避开右侧菜单', () => {
  const { layer, notify, step, state, vm, depth } = fixture();
  notify('ready');
  state.shown = true;
  for (const [i, target] of (['digits', 'english', 'chinese'] as const).entries()) {
    vm.layerHint = hint('entry', target);
    step(i);
    assert.ok(layer().shown);
    assert.deepEqual(layer().bounds, [0, (i + 2) * 140 / 716, 0.14, (i + 3) * 140 / 716]);
  }
  depth.dispose();
});

test('独立画布按纹理回执和实际显隐接管提示，第一层在上、第二层在下', () => {
  const { opened, layer, notify, step, state, vm, calls, depth, closed } = fixture();
  assert.deepEqual(opened, [['canvas.js', { width: 1000, height: 716, scale: 1, fps: 60 }]]);
  assert.deepEqual(layer().source, { canvas: 'canvas.js' });
  assert.equal(layer().standby, true);
  assert.equal(layer().shown, false);
  assert.equal(step(0), false);
  notify('ready');
  state.repaint = 0;
  assert.equal(step(1), false);
  state.repaint = 1;
  state.height = 192;
  assert.equal(step(2), false);
  assert.equal(layer().shown, false);
  state.height = 716;
  assert.equal(step(3), false);
  assert.equal(layer().shown, true);
  assert.ok(required(layer().sort) > 20);
  assert.deepEqual(layer().bounds, [0, 140 / 716, 0.14, 280 / 716]);
  state.shown = true;
  assert.equal(step(4), true);
  vm.layerHint = hint('entry', 'symbols');
  assert.equal(step(5), false);
  assert.deepEqual(layer().bounds, [0, 0, 0.14, 140 / 716]);
  assert.equal(step(6), true);
  vm.layerHint = null;
  assert.equal(step(7), false);
  assert.equal(layer().shown, false);
  const count = calls.length;
  depth.hide();
  assert.equal(calls.length, count);
  depth.dispose();
  depth.dispose();
  assert.deepEqual(calls.at(-1), []);
  assert.equal(closed(), 1);
  assert.equal(step(9), false);
});

test('双轮和单轮在不同缩放、偏移下对齐轮心，长按全程保持前浮 32 毫米', () => {
  for (const [wheel, swapSticks, candidateBar, x] of [
    ['entry', false, false, 204],
    ['entry', true, false, 596],
    ['choices', false, false, 596],
    ['choices', true, false, 204],
    ['entry', false, true, 400],
    ['entry', true, true, 400],
  ] as const)
    for (const config of [
      {},
      { size: 95, offsetCm: -6, heightCm: -20 },
      { size: 170, offsetCm: 6, heightCm: 8 },
    ]) {
      const { layer, notify, step, vm, state, calls } = fixture(config);
      Object.assign(vm, { layerHint: hint(wheel), swapSticks, candidateBar });
      notify('ready');
      step(0);
      state.shown = true;
      // 用旧版的米制位置作基准，不能让测试和新纹理一起偏移。
      const unit = (((config.size ?? 135) * 11) / 1440) * 0.0005;
      const dx = (config.offsetCm ?? 0) / 100 + (x - 400) * unit;
      const dy = ((config.heightCm ?? -6) + 6) / 100 - (candidateBar ? 427 - 60 : 438 - 60) * unit;
      const d = Math.hypot(0.06, 0.74);
      const target = [dx, -0.06 + (dy * 0.74) / d, -0.74 - (dy * 0.06) / d];
      const distance = length(target);
      const before = calls.length;
      for (const t of [10, 120, 230, 430, 2500]) {
        assert.equal(step(t), true);
        const { meters } = layer(),
          place = plane(layer());
        assert.equal(place.space, 'standing');
        near(meters, 112 * unit * (candidateBar ? 0.85 / 0.9 : 1));
        const center = position(layer());
        near(distance - length(center), 0.032);
        center.forEach((v, i) => near(v / length(center), required(target[i]) / distance));
        assert.equal(calls.length, before, '长按不触发额外的 XR 图层更新');
      }
    }
});

test('在原始追踪空间跟随头显的平移和转向，使用与宿主相同的竖直方向', () => {
  const { step, frame, notify, layer, state } = fixture();
  notify('ready');
  step(0);
  state.shown = true;
  step(10);
  const [x, y, z] = position(layer());
  // 绕竖轴转 90°，头显位于 (3,1.6,-2)。
  frame.poses = {
    raw: {
      ...required(frame.poses.standing),
      head: { valid: true, mat: [0, 0, 1, 3, 0, 1, 0, 1.6, -1, 0, 0, -2] },
    },
  };
  assert.equal(step(10), true);
  const { space, mat } = plane(layer());
  assert.equal(space, 'raw');
  near(mat[3], 3 + z);
  near(mat[7], 1.6 + y);
  near(mat[11], -2 - x);
  near(mat[0], 0);
  near(mat[4], 0);
  near(mat[8], -1);
  near(mat[6], 0.06 / Math.hypot(0.06, 0.74));
});

test('快捷设置水平居中，高度独立于键盘偏移和手柄移动', () => {
  for (const followHands of [false, true])
    for (const size of [95, 135, 170])
      for (const menuHeightCm of [-10, 0, 4, 12]) {
        const { depth, notify, step, frame, standing, vm, state, layer, messages } = fixture({
          size,
          followHands,
          heightCm: -20,
          offsetCm: 6,
          menuHeightCm,
        });
        assert.equal(Reflect.has(depth, 'pointer'), false);
        notify('ready');
        vm.quick = quickModel(5);
        step(0);
        depth.menuDrawn(latest(messages)[1].ticket);
        state.repaint = 2;
        step(1);
        state.shown = true;
        for (let i = 0; i < 90; i++) {
          const angle = i / 23,
            c = Math.cos(angle),
            s = Math.sin(angle);
          standing.head.mat = [c, 0, s, 0.4, 0, 1, 0, 1.5, -s, 0, c, -0.25];
          const noRay = (index: number) => ({
            index,
            model: 'Quest',
            get tip(): never {
              throw Error('unexpected ray test');
            },
          });
          frame.controllers = { left: noRay(1), right: noRay(2) };
          standing.left = { valid: true, mat: [1, 0, 0, c, 0, 1, 0, s, 0, 0, 1, 0] };
          assert.equal(step(2 + i), true);
          const [x, y, z] = position(layer());
          near(x, 0.4 - s * 0.74 * 0.945);
          near(y, 1.5 + menuHeightCm / 100);
          near(z, -0.25 - c * 0.74 * 0.945);
        }
        assert.equal(messages.length, 1);
        depth.dispose();
      }
});

test('菜单、跟踪或纹理异常时恢复平面提示，再次显示保持原深度', () => {
  const { step, notify, frame, layer, state, vm } = fixture();
  notify('ready');
  step(0);
  state.shown = true;
  const first = plane(layer()).mat;
  for (const change of [
    { dashboard: true },
    { session: 'off' },
    { poses: {} },
    { poses: { raw: { head: { valid: false, mat: identity } } } },
    { poses: { standing: { head: { valid: true, mat: identity.map(() => NaN) } } } },
    { layers: {} },
  ]) {
    const saved = { ...frame };
    step(0);
    step(250);
    Object.assign(frame, change);
    assert.equal(step(300), false);
    assert.equal(layer().shown, false);
    Object.assign(frame, saved, { dashboard: false });
    assert.equal(step(310), false);
    assert.deepEqual(plane(layer()).mat, first);
  }
  vm.quick = quickModel(0);
  assert.equal(step(400), false);
  assert.equal(layer().shown, false);
});

test('SteamVR 重连后静态画布仅重画一次，收到新纹理才恢复空间气泡', () => {
  const { notify, step, state, layer } = fixture();
  notify('ready');
  step(0);
  state.shown = true;
  assert.equal(step(10), true);
  Object.assign(state, { width: 0, height: 0, repaint: 0, shown: false });
  step(20);
  step(30);
  assert.equal(layer().shown, false);
  Object.assign(state, { width: 1000, height: 716, repaint: 1 });
  assert.equal(step(40), false);
  assert.equal(layer().shown, false);
  state.repaint = 2;
  assert.equal(step(50), false);
  assert.equal(layer().shown, true);
  state.shown = true;
  assert.equal(step(60), true);
});

test('允许非整数 DPI 的纹理宽高各偏差 4 像素，但拒绝超出范围的纹理', () => {
  const { notify, state, step, layer } = fixture();
  notify('ready');
  for (const [width, height, valid] of [
    [996, 720, true],
    [1004, 712, true],
    [1005, 716, false],
    [995, 716, false],
    [1000, 711, false],
    [1000, 721, false],
  ]) {
    Object.assign(state, { width, height });
    step(10);
    assert.equal(layer().shown, valid);
  }
});

test('首次画布回执前断线，追踪恢复一秒后限频补画一次，等新回执后再接管', () => {
  const { notify, state, frame, repaints, step, layer } = fixture();
  notify('ready');
  state.repaint = 0;
  step(0);
  frame.session = 'off';
  step(2000);
  frame.session = 'tracking';
  step(5000);
  step(5999);
  assert.equal(repaints(), 1);
  step(6000);
  assert.equal(repaints(), 2);
  state.repaint = 1;
  step(7000);
  step(12000);
  assert.equal(repaints(), 2);
  assert.equal(layer().shown, false);
  state.repaint = 2;
  assert.equal(step(12001), false);
  assert.equal(layer().shown, true);
  state.shown = true;
  assert.equal(step(12002), true);
});

test('缺少画布或图层接口、打开失败、页面被回收、渲染失败时不中断输入', () => {
  for (const [ctx, handle] of [
    [{}, {}],
    [
      {
        canvas: {
          open() {
            throw Error('unavailable');
          },
        },
      },
      { setLayers() {} },
    ],
  ] as const) {
    const depth = createDepth(ctx, handle);
    assert.equal(
      depth.frame(
        snapshot({ valid: true, mat: identity }, {}).frame,
        { ...hudModel(), layerHint: hint() },
        1
      ),
      false
    );
    depth.dispose();
  }
  for (const error of ['failed', 'gone', 'setLayers'] as const) {
    const { notify, step, depth, handle, closed } = fixture();
    notify('ready');
    if (error === 'setLayers')
      handle.setLayers = () => {
        throw Error('XR unavailable');
      };
    else notify(error);
    assert.equal(step(1), false);
    depth.dispose();
    assert.equal(closed(), 1);
  }
});

test('空间页晚于菜单加载时补发画面并丢弃迟到的确认', () => {
  const { vm, depth, notify, step, messages, repaints } = fixture();
  notify('ready');
  vm.quick = quickModel(0);
  vm.layerHint = null;
  for (const t of [0, 10, 500, 699, 700, 2000]) assert.equal(step(t), false);
  assert.equal(messages.length, 2);
  const ids = messages.map(([, body]) => body.ticket);
  depth.menuDrawn(ids[0]);
  assert.equal(repaints(), 1);
  depth.menuDrawn(ids[1]);
  assert.equal(repaints(), 2);
});

test('菜单独立显示在视线中央，确认首帧后才接管', () => {
  for (const config of [
    {},
    { followHands: true },
    { size: 95, heightCm: 8, offsetCm: -6 },
    { size: 170, heightCm: -20, offsetCm: 6 },
  ]) {
    const { depth, vm, step, state, layer, notify, messages, repaints } = fixture(config);
    notify('ready');
    Object.assign(vm, {
      layerHint: null,
      quick: quickModel(2),
      text: '本地草稿',
      composition: 'ni',
      dark: true,
      swapButtons: false,
    });
    assert.equal(step(0), false);
    assert.equal(layer().shown, false);
    const [channel, data] = latest(messages);
    assert.equal(channel, 'ayano.vrstickt9/menu');
    assert.deepEqual(Object.keys(data).sort(), ['dark', 'quick', 'swapButtons', 'ticket']);
    depth.menuDrawn(data.ticket - 1);
    assert.equal(repaints(), 1);
    depth.menuDrawn(data.ticket);
    assert.equal(repaints(), 2);
    assert.equal(step(1), false);
    assert.equal(layer().shown, false);
    state.repaint = 2;
    assert.equal(step(2), false);
    assert.equal(layer().shown, true);
    assert.deepEqual(layer().bounds, [0.2, 0, 1, 1]);
    state.shown = true;
    assert.equal(step(3), true);
    const { meters } = layer(),
      place = plane(layer());
    near(meters, (((config.size ?? 135) * 11) / 1440) * 800 * 0.0005 * 0.945);
    const normal = [place.mat[2], place.mat[6], place.mat[10]];
    near(
      -position(layer()).reduce((v, n, i) => v + n * required(normal[i]), 0),
      Math.hypot(0.74 * 0.945, 0.04)
    );
    near(place.mat[3], 0);
    near(place.mat[7], 0.04);
    vm.quick = quickModel(1);
    assert.equal(step(4), true);
    assert.equal(latest(messages)[1].ticket, data.ticket);
    vm.quick = null;
    assert.equal(step(5), false);
    assert.equal(layer().shown, false);
    vm.quick = quickModel(0);
    assert.equal(step(6), false);
    assert.notEqual(latest(messages)[1].ticket, data.ticket);
    depth.menuDrawn(data.ticket);
    assert.equal(step(7), false);
    assert.equal(layer().shown, false);
  }
});

test('轮心空间气泡在换手、交叉和转腕时贴合实体手柄，丢失追踪时隐藏', () => {
  for (const swapSticks of [false, true])
    for (const wheel of ['entry', 'choices'] as const) {
      const config = { followHands: true, offsetCm: 5, heightCm: -18, size: 160 };
      const { frame, step, notify, vm, state, layer } = fixture(config);
      const hand = (wheel === 'entry') !== swapSticks ? 'left' : 'right';
      const poses = required(frame.poses.standing);
      frame.controllers = controllers();
      const controller = { valid: true, mat: [0, -1, 0, 0.21, 1, 0, 0, -0.3, 0, 0, 1, -0.44] };
      frame.poses.standing = { ...poses, [hand]: controller };
      Object.assign(vm, { swapSticks, layerHint: hint(wheel) });
      notify('ready');
      step(0);
      state.shown = true;
      for (const [t, x] of [
        [5, 0.21],
        [115, 0],
        [225, -0.2],
        [2400, 0.15],
      ] as const) {
        controller.mat[3] = x;
        assert.equal(step(t), true);
        const { meters } = layer(),
          place = plane(layer()),
          p = position(layer());
        const center = [x - 0.085, -0.3, -0.475];
        near(meters, (((112 * config.size * 11) / 1440) * 0.825 * 0.312) / 720);
        for (let i = 0; i < 3; i++) {
          near(p[i], required(center[i]) * (1 - 0.032 / length(center)));
          near(place.mat[4 * i + 2], -required(center[i]) / length(center));
        }
      }
      controller.valid = false;
      assert.equal(step(2410), false);
      assert.equal(layer().shown, false);
      controller.valid = true;
      assert.equal(step(2420), false);
      assert.equal(layer().shown, true);
      Reflect.deleteProperty(frame.controllers, hand);
      assert.equal(step(2430), false);
      assert.equal(layer().shown, false);
    }
});
