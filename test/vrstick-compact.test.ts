import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import type { CandidateSlice, PadKey } from '@konkon-lab/foxpanel-sdk';
import type { Hand, InputKeyboard, VoiceCommand } from '../ayano.vrstickt9/src/input.ts';
import { itemAt, keyCode, keyboard, simulateHost, simulateInput, type Options } from './ime-fixture.ts';

const base = { ...keyboard, text: '仅测试' };
const words = [...'一二三四五六七八九十'].map((text, i) => ({ text, index: 11 + i * 3 }));

function mock(options: Options = {}, state: Partial<InputKeyboard> = {}) {
  const simulation = simulateInput({ candidateBar: true, ...options });
  const { flow } = simulation;
  flow.update({ ...base, ...state });
  flow.left(0, 0, 0);
  const tilt = (slot: number | null) => flow.signal({ kind: 'tilt', slot });
  const key = (hand: Hand, key: PadKey, down = true) => flow.signal({ kind: 'key', hand, key, down });
  return {
    ...simulation,
    tilt,
    key,
    tap(hand: Hand, k: PadKey) {
      key(hand, k);
      key(hand, k, false);
    },
    chord(down: boolean) {
      key('left', 'grip', down);
      key('right', 'grip', down);
    },
  };
}

test('单轮盘模式 X/Y 逐词选择，按住不重复，右扳机按引擎索引确认', () => {
  const { view, tilt, key, tap, actions } = mock({}, { candidates: words });
  assert.equal(view().candidateBar, true);
  assert.equal(view().rightIndex, 0);
  assert.equal(view().right.length, 8);
  assert.equal(view().selected, '一');
  assert.equal(view().hint, '');
  for (const slot of [0, 1, 2, 3, 4, 5, 6, 7, null]) tilt(slot);
  assert.equal(view().rightIndex, 0);
  key('left', 'high');
  key('left', 'high');
  assert.equal(view().rightIndex, 1);
  key('left', 'high', false);
  tap('left', 'high');
  tap('left', 'high');
  tap('left', 'low');
  assert.equal(view().selected, '三');
  assert.deepEqual(actions, []);
  tap('right', 'trigger');
  assert.deepEqual(actions, [{ kind: 'select', index: itemAt(words, 2).index }]);
});

test('单轮盘模式跨页进退各一词，换面键后用 A/B，换摇杆不影响面键', () => {
  for (const swapSticks of [false, true])
    for (const swapButtons of [false, true]) {
      const { view, flow, tilt, tap, actions, pulses } = mock(
        { swapSticks, swapButtons },
        { candidates: words }
      );
      const hand = swapButtons ? 'right' : 'left';
      const move = (dx: number) => tap(hand, dx === 1 ? 'high' : 'low');
      if (swapSticks) {
        flow.right(0, 0);
        flow.left(0.9, 0.3);
      } else tilt(2);
      assert.equal(view().selected, '一');
      move(-1);
      assert.equal(view().selected, '一');
      for (let i = 0; i < 8; i++) move(1);
      assert.equal(view().page, 2);
      assert.equal(view().rightIndex, 0);
      assert.equal(view().selected, '九');
      move(1);
      move(1);
      assert.equal(view().selected, '十');
      move(-1);
      move(-1);
      assert.equal(view().page, 1);
      assert.equal(view().selected, '八');
      assert.equal(pulses.at(-1), hand);
      move(1);
      assert.equal(view().selected, '九');
      if (swapSticks) flow.left(-0.9, 0.3);
      else tilt(6);
      assert.equal(view().selected, '九');
      assert.deepEqual(actions, []);
      tap('right', 'trigger');
      assert.deepEqual(actions, [{ kind: 'select', index: itemAt(words, 8).index }]);
    }
});

test('单轮盘模式不依赖左轴首帧，右杆离散输入在候选刷新后保留选词，重新编码时复位', () => {
  const { flow, tilt, tap, actions, view } = mock({ swapSticks: true });
  flow.suspend();
  flow.rightBinding(false, false);
  tilt(0);
  tilt(null);
  assert.deepEqual(actions.splice(0), [{ kind: 'key', code: 'KeyA', shift: false }]);
  const refresh = (composition: string) =>
    flow.update({ ...base, composition, candidates: words.map((item) => ({ ...item })) });
  refresh('2');
  tap('left', 'high');
  refresh('2');
  assert.equal(view().selected, '二');
  refresh('24');
  assert.equal(view().selected, '一');
  tap('left', 'high');
  tap('right', 'trigger');
  assert.deepEqual(actions, [{ kind: 'select', index: itemAt(words, 1).index }]);
});

test('单轮盘模式下空闲摇杆持续推住也能打字、移动光标、用握把发送和语音输入', () => {
  for (const swapSticks of [true, false])
    for (const swapButtons of [true, false]) {
      const voice: VoiceCommand[] = [];
      const { flow, actions, tap, tilt } = mock({
        swapSticks,
        swapButtons,
        instantSend: true,
        splitGrips: true,
        voice: (phase) => {
          voice.push(phase);
          return true;
        },
      });
      const hand = swapButtons ? 'right' : 'left';
      flow.suspend();
      if (swapSticks) flow.left(-0.9, 0.1);
      else tilt(6);
      const entry = swapSticks ? flow.right : flow.left;
      entry(0, 0);
      entry(0, 1);
      entry(0, 0);
      assert.deepEqual(actions.splice(0), [{ kind: 'key', code: 'KeyA', shift: false }]);
      tap(hand, 'low');
      tap(hand, 'high');
      assert.deepEqual(actions.splice(0).map(keyCode), ['ArrowLeft', 'ArrowRight']);
      tap('right', 'grip');
      assert.deepEqual(actions.splice(0), [{ kind: 'send' }]);
      tap('left', 'grip');
      assert.deepEqual(voice, ['start', 'stop']);
      assert.deepEqual(actions, []);
    }
});

test('候选不足八项时按需续取，等待期间不提交旧词，新编码使旧请求失效', async () => {
  for (const stale of [false, true]) {
    let finish: ((slice: CandidateSlice) => void) | undefined;
    const { view, flow, tap, actions } = mock(
      {
        slice: async (after) => {
          assert.equal(after, 18);
          return new Promise<CandidateSlice>((resolve) => {
            finish = resolve;
          });
        },
      },
      { candidates: words.slice(0, 2), candidatesNext: 18 }
    );
    tap('left', 'high');
    tap('left', 'high');
    tap('right', 'trigger');
    assert.deepEqual(actions, []);
    if (stale) flow.update({ ...base, candidates: words.slice(9) });
    assert.ok(finish);
    finish({ items: words.slice(2), next: null });
    await settle();
    assert.equal(view().selected, stale ? '十' : '三');
    assert.equal(view().rightIndex, stale ? 0 : 2);
    if (!stale) {
      flow.update({
        ...base,
        candidates: words.slice(0, 2).map((item) => ({ ...item })),
        candidatesNext: 18,
      });
      assert.equal(view().selected, '三');
    }
    assert.deepEqual(actions, []);
    tap('right', 'trigger');
    assert.deepEqual(actions, [{ kind: 'select', index: itemAt(words, stale ? 9 : 2).index }]);
  }
});

test('即时双握仅触发一次，单手重复握紧、长按、重连和草稿刷新均不重发', () => {
  const { actions, flow, chord, key } = mock({ instantSend: true });
  chord(true);
  assert.deepEqual(actions, [{ kind: 'send' }]);
  flow.tick(5000);
  flow.update({ ...base, text: '新草稿' });
  chord(true);
  for (const hand of ['left', 'right', 'left'] as const) {
    key(hand, 'grip', false);
    key(hand, 'grip');
  }
  flow.suspend();
  flow.left(0, 0);
  chord(true);
  key('right', 'grip', false);
  key('right', 'grip');
  assert.equal(actions.length, 1);
  chord(false);
  chord(true);
  chord(false);
  assert.deepEqual(actions, [{ kind: 'send' }, { kind: 'send' }]);
});

test('即时发送需要明确开启、非空正文、双杆回中、按键无冲突及无候选', () => {
  for (const state of [
    { text: '  ' },
    { composition: 'ni' },
    { candidates: words },
    { settings: { pinMessage: true } },
    { dictating: true },
  ]) {
    const { actions, chord } = mock({ instantSend: true }, state);
    chord(true);
    chord(false);
    assert.deepEqual(actions, []);
  }
  for (const flag of [undefined, false, 'true', 1]) {
    // 模拟未做类型检查的宿主向输入层传入非布尔值。
    const options: Options = {};
    Object.defineProperty(options, 'instantSend', { value: flag, enumerable: true });
    const { actions, chord } = mock(options);
    chord(true);
    chord(false);
    assert.deepEqual(actions, []);
  }
  for (const scenario of ['left', 'right', 'center', 'tracking', 'cancel']) {
    const { flow, key, chord, tilt, tap, actions } = mock({ candidateBar: false, instantSend: true });
    if (scenario === 'left') flow.left(0.8, 0);
    if (scenario === 'right') tilt(2);
    if (scenario === 'center') flow.left(0, 0.32);
    if (scenario === 'tracking') flow.binding(false);
    if (scenario === 'cancel') {
      key('left', 'grip');
      tap('right', 'high');
    }
    chord(true);
    chord(false);
    assert.deepEqual(actions, []);
  }
});

test('主进程可恢复双握模式，各项设置互相独立，诊断日志不包含草稿', (t) => {
  const config = {
    swapSticks: true,
    swapButtons: true,
    candidateBar: true,
    instantSend: true,
    splitGrips: false,
  };
  const { logs, actions, frame, signal, hud, dispose } = simulateHost(t, base, config);
  frame({
    session: 'tracking',
    controllers: { left: {}, right: {} },
    actions: { '/actions/vrstick/in/LeftStick': { left: { x: 0, y: 0, bound: true } } },
  });
  const current = hud();
  for (const key of ['swapSticks', 'swapButtons', 'candidateBar', 'instantSend', 'splitGrips'] as const) {
    assert.equal(current[key], config[key]);
  }
  for (const hand of ['left', 'right'] as const) signal({ kind: 'key', key: 'grip', hand, down: true });
  assert.deepEqual(actions, [{ kind: 'send' }]);
  assert.deepEqual(logs.slice(1), ['VRStick RightStick=missing']);
  const axes = {
    '/actions/vrstick/in/LeftStick': { left: { x: 0, y: 0, bound: true } },
    '/actions/vrstickright/in/RightStick': { right: { x: 0, y: 0, bound: false } },
  };
  const push = () => frame({ session: 'tracking', controllers: { left: {}, right: {} }, actions: axes });
  push();
  push();
  axes['/actions/vrstickright/in/RightStick'].right.bound = true;
  push();
  push();
  assert.deepEqual(logs.slice(1), [
    'VRStick RightStick=missing',
    'VRStick RightStick=unbound',
    'VRStick RightStick=analog',
  ]);
  assert.ok(logs.every((line) => !line.includes(base.text)));
  dispose();
});
test('自动送出保留正文和握把权限，单握或双握都能正式发送且只发送一次', () => {
  for (const splitGrips of [true, false])
    for (const instantSend of [true, false]) {
      const delay = splitGrips ? 400 : 1200;
      for (const trial of ['ok', 'empty', 'ime', 'pin', 'early', 'changed']) {
        if (instantSend && ['early', 'changed'].includes(trial)) continue;
        const source = {
          ...base,
          text: trial === 'empty' ? '' : base.text,
          composition: trial === 'ime' ? 'ni' : '',
          settings: { autoSend: true, pinMessage: trial === 'pin' },
        };
        const { flow, actions, view } = mock({ splitGrips, instantSend, sendMs: delay }, source);
        const key = (hand: Hand, down: boolean, t: number) =>
          flow.signal({ kind: 'key', hand, key: 'grip', down }, t);
        flow.tick(1800);
        assert.equal(view().text, source.text);
        assert.deepEqual(actions, []);
        if (!splitGrips) key('left', true, 1810);
        key('right', true, 1820);
        key('right', true, 1830);
        if (!instantSend) {
          assert.deepEqual(actions, []);
          if (trial === 'changed') flow.update({ ...source, text: '已继续输入' });
          flow.tick(1820 + delay - 1);
          assert.deepEqual(actions, []);
          if (trial !== 'early') flow.tick(1820 + delay);
          assert.deepEqual(actions, [], '长按到时先等松手');
        }
        const t = 1820 + (trial === 'early' ? delay - 1 : delay + 20);
        key('right', false, t);
        key('right', false, t + 1);
        if (!splitGrips) key('left', false, t + 2);
        assert.deepEqual(
          actions,
          trial === 'ok' ? [{ kind: 'send' }] : [],
          JSON.stringify({ trial, splitGrips, instantSend })
        );
        assert.equal(source.settings.autoSend, true);
      }
    }
});
