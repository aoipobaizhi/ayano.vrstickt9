import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import plugin from '../ayano.vrstickt9/main.js';

const pack = { id: 'yanuo.lang-t9', layoutName: 't9-keys', schema: 't9_pinyin' };
const toggle = { kind: 'dictate' };
const send = { kind: 'send' };

// The keyboard and panel acknowledgements are deliberately independent of the
// controller. In particular, dictate is a toggle, not an idempotent stop command.
function setup(t, initial = {}, settings = {}) {
  const actions = [];
  const copies = [];
  let reads = 0;
  const clipboard = {
    write(text) { copies.push(text); },
    read() { reads++; return ''; }
  };
  t.after(() => assert.equal(reads, 0, '不应读取剪贴板'));
  const cleanups = [];
  let signal, frame, event, hud;
  function remote(state) {
    const listeners = new Set();
    return {
      state,
      watch(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      update(patch) {
        this.state = { ...this.state, ...patch };
        for (const fn of listeners) fn(this.state);
      }
    };
  }
  const kb = remote({
    status: 'ready', pack, packs: [pack], lang: pack.id, settings: {},
    text: '草稿', caret: 2, composition: '', candidates: [],
    canDictate: true, dictating: false, dictation: '', ...initial
  });
  const record = (method, action) => {
    assert.equal(method, 'act');
    actions.push(action);
  };
  kb.tell = record;
  kb.call = async (...args) => record(...args);
  const panels = remote({ connected: true, pad: plugin.name });
  const handle = {
    onFrame(fn) { frame = fn; }, onEvent(fn) { event = fn; },
    setActionSets() {}, pulse() {}, release() {}
  };
  plugin.apply({
    id: plugin.name,
    config: { splitGrips: true, instantSend: true, ...settings },
    app: { clipboard },
    relay: { use: name => ({ keyboard: kb, panels })[name] },
    xr: { acquire: () => handle },
    bus: { on(channel, fn) { if (channel === 'ayano.vrstickt9/pad') signal = fn; } },
    state: { set(state) { hud = state.hud; } },
    effect(fn) { cleanups.push(fn()); }
  });
  function dispose() {
    for (const fn of cleanups.splice(0).reverse()) fn?.();
  }
  t.after(dispose);
  const tick = (overrides = {}) => frame({
    session: 'tracking', controllers: { left: {}, right: {} },
    actions: {
      '/actions/vrstick/in/LeftStick': { left: { x: 0, y: 0, bound: true } },
      '/actions/vrstick/in/RightStick': { right: { x: 0, y: 0, bound: true } }
    },
    ...overrides
  });
  const key = (hand, key, down) => signal({ kind: 'key', key, hand, down });
  tick();
  return {
    kb, actions, copies, tick, dispose, hud: () => hud,
    left: down => key('left', 'grip', down), right: down => key('right', 'grip', down),
    trigger: down => key('left', 'trigger', down),
    cancel() { key('right', 'high', true); key('right', 'high', false); },
    loseTracking: () => tick({ controllers: { left: {} } }),
    disconnect: () => event({ kind: 'disconnected' }),
    leave: () => panels.update({ pad: null })
  };
}

function timedSetup(t, settings) {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const app = setup(t, {}, settings);
  function advance(ms) {
    const end = now + ms;
    // XR pauses input when the gap between two tracking frames exceeds 250 ms.
    while (now < end) {
      now = Math.min(now + 100, end);
      app.tick();
    }
  }
  return { ...app, advance, pause(ms) { now += ms; } };
}

for (const [copyMs, expected] of [[undefined, 650], [100, 350], [950, 950], [2200, 1500]]) {
  test('左扳机按满 ' + expected + ' ms 立即复制整个草稿一次，松手不输入 5', t => {
    const { kb, actions, copies, trigger, advance, tick } = timedSetup(t, { copyMs });
    const text = ' 第一句\n第二句 🦊 ';
    kb.update({
      text, caret: 4, selStart: 1, selEnd: 4,
      composition: 'ni', candidates: [{ text: '你', index: 0 }]
    });
    const before = structuredClone(kb.state);
    trigger(true);
    advance(expected - 1);
    tick();
    trigger(true);
    assert.deepEqual(copies, []);
    assert.deepEqual(actions, []);
    advance(1);
    assert.deepEqual(copies, [text]);
    tick();
    advance(expected + 50);
    trigger(false);
    trigger(false);
    assert.deepEqual(copies, [text]);
    assert.deepEqual(actions, []);
    assert.deepEqual(kb.state, before);
  });
}

test('左扳机在阈值前松手只输入一次 5，下次长按仍能复制', t => {
  const { trigger, advance, actions, copies } = timedSetup(t);
  trigger(true);
  advance(649);
  assert.deepEqual(actions, []);
  trigger(false);
  trigger(false);
  assert.deepEqual(actions, [{ kind: 'key', code: 'KeyJ', shift: false }]);
  assert.deepEqual(copies, []);
  trigger(true);
  advance(650);
  trigger(false);
  assert.deepEqual(copies, ['草稿']);
  assert.equal(actions.length, 1);
});

for (const [label, interrupt] of [
  ['控制器丢失', app => app.loseTracking()],
  ['XR 断开', app => app.disconnect()],
  ['跟踪帧中断', app => app.pause(300)],
  ['按 B 取消', app => app.cancel()],
  ['面板退出', app => app.leave()],
  ['组件卸载', app => app.dispose()],
  ['外部听写开始', app => app.kb.update({ dictating: true, dictation: '临时' })]
]) {
  test('左扳机长按期间' + label + '，不复制也不补 5', t => {
    const app = timedSetup(t);
    app.trigger(true);
    app.advance(400);
    interrupt(app);
    app.advance(800);
    app.trigger(false);
    assert.deepEqual(app.copies, []);
    assert.deepEqual(app.actions, []);
  });
}

for (const [label, state] of [
  ['空正文', { text: '', caret: 0 }],
  ['仅有未确认拼音', { text: '', caret: 0, composition: 'ni', candidates: [{ text: '你', index: 0 }] }],
  ['听写中', { dictating: true, dictation: '临时' }]
]) {
  test(label + '时长按左扳机不覆盖剪贴板，不提交也不输入 5', t => {
    const { trigger, advance, kb, actions, copies } = timedSetup(t);
    kb.update(state);
    trigger(true);
    advance(800);
    trigger(false);
    assert.deepEqual(copies, []);
    assert.deepEqual(actions, []);
  });
}

test('听写尚未回执、录音中及等待识别时，左扳机均不能复制或输入', t => {
  const { trigger, left, kb, advance, copies, actions } = timedSetup(t);
  function hold() {
    trigger(true);
    advance(700);
    trigger(false);
  }
  left(true);
  hold();
  kb.update({ dictating: true, dictation: '临时' });
  hold();
  left(false);
  kb.update({ dictating: false, dictation: '' });
  hold();
  kb.update({ text: '草稿你好', caret: 4 });
  assert.deepEqual(copies, []);
  assert.deepEqual(actions, [toggle, toggle]);
});

test('左握按下开始听写，松开停止，临时结果及延迟回写由 IME 处理', async t => {
  const { left, right, kb, actions, hud, tick } = setup(t);
  left(true);
  left(true);
  await settle();
  assert.deepEqual(actions, [toggle]);
  kb.update({ dictating: true, dictation: '你' });
  assert.equal(hud().voicePhase, 'listening');
  assert.equal(hud().dictation,'你');
  tick();
  left(true);
  kb.update({ dictation: '你好' });
  assert.deepEqual(actions, [toggle]);
  left(false);
  left(false);
  await settle();
  assert.deepEqual(actions, [toggle, toggle]);
  kb.update({ dictating: false, dictation: '' });
  assert.equal(hud().voicePhase, 'processing');
  assert.equal(hud().ready, false);
  right(true); right(false);
  kb.update({ text: '草稿你好', caret: 4 });
  tick();
  assert.equal(hud().voicePhase,'');
  assert.equal(hud().text, '草稿你好');
  assert.deepEqual(actions, [toggle, toggle]);
});

test('右握默认点按即发，不受旧 instantSend 关闭影响', t => {
  const { right, actions } = setup(t, {}, { instantSend: false });
  right(true);
  assert.deepEqual(actions, [send]);
  right(false);
  assert.deepEqual(actions, [send]);
});

test('右握立即发送一次，按住、刷新草稿与松开均不重发', async t => {
  const { right, kb, actions, tick } = setup(t, {}, { rightHoldSend: false });
  right(true);
  await settle();
  assert.deepEqual(actions, [send]);
  kb.update({ text: '下一条', caret: 3 });
  tick();
  right(true);
  right(false);
  await settle();
  assert.deepEqual(actions, [send]);
});

for (const [rightHoldMs, expected] of [[undefined, 800], [100, 300], [650, 650], [3000, 2400]]) {
  test('右握长按 ' + expected + ' ms，提前松开取消，进度满后松开才发', t => {
    const { right, advance, hud, actions } = timedSetup(t, {
      rightHoldSend: true, rightHoldMs, sendMs: 1700
    });
    right(true);
    advance(expected - 1);
    assert.ok(hud().progress > 0 && hud().progress < 1);
    right(false);
    assert.equal(hud().progress, 0);
    assert.deepEqual(actions, []);
    right(true);
    advance(expected);
    assert.equal(hud().progress, 1);
    advance(200);
    assert.deepEqual(actions, []);
    right(false);
    assert.deepEqual(actions, [send]);
    assert.equal(hud().progress, 0);
  });
}

test('右握长按时按左握取消发送，松开双手后左握仍能独立听写', t => {
  const { left, right, kb, actions, advance, hud } = timedSetup(t, { rightHoldSend: true });
  for (const elapsed of [400, 800]) {
    right(true);
    advance(elapsed);
    assert.equal(hud().progress, elapsed / 800);
    left(true);
    assert.equal(hud().progress, 0);
    advance(900);
    left(false);
    right(false);
    assert.deepEqual(actions, []);
  }
  left(true);
  assert.deepEqual(actions, [toggle]);
  kb.update({ dictating: true });
  left(false);
  assert.deepEqual(actions, [toggle, toggle]);
  kb.update({ dictating: false, text: '草稿你好', caret: 4 });
  assert.equal(hud().text, '草稿你好');
  assert.deepEqual(actions, [toggle, toggle]);
});

test('双握把确认发送开启后，左握把不启动语音，两侧按下只发送一次', t => {
  const { left, right, hud, actions } = setup(t, {}, {
    dualGripSend: true, splitGrips: true, instantSend: true, rightHoldSend: true
  });
  assert.equal(hud().splitGrips, false);
  left(true);
  assert.deepEqual(actions, []);
  right(true);
  assert.deepEqual(actions, [send]);
  left(false); right(false);
  assert.deepEqual(actions, [send]);
});

test('双握把确认发送关闭时，左握语音右握长按发送，新开关优先于旧设置', t => {
  const { left, right, advance, hud, actions } = timedSetup(t, {
    dualGripSend: false, splitGrips: false, rightHoldSend: true, rightHoldMs: 500
  });
  assert.equal(hud().splitGrips, true);
  right(true);
  advance(500);
  assert.deepEqual(actions, []);
  right(false);
  assert.deepEqual(actions, [send]);
  left(true);
  assert.deepEqual(actions, [send,toggle]);
});

test('旧双握即发不受右握长按设置影响', t => {
  const { right, left, actions, advance } = timedSetup(t, {
    splitGrips: false, instantSend: true, rightHoldSend: true, rightHoldMs: 300
  });
  right(true);
  advance(500);
  assert.deepEqual(actions, []);
  left(true);
  assert.deepEqual(actions, [send]);
  right(false);
  left(false);
  assert.deepEqual(actions, [send]);
});

test('旧双握长按仅使用 sendMs，关闭右握长按不会变成点按发送', t => {
  const { right, left, actions, hud, advance } = timedSetup(t, {
    splitGrips: false, instantSend: false, sendMs: 1600, rightHoldSend: false, rightHoldMs: 300
  });
  left(true);
  assert.deepEqual(actions, []);
  right(true);
  advance(800);
  assert.equal(hud().progress, .5);
  advance(800);
  assert.equal(hud().progress, 1);
  assert.deepEqual(actions, []);
  left(false);
  right(false);
  assert.deepEqual(actions, [send]);
});

test('左握听写期间右握无效，松开左右握把都不会发送', async t => {
  const { left, right, kb, actions } = setup(t);
  left(true);
  await settle();
  kb.update({ dictating: true, dictation: '未完成' });
  right(true);
  assert.deepEqual(actions, [toggle]);
  left(false);
  await settle();
  kb.update({ dictating: false, dictation: '' });
  right(false);
  assert.deepEqual(actions, [toggle, toggle]);
});

test('外部已开启听写时，握把、跟踪丢失及退出均不接管或发送', async t => {
  const { left, right, loseTracking, leave, actions } = setup(t, { dictating: true });
  left(true);
  right(true);
  right(false);
  left(false);
  loseTracking();
  leave();
  await settle();
  assert.deepEqual(actions, []);
});

test('未选词或听写服务不可用时，不启动听写', async t => {
  for (const state of [
    { composition: 'ni' },
    { candidates: [{ text: '你', index: 0 }] },
    { canDictate: false }
  ]) {
    const { left, actions } = setup(t, state);
    left(true);
    left(false);
    await settle();
    assert.deepEqual(actions, [], JSON.stringify(state));
  }
});

test('左握瞬按，开始状态延迟到达时也只停止一次', async t => {
  const { left, kb, actions, tick } = setup(t);
  left(true);
  left(false);
  left(false);
  await settle();
  kb.update({ dictating: true });
  await settle();
  kb.update({ dictating: true, dictation: '临时' });
  tick();
  await settle();
  assert.deepEqual(actions, [toggle, toggle]);
  kb.update({ dictating: false, dictation: '' });
  left(false);
  await settle();
  assert.deepEqual(actions, [toggle, toggle]);
});

test('听写服务提前结束时，松开左握不会反向开启麦克风', async t => {
  const { left, kb, actions } = setup(t);
  left(true);
  await settle();
  kb.update({ dictating: true });
  kb.update({ dictating: false });
  left(false);
  await settle();
  assert.deepEqual(actions, [toggle]);
});

for (const [label, exit] of [
  ['控制器丢失', 'loseTracking'], ['XR 断开', 'disconnect'],
  ['面板退出', 'leave'], ['组件卸载', 'dispose']
]) {
  test(label + '后不能启动听写，受控会话只停止一次', async t => {
    for (const started of [false, true]) {
      const app = setup(t);
      if (started) {
        app.left(true);
        await settle();
        app.kb.update({ dictating: true });
      }
      app[exit]();
      await settle();
      app.left(false);
      app.left(true);
      app.left(false);
      await settle();
      assert.deepEqual(app.actions, started ? [toggle, toggle] : []);
    }
  });
}
