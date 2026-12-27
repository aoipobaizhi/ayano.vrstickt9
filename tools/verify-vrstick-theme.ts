// 在本机 FoxPanel 的 Vue 运行时验证双向同步，所有 IPC 和偏好写入均由测试宿主接收。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import type * as Vue from 'vue';
import type { Caller, CanvasOptions, PanelPageState } from '@konkon-lab/foxpanel-sdk';
import { createInput, type HudModel } from '../ayano.vrstickt9/src/input.ts';
import { isRecord, type HudRelay } from '../ayano.vrstickt9/src/types.ts';
import { installFrames, Stage } from './theme-fixture.ts';

interface Entry {
  name: string;
  apply(context: object): void;
}

function isEntry(value: unknown): value is Entry {
  return isRecord(value) && typeof value['name'] === 'string' && typeof value['apply'] === 'function';
}

async function load(name: 'main' | 'panel' | 'canvas') {
  const target = new URL('../ayano.vrstickt9/' + name + '.js', import.meta.url);
  const loaded: unknown = await import(target.href);
  assert.ok(isRecord(loaded));
  const entry = loaded['default'];
  assert.ok(isEntry(entry));
  return entry;
}

function isVue(value: unknown): value is Pick<typeof Vue, 'ref' | 'reactive' | 'nextTick'> {
  return (
    isRecord(value) &&
    ['ref', 'reactive', 'nextTick', 'watchEffect'].every((key) => typeof value[key] === 'function')
  );
}

const app = process.argv[2] || process.env['FOXPANEL_APP'];
if (!app) throw new Error('请通过参数或 FOXPANEL_APP 指定 FoxPanel 的 resources/app 目录。');
const source = readFileSync(path.join(app, 'dist/host/lib/vue.js'));
const vueURL = 'data:text/javascript;base64,' + source.toString('base64');
const vue: unknown = await import(vueURL);
assert.ok(isVue(vue));
const { ref, reactive, nextTick } = vue;
const stub = new URL('./theme-fixture.ts', import.meta.url);
const frameStep = installFrames();

async function displayEntries() {
  const hooks = registerHooks({
    resolve(specifier, ctx, next) {
      if (specifier === 'vue') return { url: vueURL, shortCircuit: true };
      if (specifier.startsWith('./hud.js?')) return { url: stub.href, shortCircuit: true };
      return next(specifier, ctx);
    },
  });
  try {
    return { panel: await load('panel'), canvas: await load('canvas') };
  } finally {
    hooks.deregister();
  }
}

const { panel, canvas } = await displayEntries();
type Listener = (data: unknown) => void;
type Dispose = () => void;
type Effect = () => Dispose;
const listeners = new Map<string, Map<object, Listener>>();
const writes: boolean[] = [];

function client() {
  const token = {};
  return {
    on(channel: string, fn: Listener) {
      const handlers = listeners.get(channel) ?? new Map<object, Listener>();
      listeners.set(channel, handlers);
      handlers.set(token, fn);
      return () => handlers.delete(token);
    },
    send(channel: string, value: unknown) {
      const handlers = listeners.get(channel);
      if (!handlers) return;
      for (const [to, fn] of handlers) if (to !== token) fn(value);
    },
  };
}

const main = client();
let mirrored: unknown = null;
main.on('ayano.vrstickt9/theme', (v) => {
  mirrored = v;
});
const look = reactive({ dark: true });
const control = {
  visible: true,
  preview: false,
  onSignal() {
    return () => {};
  },
  get dark() {
    return look.dark;
  },
  setDark(dark: boolean) {
    writes.push(dark);
    look.dark = dark;
  },
};

// 用输入模块生成完整的面板和快捷设置状态，校验与真实手柄相同的消息格式。
function openMenu() {
  let hud: HudModel | undefined;
  const flow = createInput({
    draw(model) {
      hud = model;
    },
    act() {
      assert.fail('意外的输入操作');
    },
  });
  flow.update({ status: 'ready', pack: { layoutName: 't9-keys' }, text: '' });
  flow.signal({ kind: 'key', hand: 'right', key: 'high', down: true }, 1);
  flow.tick(601);
  flow.signal({ kind: 'key', hand: 'right', key: 'high', down: false }, 602);
  flow.point(2);
  assert.ok(hud?.quick);
  assert.equal(hud.quick.index, 2);
  flow.dispose();
  return hud;
}

const hud = openMenu();
const state = ref({
  active: true,
  compactVisible: false,
  hud: { ...hud, handMask: 3, spatialHint: false, spatialMenu: false },
});

function mount(entry: Entry, context: object = { panel: control, state: { value: state } }) {
  const root = new Stage();
  entry.apply({
    ...context,
    bus: client(),
    slot: { mount: (fn: (node: Stage) => Dispose) => fn(root) },
    effect(fn: Effect) {
      root.stop = fn();
    },
  });
  return root;
}

function check(value: boolean) {
  assert.equal(control.dark, value);
  assert.equal(mirrored, value);
  assert.equal(view.stage.rendered.dark, value);
  assert.equal(sheet.stage.bubble, value);
}

const view = mount(panel);
let sheet = mount(canvas);
check(true);
const tickets: unknown[] = [];
main.on('ayano.vrstickt9/menu-drawn', (ticket) => tickets.push(ticket));
for (const ticket of [1, 2, 2]) {
  main.send('ayano.vrstickt9/menu', {
    ticket,
    quick: { ...hud.quick, index: 0, close: true },
    dark: true,
    swapButtons: false,
  });
}
frameStep();
assert.deepEqual(tickets, []);
frameStep();
assert.deepEqual(tickets, [2]);
assert.equal(sheet.stage.stage.rendered.quick?.close, true);
assert.equal(sheet.stage.stage.rendered.dark, true);
assert.equal(sheet.stage.stage.rendered.text, undefined);
assert.deepEqual(writes, []);
main.send('ayano.vrstickt9/set-theme', false);
await nextTick();
check(false);
main.send('ayano.vrstickt9/set-theme', false);
await nextTick();
check(false);
look.dark = true;
await nextTick();
check(true);
assert.deepEqual(writes, [false]);
sheet.stop();
sheet = mount(canvas);
check(true);
control.visible = false;
main.send('ayano.vrstickt9/set-theme', false);
await nextTick();
check(true);
control.visible = true;
look.dark = false;
await nextTick();
check(false);
main.send('ayano.vrstickt9/set-theme', true);
await nextTick();
check(true);
assert.deepEqual(writes, [false, true]);
sheet.stop();
view.stop();
main.send('ayano.vrstickt9/set-theme', false);
assert.deepEqual(writes, [false, true]);
console.log(
  'PASS native Vue theme bridge: initial dark, VR to keyboard, keyboard to VR, late bubble, no echo, inactive, unmount'
);

// 一次会话同时运行原生面板和独立画布。无论哪一侧显示，都只有原生面板接收手柄信号。
const plugin = await load('main');
const id = plugin.name,
  config = { performanceMode: false, followHands: true };
const caller: Caller = { where: 'canvas', component: id };
const pack = { id: 'yanuo.lang-t9', layoutName: 't9-keys', schema: 't9_pinyin' };

interface Provider {
  read(caller: Caller, ticket: number): unknown;
  drawn(caller: Caller, ticket: number): void;
  failed(caller: Caller, ticket: number): void;
}

function unbound(): never {
  assert.fail('宿主没有收到预期的订阅');
}
let tick: Listener = unbound,
  stopInput: Dispose = unbound,
  padChanged: Dispose = unbound,
  watchKeyboard: Dispose = unbound;
let provider: Provider | null = null,
  receive: Listener | null = null,
  change: Dispose | null = null;
const nativeState = ref<unknown>(null);
let latest: HudRelay['state'] | null = null;
const remote = {
  get provider() {
    return provider ? id : null;
  },
  get state() {
    return latest;
  },
  watch(fn: Dispose) {
    change = fn;
    return () => {
      change = null;
    };
  },
  async call(method: 'read', ticket: number) {
    assert.ok(provider);
    return structuredClone(provider[method](caller, ticket));
  },
  tell(method: 'drawn' | 'failed', ticket: number) {
    assert.ok(provider);
    provider[method](caller, ticket);
  },
};

const kb = {
  state: { lang: pack.id, pack, packs: [pack], status: 'ready', settings: {}, text: '初始', candidates: [] },
  watch(fn: Dispose) {
    watchKeyboard = fn;
  },
  tell() {
    assert.fail('意外的输入操作');
  },
};
const selection: { pad: string | null; connected: boolean } = { pad: id, connected: true };
const pads = {
  state: selection,
  watch(fn: Dispose) {
    padChanged = fn;
  },
};

type Notify = (state: PanelPageState) => void;
interface Page extends CanvasOptions {
  state: PanelPageState;
  requests: number;
  closed: boolean;
  notify: Notify;
  onState(fn: Notify): void;
  repaint(): number;
  close(): void;
}
const pages = new Map<string, Page>();
const handle = {
  setLayers() {},
  setActionSets() {},
  onFrame(fn: Listener) {
    tick = fn;
  },
  onEvent() {},
  release() {},
  pulse() {},
};
plugin.apply({
  id,
  config,
  xr: { acquire: () => handle },
  bus: client(),
  canvas: {
    open(name: string, spec: CanvasOptions) {
      const feed: Page = {
        ...spec,
        state: 'loading',
        requests: 0,
        closed: false,
        notify: unbound,
        onState(fn) {
          this.notify = fn;
        },
        repaint() {
          return ++this.requests;
        },
        close() {
          this.closed = true;
        },
      };
      pages.set(name, feed);
      return feed;
    },
  },
  relay: {
    use: (name: string) => (name === 'keyboard' ? kb : pads),
    serve(name: string, api: Provider) {
      assert.equal(name, 'vrstickt9-hud');
      provider = api;
      return {
        publish(msg: HudRelay['state']) {
          latest = msg;
          change?.();
        },
        close() {
          provider = null;
          latest = null;
          change?.();
        },
      };
    },
  },
  effect(fn: Effect) {
    stopInput = fn();
  },
  state: {
    set(s: unknown) {
      nativeState.value = s;
    },
  },
});

const native = mount(panel, {
  id,
  config,
  panel: {
    ...control,
    onSignal(fn: Listener) {
      receive = fn;
      return () => {
        receive = null;
      };
    },
  },
  state: { value: nativeState },
});
const full = mount(panel, {
  id,
  config,
  relay: {
    use(name: string) {
      assert.equal(name, 'vrstickt9-hud');
      return remote;
    },
  },
});
assert.equal(native.stage.style.width, '1000px');
assert.equal(full.stage.style.width, '100vw');
assert.equal(full.stage.style.height, '100vh');
assert.ok(!native.stage.hidden && full.stage.hidden);
const ready = pages.get('panel.js'),
  bubbles = pages.get('canvas.js');
assert.ok(ready && bubbles);
ready.notify('ready');
await setImmediate();
frameStep();
assert.equal(ready.requests, 0);
frameStep();
assert.equal(ready.requests, 1);
assert.equal(full.stage.rendered.text, '初始');
const pose = { valid: true, mat: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] };
const head = { width: 1000, height: 800, repaint: 1, shown: false };
const frame = {
  session: 'tracking',
  controllers: { left: {}, right: {} },
  poses: { standing: { head: pose, left: pose, right: pose } },
  layers: { 't9-head': head, 't9-left': { shown: true }, 't9-right': { shown: true } },
  actions: { '/actions/vrstick/in/LeftStick': { left: { bound: true, x: 0, y: 0 } } },
};
tick(frame);
await nextTick();
assert.equal(native.stage.hidden, false);
head.shown = true;
tick(frame);
await nextTick();
assert.equal(native.stage.hidden, true);
assert.equal(typeof receive, 'function');
for (const text of ['新', '新的', '新的内容']) {
  kb.state = { ...kb.state, text };
  watchKeyboard();
}
await setImmediate();
assert.equal(full.stage.rendered.text, '新的内容');
assert.equal(ready.requests, 1);
assert.equal(JSON.stringify(latest).includes('新的内容'), false);
ready.notify('failed');
tick(frame);
await nextTick();
assert.equal(native.stage.hidden, false);
assert.equal(native.stage.rendered.text, '新的内容');
assert.ok(ready.closed && !bubbles.closed);
pads.state.pad = null;
padChanged();
await nextTick();
assert.equal(native.stage.hidden, true);
assert.ok(bubbles.closed);
stopInput();
full.stop();
native.stop();
assert.equal(receive, null);
assert.equal(change, null);
console.log('PASS native panel → 1000 × 800 canvas → fallback, latest draft, pad signal, cleanup');
