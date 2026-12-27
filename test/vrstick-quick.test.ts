import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CanvasOptions, KeyboardAction, PadInput, PadKey, XrActionSet } from '@konkon-lab/foxpanel-sdk';
import {
  createInput,
  type CandidateSlice,
  type Hand,
  type HudModel,
  type InputKeyboard,
  type InputOptions,
  type QuickModel,
} from '../ayano.vrstickt9/src/input.ts';
import { isHudModel, isQuickModel } from '../ayano.vrstickt9/src/display-guards.ts';
import { isRecord } from '../ayano.vrstickt9/src/types.ts';
import { latest, required, type FrameListener } from './xr-fixture.ts';

interface PanelEntry {
  name: string;
  apply(context: object): void;
}
function isEntry(value: unknown): value is PanelEntry {
  return isRecord(value) && typeof value['name'] === 'string' && typeof value['apply'] === 'function';
}

function readEntry(value: unknown): PanelEntry {
  assert.ok(isRecord(value));
  const entry = value['default'];
  assert.ok(isEntry(entry));
  return entry;
}
const plugin = readEntry(await import(new URL('../ayano.vrstickt9/main.js', import.meta.url).href));

const pack = { id: 'yanuo.lang-t9', layoutName: 't9-keys', schema: 't9_pinyin' };
const state = {
  lang: pack.id,
  pack,
  packs: [pack],
  status: 'ready' as const,
  text: '草稿',
  composition: '',
  candidates: [],
  settings: { showTyping: true, autoSend: false, pinMessage: false },
};

function pad(options: Partial<InputOptions> = {}, kb: InputKeyboard = state) {
  const calls: unknown[] = [],
    patches: [string, boolean][] = [],
    vibration: Hand[] = [];
  let hud: HudModel | undefined;
  const view = () => required(hud);
  const flow = createInput({
    auxiliaryPad: true,
    splitGrips: true,
    instantSend: true,
    ...options,
    draw: (vm) => {
      hud = vm;
    },
    act: (a) => calls.push(a),
    copy: (t) => {
      calls.push(['copy', t]);
      return true;
    },
    voice: (v) => {
      calls.push(['voice', v]);
      return true;
    },
    pulse: (h) => vibration.push(h),
    setSetting(key, value) {
      patches.push([key, value]);
      if (key === 'showTyping' || key === 'autoSend') {
        kb = { ...kb, settings: { ...kb.settings, [key]: value } };
        flow.update(kb);
      }
      return true;
    },
  });
  flow.update(kb);
  flow.left(0, 0, 0);
  if (options.swapSticks) flow.right(0, 0, 0);
  const menu = options.swapButtons ? 'left' : 'right';
  let t = 0;
  const key = (hand: Hand, key: PadKey, down: boolean) => flow.signal({ kind: 'key', hand, key, down }, ++t);
  const tap = (hand: Hand, k: PadKey) => {
    key(hand, k, true);
    key(hand, k, false);
  };
  const tilt = (slot: number | null) => flow.signal({ kind: 'tilt', slot }, ++t);
  const move = (y: number) => {
    flow.left(0, y, ++t);
    flow.left(0, 0, ++t);
  };
  const advance = (ms: number) => flow.tick((t += ms));
  function open() {
    key(menu, 'high', true);
    advance(599);
    assert.equal(view().quick, null);
    advance(1);
    assert.ok(view().quick);
    key(menu, 'high', false);
  }
  return {
    flow,
    key,
    tap,
    tilt,
    open,
    move,
    advance,
    close: () => tap(menu, 'high'),
    view,
    calls,
    patches,
    vibration,
  };
}

// 读取发布入口实际写入的状态。离开面板时 hud 为 null。
function panelState() {
  let previous: HudModel | null = null;
  const updates: (HudModel | null)[] = [];
  const state = {
    set(value: unknown) {
      assert.ok(isRecord(value));
      const hud = value['hud'];
      assert.ok(hud === null || isHudModel(hud));
      previous = hud;
      updates.push(hud);
    },
  };
  return { state, view: () => required(previous), updates };
}
type Listener = (value: unknown) => void;
type Dispose = () => void;
type Effect = () => Dispose;
function disconnected(): never {
  assert.fail('未安装手柄回调');
}

function eventBus() {
  const listeners = new Map<string, Listener>();
  const on = (key: string, fn: Listener) => listeners.set(key, fn);
  const receive = (name: string, data: unknown) => required(listeners.get(plugin.name + '/' + name))(data);
  const signal = (data: PadInput) => receive('pad', data);
  const key = (hand: Hand, key: PadKey, down: boolean) => signal({ kind: 'key', hand, key, down });
  const tap = (hand: Hand, code: PadKey) => {
    key(hand, code, true);
    key(hand, code, false);
  };
  return { on, receive, signal, key, tap };
}

for (const swapButtons of [true, false])
  for (const swapSticks of [true, false]) {
    const label = (swapButtons ? 'Y' : 'B') + ' 快捷设置，交换摇杆 ' + swapSticks;
    test(label + '，按键隔离、双确认和恢复', () => {
      const other = swapButtons ? 'right' : 'left';
      const p = pad({ swapButtons, swapSticks, initialAuxMode: 'digits' });
      p.open();
      assert.equal(
        required(p.view().quick).guide,
        swapButtons ? 'L摇杆  ↑↓      A 确定      Y退出' : 'L摇杆  ↑↓      A 确定      B退出'
      );
      assert.deepEqual(p.vibration, [swapButtons ? 'left' : 'right']);
      assert.equal(p.view().auxMode, 'digits');
      p.tap(other, 'high');
      p.tap('left', 'low');
      p.key('left', 'trigger', true);
      p.advance(1500);
      p.key('left', 'trigger', false);
      p.tap('left', 'grip');
      p.tap('right', 'grip');
      p.tilt(4);
      p.tilt(null);
      p.flow.right(0, -1);
      p.flow.right(0, 0);
      assert.equal(required(p.view().quick).index, 0);
      assert.deepEqual(p.patches, []);
      p.tap('right', 'low');
      assert.equal(required(p.view().quick).showTyping, false);
      p.move(-1);
      p.key('right', 'trigger', true);
      p.key('right', 'low', true);
      p.key('right', 'trigger', false);
      p.key('right', 'low', false);
      assert.equal(required(p.view().quick).confirm, true);
      assert.equal(required(p.view().quick).autoSend, false);
      p.tap('right', 'low');
      assert.equal(required(p.view().quick).autoSend, true);
      p.tap('right', 'trigger');
      assert.equal(required(p.view().quick).autoSend, false);
      p.move(-1);
      p.tap('right', 'trigger');
      assert.equal(p.view().dark, true);
      assert.deepEqual(p.patches, [
        ['showTyping', false],
        ['autoSend', true],
        ['autoSend', false],
        ['dark', true],
      ]);
      p.close();
      assert.equal(p.view().quick, null);
      assert.equal(p.view().auxMode, 'digits');
      assert.deepEqual(p.calls, []);
      p.flow.left(0, 0);
      if (swapSticks) p.flow.right(0, 0);
      p.tap(swapButtons ? 'left' : 'right', 'low');
      assert.deepEqual(p.calls, [{ kind: 'key', code: 'Backspace', shift: false }]);
    });
  }

test('按住进入前后的未提交手势均不落字，已有拼音及选词不变', () => {
  const source = {
    ...state,
    composition: 'ni',
    candidates: [
      { index: 0, text: '你' },
      { index: 4, text: '呢' },
    ],
  };
  const p = pad({}, source);
  p.tilt(1);
  p.tilt(null);
  p.key('left', 'trigger', true);
  p.open();
  p.advance(800);
  p.key('left', 'trigger', false);
  p.key('right', 'grip', true);
  p.key('right', 'trigger', true);
  p.flow.left(1, 0);
  p.tilt(2);
  p.close();
  p.flow.left(0, 0);
  p.tilt(null);
  p.key('right', 'trigger', false);
  p.key('right', 'grip', false);
  p.flow.left(0, 0);
  assert.equal(p.view().selected, '呢');
  assert.equal(p.view().composition, 'ni');
  assert.deepEqual(p.calls, []);
  p.tap('right', 'trigger');
  assert.deepEqual(p.calls, [{ kind: 'select', index: 4 }]);
});

test('第五项切换单、双轮盘保留草稿、拼音和跨页选词，退出后才可选词和上屏', () => {
  const candidates = Array.from('你泥尼拟妮逆腻倪呢匿昵', (text, i) => ({ index: 3 * i + 1, text }));
  const p = pad({}, { ...state, composition: 'ni', candidates });
  const expectSelection = (single: boolean, index: number) => {
    const hud = p.view();
    assert.equal(hud.candidateBar, single);
    if (hud.quick) assert.equal(hud.quick.candidateBar, single);
    assert.equal(hud.text, state.text);
    assert.equal(hud.composition, 'ni');
    assert.equal(hud.page, 2);
    assert.equal(hud.rightIndex, index - 8);
    assert.equal(hud.selected, required(candidates[index]).text);
    assert.deepEqual(p.calls, []);
  };
  p.tap('left', 'high');
  p.tilt(1);
  p.tilt(null);
  expectSelection(false, 9);
  p.open();
  p.move(1);
  p.move(1);
  assert.equal(required(p.view().quick).index, 4);
  expectSelection(false, 9);
  p.tap('right', 'low');
  assert.equal(required(p.view().quick).index, 4);
  expectSelection(true, 9);
  p.close();
  p.flow.left(0, 0);
  p.tilt(0);
  p.tilt(null);
  expectSelection(true, 9);
  p.tap('left', 'high');
  expectSelection(true, 10);
  p.open();
  p.flow.point(4);
  assert.equal(required(p.view().quick).index, 4);
  p.tap('right', 'trigger');
  assert.equal(required(p.view().quick).index, 4);
  expectSelection(false, 10);
  p.close();
  p.flow.left(0, 0);
  expectSelection(false, 10);
  p.tilt(0);
  p.tilt(null);
  expectSelection(false, 8);
  assert.deepEqual(p.patches, [
    ['candidateBar', true],
    ['candidateBar', false],
  ]);
  p.tap('right', 'trigger');
  assert.deepEqual(p.calls, [{ kind: 'select', index: required(candidates[8]).index }]);
});

for (const swapButtons of [false, true])
  test(
    '第六项切换性能模式不改变跨页选词，A 和右扳机同时按只切一次，退出键 ' + (swapButtons ? 'Y' : 'B'),
    () => {
      const candidates = Array.from('你泥尼拟妮逆腻倪呢匿昵', (text, i) => ({ index: i * 2 + 1, text }));
      const p = pad({ swapButtons }, { ...state, composition: 'ni', candidates });
      p.tap(swapButtons ? 'right' : 'left', 'high');
      p.tilt(1);
      p.tilt(null);
      const checkDraft = () => {
        const { text, composition, page, rightIndex, selected } = p.view();
        assert.deepEqual([text, composition, page, rightIndex, selected], [state.text, 'ni', 2, 1, '匿']);
        assert.deepEqual(p.calls, []);
      };
      checkDraft();
      p.open();
      p.move(1);
      assert.equal(required(p.view().quick).index, 5);
      assert.equal(required(p.view().quick).performanceMode, false);
      p.key('right', 'low', true);
      p.key('right', 'trigger', true);
      p.key('right', 'low', false);
      p.key('right', 'trigger', false);
      assert.equal(required(p.view().quick).performanceMode, true);
      checkDraft();
      p.tap('right', 'trigger');
      assert.equal(required(p.view().quick).performanceMode, false);
      assert.equal(required(p.view().quick).index, 5);
      assert.deepEqual(p.patches, [
        ['performanceMode', true],
        ['performanceMode', false],
      ]);
      p.close();
      p.flow.left(0, 0);
      assert.equal(p.view().quick, null);
      checkDraft();
      p.tap('right', 'trigger');
      assert.deepEqual(p.calls, [{ kind: 'select', index: required(candidates[9]).index }]);
    }
  );

test('网页版点选后仍可用左杆导航，换项时取消待确认', () => {
  const p = pad();
  p.open();
  p.flow.point(2);
  p.move(1);
  assert.equal(required(p.view().quick).index, 1);
  p.tap('right', 'low');
  assert.equal(required(p.view().quick).confirm, true);
  p.flow.point(0);
  assert.equal(required(p.view().quick).confirm, false);
  p.flow.point(1);
  p.tap('right', 'trigger');
  p.close();
  assert.deepEqual(p.patches, []);
  p.open();
  assert.equal(required(p.view().quick).confirm, false);
});

test('断开与绑定恢复不触发按键，置顶状态仍能关闭自动送出', () => {
  const p = pad({}, { ...state, settings: { pinMessage: true, autoSend: true } });
  p.open();
  p.flow.suspend();
  p.flow.left(0, 0);
  p.move(-1);
  p.tap('right', 'low');
  assert.deepEqual(p.patches, [['autoSend', false]]);
  p.close();
  p.tap('right', 'low');
  assert.deepEqual(p.calls, []);
});

test('主题与普通键盘双向同步，收到外部颜色只更新视图，不回写或改动其他设置', () => {
  const calls: [string, KeyboardAction][] = [],
    writes: unknown[] = [],
    messages: unknown[][] = [];
  let frame: FrameListener = disconnected;
  let dispose: Dispose = disconnected,
    watch: Dispose = disconnected;
  const panel = panelState(),
    { key, tap, receive, on } = eventBus();
  const kb = {
    state,
    watch(f: Dispose) {
      watch = f;
    },
    tell(method: string, a: KeyboardAction) {
      calls.push([method, a]);
      if (a.kind === 'settings') {
        kb.state = { ...state, settings: { ...kb.state.settings, ...a.patch } };
        watch();
      }
    },
  };
  const panels = { state: { pad: plugin.name }, watch() {} };
  const handle = {
    setActionSets() {},
    onFrame(f: FrameListener) {
      frame = f;
    },
    onEvent() {},
    release() {},
    pulse() {},
  };
  const clock = performance.now;
  let t = 400;
  const pulse = (y = 0) =>
    frame({
      session: 'tracking',
      controllers: { left: {}, right: {} },
      actions: { '/actions/vrstick/in/LeftStick': { left: { bound: true, x: 0, y } } },
    });
  const open = () => {
    key('left', 'high', true);
    for (let i = 0; i < 7; i++) {
      t += 100;
      pulse();
    }
    key('left', 'high', false);
  };
  try {
    performance.now = () => t;
    plugin.apply({
      id: plugin.name,
      config: { swapButtons: true },
      storage: {
        get: (k: string) => writes.push(['get', k]),
        set: (k: string, v: unknown) => writes.push([k, v]),
      },
      state: panel.state,
      relay: { use: (k: string) => (k === 'keyboard' ? kb : panels) },
      xr: { acquire: () => handle },
      bus: { on, send: (...a: unknown[]) => messages.push(a) },
      effect: (f: Effect) => {
        dispose = f();
      },
    });
    const theme = (value: unknown) => receive('theme', value);
    assert.deepEqual(messages, [['ayano.vrstickt9/read-theme']]);
    theme(true);
    pulse();
    open();
    assert.equal(panel.view().dark, true);
    assert.equal(required(panel.view().quick).index, 0);
    tap('right', 'low');
    pulse(-1);
    pulse();
    tap('right', 'trigger');
    tap('right', 'trigger');
    pulse(-1);
    pulse();
    tap('right', 'low');
    assert.deepEqual(messages.at(-1), ['ayano.vrstickt9/set-theme', false]);
    assert.equal(panel.view().dark, false);
    theme(false);
    tap('right', 'low');
    assert.equal(panel.view().dark, true);
    theme(true);
    theme(false);
    theme('dark');
    assert.equal(panel.view().dark, false);
    assert.equal(required(panel.view().quick).index, 2);
    assert.deepEqual(writes.sort(), [
      ['get', 'guide'],
      ['get', 'performanceMode'],
      ['get', 'wheel'],
    ]);
    assert.deepEqual(
      [...calls],
      [
        ['act', { kind: 'settings', patch: { showTyping: false } }],
        ['act', { kind: 'settings', patch: { autoSend: true } }],
      ]
    );
    assert.deepEqual(messages.slice(1), [
      ['ayano.vrstickt9/set-theme', false],
      ['ayano.vrstickt9/set-theme', true],
    ]);
    tap('left', 'high');
    pulse();
    assert.equal(panel.view().quick, null);
    tap('right', 'grip');
    assert.deepEqual(calls.at(-1), ['act', { kind: 'send' }]);
    assert.equal(kb.state.settings.autoSend, true);
    pulse(1);
    pulse();
    const action: KeyboardAction = latest(calls)[1];
    assert.equal(action.kind, 'key');
    assert.equal(action.code, 'KeyA');
  } finally {
    performance.now = clock;
    dispose();
  }
});

test('网页版模拟选中关闭后用 A 或右扳机退出，不上屏、不退格、不确认自动送出', () => {
  for (const swapButtons of [false, true])
    for (const key of ['low', 'trigger'] as const) {
      const p = pad({ swapButtons }, { ...state, composition: 'ni', candidates: [{ index: 0, text: '你' }] });
      p.open();
      p.move(-1);
      p.tap('right', 'low');
      assert.equal(required(p.view().quick).confirm, true);
      p.flow.point('close');
      assert.equal(required(p.view().quick).close, true);
      assert.equal(required(p.view().quick).confirm, false);
      p.tap('right', key);
      assert.equal(p.view().quick, null);
      assert.equal(p.view().text, '草稿');
      assert.equal(p.view().composition, 'ni');
      assert.deepEqual(p.calls, []);
      assert.deepEqual(p.patches, []);
      p.flow.left(0, 0);
      p.tap('right', 'trigger');
      assert.deepEqual(p.calls, [{ kind: 'select', index: 0 }]);
    }
});
test('网页版模拟选中关闭后可重新选项，左杆能循环切换六项', () => {
  const p = pad();
  p.open();
  p.flow.point('close');
  p.flow.point(2);
  p.tap('right', 'trigger');
  assert.equal(p.view().dark, true);
  p.flow.point('close');
  p.move(-1);
  p.tap('right', 'low');
  assert.equal(required(p.view().quick).showKeyGuide, false);
  p.move(-1);
  assert.equal(required(p.view().quick).index, 4);
  p.move(-1);
  assert.equal(required(p.view().quick).index, 5);
  p.move(-1);
  assert.equal(required(p.view().quick).index, 0);
  p.tap('right', 'low');
  assert.deepEqual(p.patches, [
    ['dark', true],
    ['showKeyGuide', false],
    ['showTyping', false],
  ]);
});

test('逐词选择每个按键边沿只绘制一次，跨页异步取词完成后再更新', async () => {
  const draws: HudModel[] = [];
  let finish: ((value: CandidateSlice) => void) | undefined;
  const flow = createInput({
    act: () => assert.fail('选词不能直接上屏'),
    candidateBar: true,
    draw: (vm) => draws.push(vm),
    slice: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  flow.update({
    ...state,
    composition: 'ni',
    candidates: Array.from({ length: 8 }, (_, index) => ({ text: '字' + index, index })),
    candidatesNext: 8,
  });
  const key = (down: boolean) => flow.signal({ kind: 'key', key: 'high', hand: 'left', down });
  draws.length = 0;
  for (let i = 1; i <= 8; i++) {
    key(true);
    key(false);
    assert.equal(draws.length, i * 2);
  }
  assert.equal(latest(draws).rightIndex, 7);
  required(finish)({ items: [{ index: 8, text: '你' }], next: null });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(draws.length, 17);
  assert.equal(latest(draws).selected, '你');
  flow.dispose();
});

for (const performanceMode of [false, true])
  test('90 Hz 长按进度限频，达到阈值与松开当帧仍然刷新，性能模式 ' + performanceMode, () => {
    const draws: HudModel[] = [],
      copies: string[] = [];
    const flow = createInput({
      act: () => assert.fail('复制不应编辑正文'),
      performanceMode,
      draw: (vm) => draws.push(vm),
      copyMs: 650,
      copy: (text) => {
        copies.push(text);
        return true;
      },
    });
    flow.update(state);
    const trigger = (down: boolean, now: number) =>
      flow.signal({ kind: 'key', key: 'trigger', hand: 'left', down }, now);
    trigger(true, 0);
    draws.length = 0;
    for (let i = 1; i <= 58; i++) flow.tick((i * 1000) / 90);
    assert.ok(draws.length > 0 && draws.length <= (performanceMode ? 30 : 39));
    assert.deepEqual(copies, []);
    flow.tick(650);
    assert.deepEqual(copies, [state.text]);
    assert.equal(latest(draws).progress, 0);
    trigger(false, 651);
    assert.deepEqual(latest(draws).heldKeys, []);
    flow.dispose();
  });

function mockCanvas() {
  const sizes = new Map<string, CanvasOptions>();
  let request = 0;
  return {
    open(entry: string, spec: CanvasOptions) {
      const size = { ...spec };
      const limit = spec.fps;
      sizes.set(entry, size);
      return {
        state: 'ready',
        onState() {},
        repaint() {
          return ++request;
        },
        resize(width: number, height: number) {
          Object.assign(size, { width, height });
        },
        setFrameRate(fps: number) {
          size.fps = Math.min(fps, limit);
        },
        close() {
          if (sizes.get(entry) === size) sizes.delete(entry);
        },
      };
    },
    check(mode: boolean) {
      const fps = mode ? 45 : 60;
      assert.deepEqual(sizes.get('panel.js'), {
        width: mode ? 800 : 1000,
        height: mode ? 640 : 800,
        scale: 1,
        fps,
      });
      assert.deepEqual(sizes.get('canvas.js'), {
        width: mode ? 750 : 1000,
        height: mode ? 537 : 716,
        scale: 1,
        fps,
      });
    },
  };
}

for (const performanceMode of [false, true])
  test('90 Hz 双手移动不切换或重发菜单，左杆导航、A 和右扳机确认，性能模式 ' + performanceMode, (t) => {
    let now = 0,
      frame: FrameListener = disconnected;
    t.mock.method(performance, 'now', () => now);
    const { on, receive, key: button } = eventBus();
    const { updates, state: display, view } = panelState();
    const menus: { ticket: number; quick: QuickModel }[] = [];
    function send(k: string, v: unknown) {
      if (!k.endsWith('/menu')) return;
      assert.ok(isRecord(v));
      const ticket = v['ticket'],
        quick = v['quick'];
      assert.ok(typeof ticket === 'number' && isQuickModel(quick));
      menus.push({ ticket, quick });
    }
    const kb = {
      state,
      watch() {},
      tell() {
        assert.fail('快捷设置期间不应编辑正文');
      },
    };
    const panels = { state: { pad: plugin.name }, watch() {} };
    const handle = {
      setActionSets() {},
      onFrame(fn: FrameListener) {
        frame = fn;
      },
      onEvent() {},
      release() {},
      pulse() {},
      setLayers() {},
    };
    const texture = {
      width: performanceMode ? 750 : 1000,
      height: performanceMode ? 537 : 716,
      shown: true,
      repaint: 2,
    };
    const pose = (x: number, y: number, z: number) => ({
      valid: true,
      mat: [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z],
    });
    const poses = { head: pose(0, 0, 0), left: pose(-0.1, -0.15, -0.3), right: pose(0.1, -0.15, -0.3) };
    const stick = { bound: true, x: 0, y: 0 };
    const snapshot = {
      session: 'tracking',
      controllers: { left: {}, right: {} },
      poses: { standing: poses },
      layers: { 'symbol-layer': texture },
      actions: { '/actions/vrstick/in/LeftStick': { left: stick } },
    };
    plugin.apply({
      id: plugin.name,
      config: { followHands: true, performanceMode },
      canvas: mockCanvas(),
      relay: { use: (k: string) => (k === 'keyboard' ? kb : panels) },
      xr: { acquire: () => handle },
      effect: (fn: Effect) => t.after(fn()),
      state: display,
      bus: { on, send },
    });
    const key = (key: PadKey, down: boolean) => button('right', key, down);
    const tick = (ms: number, y = 0) => {
      now += ms;
      stick.y = y;
      frame(snapshot);
    };
    tick(0);
    key('high', true);
    for (let i = 0; i < 6; i++) tick(100);
    key('high', false);
    receive('menu-drawn', latest(menus).ticket);
    tick(10);
    tick(10);
    assert.equal(view().spatialMenu, true);
    assert.equal(required(view().quick).index, 0);
    for (let i = 0; i < 3; i++) {
      tick(10, -1);
      tick(10);
    }
    assert.equal(latest(menus).quick.index, 3);
    const before = [updates.length, menus.length];
    for (let i = 1; i <= 90; i++) {
      const f = i / 90;
      poses.left = pose(-0.15 + 0.2 * f, -0.05 - 0.3 * f, -0.3);
      poses.left.valid = i % 2 === 0;
      poses.right = pose(0.15 - 0.2 * f, -0.35 + 0.3 * f, -0.28);
      tick(1000 / 90);
    }
    assert.deepEqual([updates.length, menus.length], before, '移动手柄不重发正文、候选词或菜单');
    assert.equal(required(view().quick).index, 3);
    key('low', true);
    key('low', false);
    assert.equal(view().showKeyGuide, false);
    tick(10);
    key('trigger', true);
    key('trigger', false);
    assert.equal(view().showKeyGuide, true);
    tick(10);
    texture.width = texture.height = 0;
    tick(10);
    assert.equal(view().spatialMenu, false);
    assert.equal(required(view().quick).index, 3);
    assert.equal(view().text, state.text);
    key('high', true);
    key('high', false);
    assert.equal(view().quick, null);
  });

test('快捷设置即时切换两张画布，按键提示、单轮盘和性能偏好独立保存，桌面改动只重置对应偏好', async (t) => {
  let now = 0;
  const saved = new Map<string, unknown>();
  t.mock.method(performance, 'now', () => now);
  function mount(showKeyGuide: boolean, candidateBar = false, performanceMode = false) {
    let frame: FrameListener = disconnected,
      stop: Dispose = disconnected,
      sync: Dispose = disconnected;
    const { view, state: display } = panelState(),
      { on, key: button } = eventBus();
    const canvas = mockCanvas();
    const kb = {
      state,
      watch() {},
      tell() {
        assert.fail('设置和跟踪变化不应操作输入法');
      },
    };
    const selection: { pad: string | null } = { pad: plugin.name };
    const panels = {
      state: selection,
      watch(fn: Dispose) {
        sync = fn;
      },
    };
    const handle = {
      setActionSets() {},
      setLayers() {},
      onFrame(fn: FrameListener) {
        frame = fn;
      },
      onEvent() {},
      release() {},
      pulse() {},
    };
    const storage = {
      get: async (k: string) => saved.get(k),
      set: async (k: string, v: unknown) => saved.set(k, v),
      delete: async (k: string) => saved.delete(k),
    };
    const relay = {
      use: (k: string) => (k === 'keyboard' ? kb : panels),
      serve: () => ({ publish() {}, close() {} }),
    };
    plugin.apply({
      id: plugin.name,
      config: { followHands: true, swapSticks: true, showKeyGuide, candidateBar, performanceMode },
      storage,
      canvas,
      relay,
      xr: { acquire: () => handle },
      effect: (fn: Effect) => {
        stop = fn();
      },
      state: display,
      bus: { on, send() {} },
    });
    const pose = (valid: boolean) => ({ valid, mat: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] });
    const tick = (y = 0, left = true, right = true) => {
      now += 100;
      frame({
        session: 'tracking',
        controllers: { left: {}, right: {} },
        poses: { standing: { head: pose(true), left: pose(left), right: pose(right) } },
        actions: { '/actions/vrstick/in/LeftStick': { left: { bound: true, x: 0, y } } },
      });
      return view().handMask;
    };
    const key = (key: PadKey, down: boolean) => button('right', key, down);
    return {
      tick,
      key,
      canvas,
      view,
      stop,
      select(id: string | null) {
        panels.state.pad = id;
        sync();
      },
    };
  }
  const p = mount(true);
  assert.equal(p.tick(), 3);
  assert.equal(p.tick(0, false), 2);
  assert.equal(p.tick(0, true, false), 1);
  assert.equal(p.tick(0, false, false), 0);
  p.tick();
  p.key('high', true);
  for (let i = 0; i < 7; i++) p.tick();
  p.key('high', false);
  p.canvas.check(false);
  p.tick(1);
  p.tick();
  assert.equal(required(p.view().quick).index, 5);
  assert.equal(required(p.view().quick).performanceMode, false);
  for (const [key, enabled] of [
    ['low', true],
    ['trigger', false],
    ['trigger', true],
  ] as const) {
    p.key(key, true);
    p.key(key, false);
    p.canvas.check(enabled);
    assert.equal(required(p.view().quick).performanceMode, enabled);
    assert.equal(required(p.view().quick).index, 5);
    assert.equal(p.view().text, state.text);
    assert.deepEqual(saved.get('performanceMode'), { base: false, enabled });
  }
  p.tick(1);
  p.tick();
  assert.equal(required(p.view().quick).index, 4);
  p.tick(1);
  p.tick();
  assert.equal(required(p.view().quick).index, 3);
  p.key('low', true);
  p.key('low', false);
  assert.equal(required(p.view().quick).showKeyGuide, false);
  p.tick(-1);
  p.tick();
  p.key('low', true);
  p.key('low', false);
  assert.equal(required(p.view().quick).candidateBar, true);
  assert.deepEqual(saved.get('guide'), { base: true, enabled: false });
  assert.deepEqual(saved.get('wheel'), { base: false, enabled: true });
  p.select(null);
  p.select(plugin.name);
  await new Promise((r) => setImmediate(r));
  assert.equal(p.view().showKeyGuide, false);
  assert.equal(p.view().candidateBar, true);
  p.canvas.check(true);
  p.stop();
  const next = mount(true);
  await new Promise((r) => setImmediate(r));
  assert.equal(next.view().showKeyGuide, false);
  assert.equal(next.view().candidateBar, true);
  next.canvas.check(true);
  next.stop();
  const changed = mount(false);
  await new Promise((r) => setImmediate(r));
  assert.equal(changed.view().showKeyGuide, false);
  assert.equal(changed.view().candidateBar, true);
  assert.equal(saved.has('guide'), false);
  assert.deepEqual(saved.get('wheel'), { base: false, enabled: true });
  assert.deepEqual(saved.get('performanceMode'), { base: false, enabled: true });
  changed.stop();
  const reset = mount(false, true);
  await new Promise((r) => setImmediate(r));
  assert.equal(reset.view().candidateBar, true);
  assert.equal(saved.has('wheel'), false);
  reset.canvas.check(true);
  reset.stop();
  const changedMode = mount(false, true, true);
  await new Promise((r) => setImmediate(r));
  assert.equal(saved.has('performanceMode'), false);
  changedMode.canvas.check(true);
  changedMode.stop();
});

for (const candidateBar of [false, true])
  for (const swapSticks of [false, true])
    for (const swapButtons of [false, true]) {
      const mode =
        (candidateBar ? '单轮' : '双轮') + (swapSticks ? '右手' : '左手') + (swapButtons ? ' Y' : ' B');
      test(mode + ' 左杆逐项下拨经过第六项后回到第一项，上拨返回性能模式，A 和右扳机只切换性能', (t) => {
        let now = 0,
          frame: FrameListener = disconnected,
          sets: string[] = [];
        const { view, state: display } = panelState(),
          { key, tap, on, signal } = eventBus();
        t.mock.method(performance, 'now', () => now);
        const canvas = mockCanvas(),
          calls: unknown[][] = [],
          writes: unknown[][] = [];
        const candidates = Array.from('你泥尼拟妮逆腻倪呢匿昵', (text, i) => ({ index: 3 * i + 1, text }));
        const kb = {
          state: { ...state, composition: 'ni', candidates },
          watch() {},
          tell: (...args: unknown[]) => calls.push(args),
        };
        const panels = { state: { pad: plugin.name }, watch() {} };
        const handle = {
          setActionSets(list: readonly XrActionSet[]) {
            sets = list.map((s) => s.name);
          },
          setLayers() {},
          onFrame(fn: FrameListener) {
            frame = fn;
          },
          onEvent() {},
          release() {},
          pulse() {},
        };
        plugin.apply({
          id: plugin.name,
          config: { candidateBar, swapSticks, swapButtons, performanceMode: false },
          canvas,
          xr: { acquire: () => handle },
          effect: (fn: Effect) => t.after(fn()),
          state: display,
          storage: { set: (key: string, value: unknown) => writes.push([key, value]) },
          relay: {
            use: (k: string) => (k === 'keyboard' ? kb : panels),
            serve: () => ({ publish() {}, close() {} }),
          },
          bus: { on, send() {} },
        });
        // 只上报当前启用的动作集。单轮盘右手打字时，左轴要等菜单打开才有数据。
        function tick(y = 0, x = 0, ms = 12) {
          now += ms;
          const actions: Record<string, Partial<Record<Hand, { bound: boolean; x: number; y: number }>>> = {};
          for (const set of sets) {
            if (!set.endsWith('right')) actions[set + '/in/LeftStick'] = { left: { bound: true, x, y } };
            if (!set.endsWith('left'))
              actions[set + '/in/RightStick'] = { right: { bound: true, x: 0, y: 0 } };
          }
          frame({ session: 'tracking', controllers: { left: {}, right: {} }, actions });
        }
        const exit = swapButtons ? 'left' : 'right',
          next = swapButtons ? 'right' : 'left';
        tick();
        const typingSets = sets;
        for (let i = 0; i < (candidateBar ? 9 : 1); i++) tap(next, 'high');
        if (!candidateBar) {
          if (swapSticks) {
            tick(0.7, 0.7);
            tick();
          } else for (const slot of [1, null]) signal({ kind: 'tilt', slot });
        }
        function checkDraft() {
          assert.deepEqual(
            [view().candidateBar, view().swapSticks, view().swapButtons],
            [candidateBar, swapSticks, swapButtons]
          );
          assert.deepEqual(
            [view().text, view().composition, view().page, view().rightIndex, view().selected],
            [state.text, 'ni', 2, 1, '匿']
          );
          assert.deepEqual(
            view().right,
            candidates.slice(8).map((item) => item.text)
          );
          assert.deepEqual(calls, []);
        }
        checkDraft();
        key(exit, 'high', true);
        for (let i = 0; i < 7; i++) tick(0, 0, 100);
        key(exit, 'high', false);
        tick();
        assert.equal(required(view().quick).index, 0);
        for (const [direction, index] of [
          [-1, 1],
          [-1, 2],
          [-1, 3],
          [-1, 4],
          [-1, 5],
          [-1, 0],
          [1, 5],
        ] as const) {
          tick(direction);
          tick(direction);
          tick();
          assert.equal(
            required(view().quick).index,
            index,
            '每次拨动只移动一项，期望第 ' + (index + 1) + ' 项'
          );
          assert.equal(required(view().quick).performanceMode, false);
          checkDraft();
        }
        assert.deepEqual(writes, []);
        for (const [button, enabled] of [
          ['low', true],
          ['trigger', false],
        ] as const) {
          tap('right', button);
          tick();
          assert.equal(required(view().quick).index, 5);
          assert.equal(required(view().quick).performanceMode, enabled);
          canvas.check(enabled);
          checkDraft();
        }
        assert.deepEqual(
          writes,
          [true, false].map((enabled) => ['performanceMode', { base: false, enabled }])
        );
        tap(exit, 'high');
        tick();
        assert.equal(view().quick, null);
        assert.deepEqual(sets, typingSets);
        checkDraft();
        tap('right', 'trigger');
        assert.deepEqual(calls, [['act', { kind: 'select', index: required(candidates[9]).index }]]);
      });
    }
