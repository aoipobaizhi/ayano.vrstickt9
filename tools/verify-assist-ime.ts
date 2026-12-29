// 在临时目录运行宿主键盘、九宫格语言包和两个构建后的组件。没有外部输出、麦克风或真实设备。
import assert from 'node:assert/strict';
import { mkdtempDisposableSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay, setImmediate as settle } from 'node:timers/promises';
import type { Caller } from '@konkon-lab/foxpanel-sdk';
import { isKeyboard, type Hand } from '../ayano.vrstickt9/src/input.ts';
import { record } from '../components/_shared/assist.ts';
import { createHost, type TestKeyboard } from './ime-fixture.ts';
import { createExtension, loadPlugin } from './assist-fixture.ts';

const source = process.argv[2] || process.env['FOXPANEL_APP'];
assert.ok(source, '请指定 FoxPanel 的 resources/app 目录。');
const appDir = resolve(source);
const root = join(appDir, 'dist/components');
const ime = await loadPlugin(join(root, 'yanuo.ime'));
const components = ['yanuo.layout-t9', 'yanuo.lang-t9'].map(id => {
  const dir = join(root, id);
  const json: unknown = JSON.parse(readFileSync(join(dir, 'component.json'), 'utf8'));
  assert.ok(record(json));
  const manifest = { requires: {}, provides: {}, contributes: {}, ...json };
  return { dir, manifest, id, active: true, on: true, serves: Object.keys(manifest.provides) };
});
type Service = { act(caller: Caller, action: unknown): unknown };
function canAct(api: unknown): api is Service {
  return record(api) && typeof api['act'] === 'function';
}
function valid(value: unknown): value is TestKeyboard {
  if (!isKeyboard(value) || !('packs' in value)) return false;
  return Array.isArray(value.packs) && value.packs.every(p => record(p) &&
    typeof p['id'] === 'string' && typeof p['layoutName'] === 'string' && typeof p['schema'] === 'string');
}
const caller: Caller = { component: 'ayano.vrstickt9', where: 'process' };
const noop = () => {};
const invisible = { state: null, provider: null, watch: () => noop, list: [], tell: assert.fail };
const effects: (() => unknown)[] = [], logs: string[] = [];
using sandbox = mkdtempDisposableSync(join(tmpdir(), 'input-assist-ime-'));
const dataDir = sandbox.path;
let service: Service | undefined;
let keyboardState: TestKeyboard | undefined;
let notify: ((value: TestKeyboard) => void) | undefined;
const pending: unknown[] = [];
const imeContext = {
  appDir, dataDir, effect(fn: () => () => unknown) { effects.push(fn()); },
  log(msg: string, level: string) { if (level === 'error') logs.push(msg); },
  storage: { async get() { return null; }, async set() {} }, state: { set: noop },
  app: { info: { components, locale: 'zh-Hans' }, watch: () => noop, clipboard: { read: assert.fail, write: assert.fail } },
  bus: { on: () => noop },
  relay: {
    use: () => invisible, every: () => invisible,
    serve(name: string, api: unknown) {
      assert.equal(name, 'keyboard');
      assert.ok(canAct(api));
      service = api;
      return {
        publish(value: unknown) {
          assert.ok(valid(value), '宿主键盘状态无效');
          keyboardState = structuredClone(value);
          notify?.(keyboardState);
        },
      };
    },
  },
};
function current() {
  assert.ok(keyboardState);
  return keyboardState;
}
function act(action: unknown) {
  assert.ok(service);
  pending.push(service.act(caller, structuredClone(action)));
}
async function drain() {
  do {
    await Promise.all(pending.splice(0));
    await settle();
  } while (pending.length);
  assert.deepEqual(logs, []);
}
async function clear() {
  act({ kind: 'clear' });
  await drain();
}
async function text(value: string) {
  act({ kind: 'text', text: value });
  await drain();
}
async function verify(single: boolean) {
  await using extension = await createExtension(dataDir, appDir);
  const host = createHost(current(), {
    candidateBar: single, swapSticks: true, swapButtons: false, dualGripSend: false, rightHoldSend: false, modeMs: 350,
  }, act, extension.remote);
  notify = state => host.kb.update(state);
  const set = single ? '/actions/vrstickright' : '/actions/vrstick';
  function stick(slot?: number) {
    const a = (slot ?? 0) * Math.PI / 4;
    host.frame({ session: 'tracking', controllers: { left: {}, right: {} }, actions: {
      [set + '/in/LeftStick']: { left: { x: 0, y: 0, bound: true } },
      [set + '/in/RightStick']: { right: { x: slot === undefined ? 0 : Math.sin(a),
        y: slot === undefined ? 0 : Math.cos(a), bound: true } },
    } });
  }
  async function tap(hand: Hand, key: 'low' | 'high' | 'trigger' | 'grip') {
    stick();
    for (const down of [true, false]) host.signal({ kind: 'key', hand, key, down });
    await drain();
  }
  async function enter(code: string) {
    for (const digit of code) {
      if (digit === '5') await tap('left', 'trigger');
      else {
        stick();
        stick('2369874'.indexOf(digit));
        stick();
        await drain();
      }
    }
  }
  const confirm = () => tap('right', 'trigger');
  const hud = host.hud;
  async function switchLanguage(english: boolean) {
    stick();
    stick(0);
    for (let i = 0; i < 4; i++) {
      await delay(100);
      stick(0);
    }
    stick();
    await drain();
    assert.equal(hud().english, english);
  }
  try {
    stick();
    await drain();
    await clear();
    await enter('64426');
    assert.equal(hud().selected, '你好');
    await confirm();
    assert.equal(current().text, '你好');
    assert.equal(current().composition, '');
    assert.equal(hud().prediction, true);
    if (!single) {
      assert.equal(hud().selected, '呀');
      await tap('left', 'high');
    }
    assert.equal(hud().selected, '啊', '重载后应优先显示已确认的个人选词');
    await confirm();
    assert.equal(current().text, '你好啊');
    await clear();
    await enter('336496');
    assert.equal(hud().selected, '等我');
    await confirm();
    assert.equal(hud().selected, '一下');
    await confirm();
    assert.equal(current().text, '等我一下');
    assert.equal(hud().prediction, true);
    await enter('64');
    assert.equal(hud().prediction, false);
    assert.equal(current().text, '等我一下');
    assert.ok(current().composition);
    await tap('right', 'high');
    assert.equal(current().composition, '');
    assert.equal(current().text, '等我一下');
    await clear();
    await enter('64426');
    await confirm();
    assert.equal(hud().prediction, true);
    const actions = host.actions.length;
    await tap('right', 'low');
    assert.equal(hud().prediction, false);
    assert.equal(host.actions.length, actions);
    assert.equal(current().text, '你好');
    assert.equal(current().caret, 2);
    await tap('right', 'low');
    assert.equal(current().text, '你');
    assert.equal(current().caret, 1);
    assert.equal(hud().prediction, false);
    await clear();
    await text('等我');
    assert.equal(hud().prediction, true);
    await tap('right', 'high');
    assert.equal(hud().prediction, false);
    await confirm();
    assert.equal(current().text, '等我 ');
    for (const [prefix, word] of [['地铁', '站'], ['耳机', '线']] as const) {
      await clear();
      await text(prefix);
      await enter('9426');
      assert.equal(hud().selected, word);
      await confirm();
      assert.equal(current().text, prefix + word);
    }
    await clear();
    await text('听音乐');
    assert.ok(hud().right.includes('会'), '宿主自带词表');
    await tap('right', 'grip');
    assert.equal(current().text, '');
    assert.equal(hud().prediction, false);

    const request = extension.request;
    if (!single) {
      await request({ op: 'save', word: '星狐小窝', pinyin: 'xing hu xiao wo' });
      await request({ op: 'save', word: '星狐小房间', pinyin: 'xing hu xiao fang jian' });
    }
    const saved = (await request({ op: 'search', book: 'mine', query: '星狐小窝' })).hits?.[0];
    assert.ok(saved && saved.code === '946448942696');
    // 先通过手柄实际输入大小写，再切回同一份词库。复用上一轮写入的自选词。
    await switchLanguage(true);
    for (const direction of [-2, 10 / 3]) { // GHI 组，左侧 H 和右下方 i
      await enter('4');
      assert.equal(hud().letters, 'GHI');
      stick(direction);
      stick();
      await drain();
    }
    assert.equal(current().text, 'Hi');
    assert.equal(current().composition, '');
    await switchLanguage(false);
    await enter(saved.code);
    assert.equal(hud().selected, saved.word);
    await confirm();
    assert.equal(current().text, 'Hi星狐小窝');
    await clear();
    await text('欢迎来到');
    await enter(saved.code);
    assert.equal(hud().selected, '星狐小窝', current().composition);
    await confirm();
    assert.equal(current().text, '欢迎来到星狐小窝');
    assert.equal(current().composition, '');
    await clear();
    await text('星狐');
    assert.ok(hud().right.includes('小窝'));
    await clear();
    await enter(saved.code);
    assert.equal(hud().selected, '星狐小窝');
    await tap('right', 'high');
    assert.equal(current().text, '');
    assert.equal(current().composition, '');

    if (single && process.argv.includes('--online')) {
      const book = 'wx.taifeng', query = '台风达维';
      const row = (await request({ op: 'search', book, query })).hits?.[0];
      assert.ok(row && row.word === query);
      await request({ op: 'add', book });
      await enter(row.code);
      assert.ok(hud().right.includes(row.word));
      for (let i = 0; i < 8 && hud().selected !== row.word; i++) await tap('left', 'high');
      assert.equal(hud().selected, row.word);
      await confirm();
      assert.equal(current().text, row.word);
      await clear();
      await request({ op: 'save', ...row });
      await request({ op: 'remove', book });
      await enter(row.code);
      assert.equal(hud().selected, row.word);
      await confirm();
      assert.equal(current().text, row.word);
      await clear();
      console.log('已验证网络取词、整库上屏、收藏及移库后再次上屏');
    }
    assert.deepEqual(extension.logs, []);
    assert.equal(host.clipboardReads, 0);
    console.log('通过', single ? '单轮盘' : '双轮盘', '真实键盘、中英文混输、连续联想、两段退格、选词、学习与自选词');
    return extension.root;
  } finally {
    notify = undefined;
    host.dispose();
  }
}
try {
  await ime.apply(imeContext);
  const until = performance.now() + 90_000;
  while (keyboardState?.status !== 'ready' && performance.now() < until && !logs.length) await delay(30);
  assert.deepEqual(logs, []);
  assert.equal(current().status, 'ready');
  assert.equal(current().pack?.schema, 't9_pinyin');
  await verify(false);
  const folder = await verify(true);
  const db = new DatabaseSync(join(folder, 'habits.sqlite3'), { readOnly: true });
  try {
    const uses = db.prepare('SELECT uses FROM habits WHERE preceding=? AND word=? AND code=?');
    assert.equal(uses.get('你好', '啊', '')?.['uses'], 2);
    assert.equal(uses.get('等我', '一下', '')?.['uses'], 2);
    assert.equal(db.prepare("SELECT count(*) AS n FROM habits WHERE word GLOB '*[a-zA-Z]*'").get()?.['n'], 0);
    assert.equal(db.prepare('PRAGMA integrity_check').get()?.['integrity_check'], 'ok');
    console.log('通过 SQLite 词频和完整性检查');
  } finally { db.close(); }
} finally {
  for (const release of effects.reverse()) await release();
}
