import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isHudModel, isQuickModel } from '../ayano.vrstickt9/src/display-guards.ts';
import { isRecord, readConfig } from '../ayano.vrstickt9/src/types.ts';
import type { Clock } from '../ayano.vrstickt9/src/clock.ts';

// 从发布入口走一次宿主交互，捕获编译与运行时契约的差异。
const built: unknown = await import(new URL('../ayano.vrstickt9/main.js', import.meta.url).href);
function entry(v: unknown): v is { start(ctx: object, clock: Clock): void } {
  return isRecord(v) && typeof v['start'] === 'function';
}

const t9 = { id: 'local.primary', schema: 't9_pinyin', layoutName: 't9-keys' };
const alt = { ...t9, id: 'local.alternate' };
const base = { text: '文', status: 'ready', pack: alt, packs: [t9, alt], lang: alt.id, candidates: [], settings: {} };
const id = 'ayano.vrstickt9';

function simulator(packs: unknown) {
  const actions: unknown[] = [];
  const bus = new Map<string, (value: unknown) => void>();
  let panel: unknown, dispose: (() => void) | undefined;
  let tick: ((frame: unknown) => void) | undefined;
  let refresh: (() => void) | undefined;
  const keyboard = {
    state: { ...base, packs },
    watch(fn: () => void) { refresh = fn; },
    tell(method: unknown, action: unknown) {
      assert.equal(method, 'act');
      actions.push(action);
    },
  };
  const panels = { state: { connected: true, pad: id }, watch() {} };
  const clock = {
    time: 100,
    now() { return this.time; },
    repeat(): never { throw Error('此测试不应启动语音输入'); },
  };
  const handle = {
    onFrame(fn: (frame: unknown) => void) { tick = fn; },
    onEvent() {}, setActionSets() {}, pulse() {}, release() {},
  };
  assert.ok(entry(built));
  built.start({
    id, config: {},
    relay: { use: (name: string) => name === 'keyboard' ? keyboard : panels },
    bus: { on(channel: string, fn: (value: unknown) => void) { bus.set(channel, fn); } },
    effect(fn: () => () => void) { dispose = fn(); },
    state: { set(state: unknown) { panel = state; } },
    xr: { acquire: () => handle },
  }, clock);
  function frame() {
    assert.ok(tick);
    tick({ session: 'tracking', dashboard: false, controllers: { left: {}, right: {} },
      actions: { '/actions/vrstick/in/LeftStick': { left: { bound: true, x: 0, y: 0 } } } });
  }
  frame();
  const send = (key: string, value: unknown) => bus.get(id + '/' + key)?.(value);
  return {
    actions,
    view() {
      assert.ok(isRecord(panel));
      const model = panel['hud'];
      assert.ok(isHudModel(model));
      return model;
    },
    reset() { keyboard.state.packs = [alt]; refresh?.(); frame(); },
    theme() { send('theme', true); },
    tap() {
      for (const down of [true, false]) send('pad', { kind: 'key', hand: 'right', key: 'low', down });
    },
    close() { dispose?.(); },
  };
}

test('当前九宫格方案仍可用时，打开面板保留用户选择，实体按键沿用注入的时钟', t => {
  const app = simulator(base.packs);
  t.after(app.close);
  assert.ok(app.view().ready);
  assert.deepEqual(app.actions, []);
  app.tap();
  assert.deepEqual(app.actions, [{ kind: 'key', code: 'Backspace', shift: false }]);
});

test('异常语言包列表在主题切换后仍然禁止输入，恢复有效状态后可继续输入', t => {
  for (const bad of [[null], new Array<unknown>(1), [{ id: 42 }]]) {
    const app = simulator(bad);
    t.after(app.close);
    app.theme();
    app.tap();
    assert.equal(app.view().ready, false);
    assert.deepEqual(app.actions, []);
    app.reset();
    assert.equal(app.view().ready, true);
    app.tap();
    assert.equal(app.actions.length, 1);
  }
});

test('损坏的组件设置和菜单消息不能传入显示层', () => {
  assert.deepEqual(readConfig({ size: NaN, swapSticks: 'false', symbol1Slot1: ['字'], followHands: true }), { followHands: true });
  assert.equal(isQuickModel({ index: 9 }), false);
  assert.equal(isHudModel({ quick: {}, left: null }), false);
});
