import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Caller, CanvasOptions, PanelPageState, XrLayer } from '@konkon-lab/foxpanel-sdk';
import manifest from '../ayano.vrstickt9/component.json' with { type: 'json' };
import { isHudModel } from '../ayano.vrstickt9/src/display-guards.ts';
import { hudPlacement, compactLayout, HEAD_PIXEL, HAND_PIXEL } from '../ayano.vrstickt9/src/layout.ts';
import type { Config, HudRelay } from '../ayano.vrstickt9/src/types.ts';
import {
  controllers,
  createDepth,
  hudModel,
  latest,
  plane,
  quickModel,
  required,
  snapshot,
  type MenuMessage,
} from './xr-fixture.ts';

const caller: Caller = { component: manifest.id, where: 'canvas' };
const pose = (x: number) => ({ valid: true, mat: [1, 0, 0, x, 0, 1, 0, 1.6, 0, 0, 1, 0] });
interface Page {
  spec: CanvasOptions;
  requests: number;
  closed: number;
  notify(state: PanelPageState): void;
}
interface TestRelay {
  read(caller: Caller, ticket: number): unknown;
  drawn(caller: Caller, ticket: number): void;
}

function fixture(config: Partial<Config>) {
  const pages = new Map<string, Page>();
  const packets: HudRelay['state'][] = [];
  const layers: (readonly XrLayer[])[] = [];
  const messages: MenuMessage[] = [];
  const service = {
    closed: false,
    read(_caller: Caller, _ticket: number): unknown {
      assert.fail('缺少画布读取服务');
    },
    drawn(_caller: Caller, _ticket: number) {
      assert.fail('缺少画布绘制回执服务');
    },
  };
  const ctx = {
    id: manifest.id,
    bus: { send: (...v: MenuMessage) => messages.push(v) },
    relay: {
      serve(name: string, api: TestRelay) {
        assert.equal(name, 'vrstickt9-hud');
        assert.ok(manifest.provides[name] && manifest.requires[name].optional);
        Object.assign(service, api);
        return {
          publish: (v: HudRelay['state']) => packets.push(v),
          close: () => {
            service.closed = true;
          },
        };
      },
    },
    canvas: {
      open(name: string, spec: CanvasOptions) {
        const page: Page = {
          spec: { ...spec },
          requests: 0,
          closed: 0,
          notify() {
            assert.fail('未订阅画布状态');
          },
        };
        pages.set(name, page);
        return {
          state: 'loading',
          onState(fn: Page['notify']) {
            page.notify = fn;
          },
          repaint: () => ++page.requests,
          close: () => ++page.closed,
          setFrameRate(fps: number) {
            page.spec.fps = Math.min(spec.fps, fps);
          },
          resize(width: number, height: number) {
            Object.assign(page.spec, { width, height });
          },
        };
      },
    },
  };
  const depth = createDepth(ctx, { setLayers: (v) => layers.push(v) }, config);
  assert.ok(depth.update);
  const update = depth.update;
  const page = required(pages.get('panel.js')),
    sheet = required(pages.get('canvas.js'));
  const poses = { head: pose(0), left: pose(-0.3), right: pose(0.3) };
  const texture = { repaint: 1, shown: false, span: 1 };
  const head = { ...page.spec, ...texture };
  const menu = { ...sheet.spec, ...texture };
  const hand = { ...head, shown: true };
  const { frame } = snapshot(poses.head, {
    't9-head': head,
    'symbol-layer': menu,
    't9-left': hand,
    't9-right': hand,
  });
  frame.poses.standing = poses;
  frame.controllers = controllers();
  const vm = { ...hudModel(), text: '仅本组件可见', swapSticks: true, candidateBar: false };
  const step = () => depth.frame(frame, vm, 100);
  const find = (key: string) => latest(layers).find((l) => l.key === key);
  const layer = (key: string) => required(find(key), '缺少图层 ' + key);
  return {
    pages,
    page,
    sheet,
    service,
    packets,
    messages,
    layers,
    depth,
    update,
    poses,
    head,
    menu,
    vm,
    step,
    layer,
    find,
  };
}

test('普通模式默认 1000 × 800、60 FPS，性能模式同时缩小输入和快捷设置画布', () => {
  const option = required(manifest.config.list[0]?.dict.performanceMode);
  assert.equal(option.type, 'boolean');
  assert.equal(option.meta.default, false);
  assert.deepEqual([manifest.panel.width, manifest.panel.height, manifest.panel.fps], [1000, 800, 60]);
  for (const config of [{}, { performanceMode: false }, { performanceMode: true }]) {
    const { depth, pages, page, sheet } = fixture(config);
    assert.deepEqual([...pages.keys()], ['panel.js', 'canvas.js']);
    assert.deepEqual(
      page.spec,
      config.performanceMode
        ? { width: 800, height: 640, scale: 1, fps: 45 }
        : { width: 1000, height: 800, scale: 1, fps: 60 }
    );
    assert.deepEqual(
      sheet.spec,
      config.performanceMode
        ? { width: 750, height: 537, scale: 1, fps: 45 }
        : { width: 1000, height: 716, scale: 1, fps: 60 }
    );
    depth.dispose();
  }
});

test('普通、性能和原生面板的米制位置、轮盘和按键提示大小一致', () => {
  for (const size of [95, 135, 170])
    for (const offsetCm of [-6, 0, 6])
      for (const heightCm of [-20, -6, 8])
        for (const followHands of [false, true])
          for (const performanceMode of [false, true]) {
            const config = { size, offsetCm, heightCm, followHands, performanceMode };
            const a = hudPlacement(config),
              b = compactLayout(config);
            const near = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-8);
            const px = b.headMeters / b.pageWidth;
            near(a.scale * HEAD_PIXEL, b.scale * px);
            near((a.left + a.width / 2 - a.headWidth / 2) * HEAD_PIXEL, b.headOffset[0]);
            near((a.headHeight / 2 - a.top) * HEAD_PIXEL, b.headOffset[1] + (b.headHeight / 2 - b.top) * px);
            if (!followHands) continue;
            const handPixel = b.handMeters / (b.pageWidth / 2);
            for (const k of ['hands', 'singleHands'] as const) {
              const native = required(a[k]),
                compact = required(b[k]);
              near(native.left.scale * a.scale * HAND_PIXEL, compact.left.scale * b.scale * handPixel);
              near(
                b.handOffset[1] +
                  ((b.pageHeight + b.headHeight) / 2 - b.top - compact.left.y * b.scale) * handPixel,
                0
              );
            }
          }
});

test('关闭性能模式后两个画布均为 60 FPS，收到绘制和纹理回执后才接管', () => {
  const {
    depth,
    page,
    sheet,
    update,
    find,
    packets,
    vm,
    service,
    step,
    head,
    layer,
    layers,
    poses,
    messages,
  } = fixture({ performanceMode: false, followHands: true });
  assert.deepEqual(page.spec, { width: 1000, height: 800, scale: 1, fps: 60 });
  assert.equal(sheet.spec.fps, 60);
  update(vm);
  page.notify('ready');
  const { ticket } = latest(packets);
  assert.deepEqual(Object.keys(required(packets[0])), ['ticket', 'revision']);
  assert.equal(service.read({ ...caller, component: 'other' }, ticket), null);
  assert.equal(service.read({ ...caller, where: 'process' }, ticket), null);
  assert.equal(service.read(caller, ticket - 1), null);
  const published = service.read(caller, ticket);
  assert.ok(isHudModel(published));
  assert.equal(published.text, vm.text);
  service.drawn(caller, ticket - 1);
  step();
  assert.equal(page.requests, 0);
  assert.equal(layer('t9-head').shown, false);
  service.drawn(caller, ticket);
  head.repaint = 0;
  step();
  assert.equal(layer('t9-head').shown, false);
  head.repaint = 1;
  step();
  assert.equal(depth.compactVisible, false);
  head.shown = true;
  step();
  assert.equal(depth.compactVisible, true);
  assert.deepEqual(layer('t9-head').bounds, [0, 0, 1, 0.4]);
  assert.deepEqual(layer('t9-left').bounds, [0, 0.4, 0.5, 1]);
  assert.deepEqual(layer('t9-right').bounds, [0.5, 0.4, 1, 1]);
  const unit = ((135 * 11) / 1440) * 0.0005;
  assert.ok(Math.abs(layer('t9-left').meters - 500 * unit * 0.715) < 1e-9);
  assert.ok(Math.abs(layer('t9-head').meters - (1000 * unit) / 0.96) < 1e-9);
  const handX = () => {
    const m = plane(layer('t9-right')).mat;
    return required(m[3]) + required(m[1]) * 53 * unit * 0.715;
  };
  assert.ok(Math.abs(handX() - 0.3) < 1e-9);
  const count = layers.length;
  step();
  assert.equal(layers.length, count);
  poses.right.mat[3] = -0.45;
  step();
  assert.ok(Math.abs(handX() + 0.45) < 1e-9);
  vm.candidateBar = true;
  step();
  assert.equal(find('t9-left'), undefined);
  assert.equal(layer('t9-right').shown, true);
  assert.equal(JSON.stringify([packets, messages]).includes(vm.text), false);
  depth.dispose();
  assert.deepEqual(layers.at(-1), []);
  assert.equal(page.closed, 1);
  assert.equal(service.closed, true);
  assert.equal(service.read(caller, ticket), null);
});

test('菜单保持打开并保留选中行，切换两档时旧帧可过渡，动态画布不重建', () => {
  const { depth, page, sheet, update, packets, vm, service, step, head, layer, menu, messages } = fixture({
    performanceMode: true,
    followHands: true,
  });
  page.notify('ready');
  sheet.notify('ready');
  vm.quick = quickModel(5, true);
  update(vm);
  service.drawn(caller, latest(packets).ticket);
  step();
  const ticket = latest(messages)[1].ticket;
  depth.menuDrawn(ticket);
  menu.repaint = 2;
  step();
  menu.shown = true;
  step();
  head.shown = true;
  step();
  assert.equal(depth.compactVisible, true);
  const center = plane(layer('symbol-layer')).mat;
  for (const enabled of [false, true, false]) {
    assert.equal(depth.setPerformanceMode(enabled), true);
    vm.quick = quickModel(5, enabled);
    update(vm);
    assert.equal(step(), true, '旧尺寸的有效帧应留在屏幕上');
    assert.equal(depth.compactVisible, true);
    assert.equal(latest(messages)[1].ticket, ticket);
    assert.equal(latest(messages)[1].quick.performanceMode, enabled);
    assert.equal(latest(messages)[1].quick.index, 5);
    assert.equal(page.spec.fps, enabled ? 45 : 60);
    assert.equal(sheet.spec.fps, enabled ? 45 : 60);
    assert.equal(page.spec.width, enabled ? 800 : 1000);
    assert.equal(sheet.spec.width, enabled ? 750 : 1000);
    Object.assign(menu, sheet.spec, { repaint: sheet.requests });
    Object.assign(head, page.spec, { repaint: page.requests });
    assert.equal(step(), true);
    assert.equal(depth.compactVisible, true);
    assert.deepEqual(plane(layer('symbol-layer')).mat, center);
    assert.equal(page.closed + sheet.closed, 0);
  }
  depth.dispose();
});

for (const performanceMode of [false, true])
  test('快捷设置、重连、回退和关闭，性能模式 ' + performanceMode, () => {
    const {
      depth,
      page,
      sheet,
      update,
      find,
      packets,
      vm,
      service,
      step,
      head,
      layer,
      layers,
      menu,
      messages,
    } = fixture({ performanceMode });
    page.notify('ready');
    sheet.notify('ready');
    update(vm);
    service.drawn(caller, latest(packets).ticket);
    step();
    head.shown = true;
    step();
    vm.quick = quickModel(1);
    step();
    depth.menuDrawn(latest(messages)[1].ticket);
    menu.repaint = 2;
    step();
    menu.shown = true;
    assert.equal(step(), true);
    assert.ok(required(layer('symbol-layer').sort) > required(layer('t9-head').sort));
    step(); // 输入层在空间菜单完成接管后重新获得 shown 回执
    assert.equal(depth.compactVisible, true);
    head.width = 0;
    step();
    assert.equal(page.requests, 2);
    assert.equal(depth.compactVisible, false);
    head.width = page.spec.width;
    head.repaint = 2;
    step();
    step();
    assert.equal(depth.compactVisible, true);
    page.notify('gone');
    assert.equal(depth.compactVisible, false);
    assert.equal(find('t9-head'), undefined);
    assert.equal(step(), true);
    assert.equal(layer('symbol-layer').shown, true);
    depth.dispose();
    assert.deepEqual(layers.at(-1), []);
    assert.equal(page.closed, 1);
    assert.equal(sheet.closed, 1);
  });
