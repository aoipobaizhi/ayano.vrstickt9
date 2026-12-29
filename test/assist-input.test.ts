import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import type { AssistQuery, AssistSelection, AssistState } from '@ayano/input-assist';
import { createEngine } from '../ayano.inputassist/src/engine.ts';
import type { InputKeyboard } from '../ayano.vrstickt9/src/input.ts';
import type { AssistClient } from '../ayano.vrstickt9/src/adapter.ts';
import { simulateInput, type Options } from './ime-fixture.ts';

type Hand = 'left' | 'right';
type Key = 'low' | 'high' | 'trigger' | 'grip';
const pack = { layoutName: 't9-keys', schema: 't9_pinyin' };
const words = (...list: string[]) => list.map((text, i) => ({ text, index: 11 + i * 5 }));

function deferred() {
  let resolve: (value: unknown) => void = () => {};
  const promise = new Promise<unknown>(done => { resolve = done; });
  return { promise, resolve };
}

function setup(options: Options = {}) {
  const state: AssistState = { protocol: 1, revision: 'initial', context: true, learning: true, lexicons: true };
  const engine = createEngine(state);
  const queries: AssistQuery[] = [];
  const confirmations: AssistSelection[] = [];
  const client: AssistClient = {
    state,
    async query(input) { queries.push(input); return engine.query(input); },
    confirm(choice) { confirmations.push(choice); engine.confirm(choice); },
  };
  let now = 0;
  const { flow, actions, view } = simulateInput({ assist: client, auxiliaryPad: true, clock: () => now, ...options });
  function update(text: string, patch: Partial<InputKeyboard> = {}) {
    flow.update({
      status: 'ready', pack, lang: 'test', settings: {}, canDictate: true,
      text, caret: text.length, selStart: text.length, selEnd: text.length,
      composition: '', candidates: [], candidatesNext: null, ...patch,
    });
  }
  const key = (hand: Hand, key: Key, down: boolean) => flow.signal({ kind: 'key', hand, key, down }, ++now);
  const tap = (hand: Hand, name: Key) => { key(hand, name, true); key(hand, name, false); };
  const trigger = () => tap('right', 'trigger');
  const advance = (ms: number) => flow.tick(now += ms);
  update('');
  flow.left(0, 0, now);
  return { flow, actions, update, tap, trigger, key, advance, view, queries, confirmations, state };
}

test('有联想时第一次退格只收起联想，松开再按才删字，单双轮盘和换键行为一致', async () => {
  for (const candidateBar of [true, false]) for (const swapButtons of [false, true]) {
    const { update, key, actions, view, tap, confirmations } = setup({ candidateBar, swapButtons });
    const hand = swapButtons ? 'left' : 'right';
    update('等我');
    await settle();
    assert.equal(view().selected, '一下');
    assert.equal(view().prediction, true);
    key(hand, 'low', true);
    assert.equal(view().prediction, false);
    assert.equal(view().text, '等我');
    assert.equal(view().caret, 2);
    key(hand, 'low', true);
    update('等我');
    await settle();
    assert.equal(view().prediction, false);
    assert.equal(actions.length, 0);
    assert.equal(confirmations.length, 0);
    key(hand, 'low', false);
    tap(hand, 'low');
    assert.deepEqual(actions, [{ kind: 'key', code: 'Backspace', shift: false }]);
    update('等');
    await settle();
    assert.equal(view().prediction, false);
  }
});

test('普通拼音候选和没有联想的空闲状态下，第一次退格直接交给宿主', async () => {
  const { update, tap, actions } = setup();
  update('我', { composition: 'deng', candidates: words('等', '灯') });
  await settle();
  tap('right', 'low');
  update('我');
  await settle();
  tap('right', 'low');
  assert.deepEqual(actions.map(a => a.kind === 'key' && a.code), ['Backspace', 'Backspace']);
});

test('上屏后显示联想，右扳机直接确认，回执前不重复，回执后可继续联想', async () => {
  const { update, actions, view, trigger, confirmations } = setup();
  update('等我');
  await settle();
  assert.equal(view().selected, '一下');
  assert.equal(view().auxMode, 'candidates');
  assert.equal(view().composition, '');
  trigger();
  trigger();
  assert.deepEqual(actions, [{ kind: 'text', text: '一下' }]);
  assert.equal(confirmations.length, 0);
  update('等我一下');
  await settle();
  assert.equal(view().selected, '哦');
  assert.deepEqual(confirmations, [{ revision: 'initial', left: '等我', code: '', word: '一下' }]);
  trigger();
  assert.deepEqual(actions.at(-1), { kind: 'text', text: '哦' });
});

test('继续拨杆立即收起联想，候选未返回时按扳机不夹带空格', async () => {
  const { update, actions, view, trigger, flow } = setup();
  update('等我');
  await settle();
  flow.left(0, 1);
  assert.equal(view().prediction, false);
  trigger();
  flow.left(0, 0);
  trigger();
  assert.deepEqual(actions, [{ kind: 'key', code: 'KeyA', shift: false }]);
  update('等我', { composition: 'a', candidates: words('啊') });
  await settle();
  trigger();
  assert.deepEqual(actions.at(-1), { kind: 'select', index: 11 });
});

test('只传四字以内的前文和九键编码，排序不改变下标和重发后的高亮', async () => {
  const { update, queries, view, tap, trigger, actions, confirmations } = setup({ candidateBar: true });
  const patch = { composition: 'deng', candidates: words('等', '登', '邓', '灯') };
  update('能不能帮我打开', patch);
  await settle();
  assert.equal(view().selected, '灯');
  assert.deepEqual(queries, [{ revision: 'initial', left: '帮我打开', code: '3364' }]);
  tap('left', 'high');
  update('能不能帮我打开', { ...patch, candidates: [...patch.candidates] });
  assert.equal(view().selected, '等');
  tap('left', 'low');
  trigger();
  assert.deepEqual(actions, [{ kind: 'select', index: 26 }]);
  update('能不能帮我打开灯');
  assert.deepEqual(confirmations, [{ revision: 'initial', code: '3364', left: '帮我打开', word: '灯' }]);
});

test('双轮盘保持选词杆偏转时确认也会续词，必须回中才可再次确认', async () => {
  const { flow, update, actions, view, trigger } = setup();
  update('', { composition: 'ni hao', candidates: words('妳好', '你好') });
  await settle();
  flow.signal({ kind: 'tilt', slot: 1 });
  trigger();
  assert.deepEqual(actions, [{ kind: 'select', index: 16 }]);
  update('你好');
  await settle();
  assert.equal(view().selected, '呀');
  trigger();
  assert.equal(actions.length, 1);
  flow.signal({ kind: 'tilt', slot: null });
  trigger();
  assert.deepEqual(actions.at(-1), { kind: 'text', text: '呀' });
});

test('短按取消收起联想后不显示无操作提示，下一次扳机恢复空格', async () => {
  const app = setup();
  app.update('等我');
  await settle();
  app.tap('right', 'high');
  assert.equal(app.view().prediction, false);
  assert.equal(app.view().feedback, '');
  app.trigger();
  assert.deepEqual(app.actions, [{ kind: 'text', text: ' ' }]);
});

test('切换语言、继续输入、超时、移动光标、断连和退格后不接受旧联想', async () => {
  for (const reason of ['新输入', '超时', '断连', '退格', '切换', '光标', '英文']) {
    const wait = deferred();
    const state: AssistState = { protocol: 1, revision: 'current', learning: true, lexicons: true, context: true };
    const app = setup({ assist: { state, query: () => wait.promise, confirm() {} } });
    app.update('等我');
    if (reason === '新输入') { app.flow.left(0, 1); app.flow.left(0, 0); }
    if (reason === '超时') app.advance(250);
    if (reason === '断连') app.flow.binding(false);
    if (reason === '退格') app.tap('right', 'low');
    if (reason === '切换') app.flow.refreshAssist();
    if (reason === '英文') assert.equal(app.flow.toggleLanguage(), true);
    if (reason === '光标') app.update('等我', { caret: 1 });
    wait.resolve({ revision: 'current', words: ['一下'], prefer: [], extra: [] });
    await settle();
    assert.equal(app.view().prediction, false, reason);
    assert.equal(app.actions.length, reason === '新输入' || reason === '退格' ? 1 : 0);
  }
});

test('词库等待拼音回执时，长按 ABC 和左上键不会提前换层，也不会追加编码', () => {
  const { flow, actions, update, view, advance } = setup({ candidateBar: true });
  flow.left(1, 0);
  flow.left(0, 0);
  flow.left(0, 1);
  advance(650);
  assert.equal(view().layerHint, null);
  flow.left(0, 0);
  assert.equal(view().english, false);
  flow.left(-1, 1);
  advance(650);
  flow.left(0, 0);
  assert.equal(view().mode, 't9');
  assert.deepEqual(actions, [{ kind: 'key', code: 'KeyM', shift: false }]);
  update('', { composition: 'm', candidates: words('吗') });
  assert.equal(flow.toggleLanguage(), false);
  update('');
  assert.equal(flow.toggleLanguage(), true);
});

test('英文直接写入，不请求词库也不学习，切回中文仍按原协议排序、学习和联想', async () => {
  for (const candidateBar of [false, true]) {
    const { flow, actions, update, view, trigger, queries, confirmations } = setup({ candidateBar });
    update('等我');
    await settle();
    assert.equal(view().prediction, true);
    assert.equal(flow.toggleLanguage(), true);
    assert.equal(view().prediction, false);
    const requests = queries.length;
    flow.left(0, 1);
    flow.left(0, 0);
    flow.left(1, 0);
    flow.left(0, 0);
    assert.deepEqual(actions, [{ kind: 'text', text: 'b' }]);
    update('等我b');
    flow.refreshAssist();
    await settle();
    assert.equal(queries.length, requests);
    assert.deepEqual(confirmations, []);
    assert.equal(view().prediction, false);
    assert.equal(flow.toggleLanguage(), false);
    update('等我b帮我打开', { composition: 'deng', candidates: words('等', '登', '邓', '灯') });
    await settle();
    assert.equal(view().selected, '灯');
    assert.equal(flow.toggleLanguage(), false);
    trigger();
    assert.deepEqual(actions.at(-1), { kind: 'select', index: 26 });
    update('等我b帮我打开灯');
    await settle();
    assert.deepEqual(confirmations, [{ revision: 'initial', code: '3364', left: '帮我打开', word: '灯' }]);
    assert.deepEqual(queries.at(-1), { revision: 'initial', code: '', left: '我打开灯' });
  }
});

test('服务响应晚于选词、翻页或新输入时保持引擎索引', async () => {
  for (const reason of ['选词', '翻页', '新输入', '超时']) {
    const wait = deferred();
    const state: AssistState = { protocol: 1, revision: 'current', learning: true, lexicons: false, context: true };
    const app = setup({ assist: { state, query: () => wait.promise, confirm() {} } });
    app.update('开', { composition: 'deng', candidates: words(...'等登邓灯凳瞪蹬澄噔') });
    if (reason === '选词') { app.flow.signal({ kind: 'tilt', slot: 1 }); app.flow.signal({ kind: 'tilt', slot: null }); }
    if (reason === '翻页') app.tap('left', 'high');
    if (reason === '新输入') app.update('开', { composition: 'a', candidates: words('啊') });
    if (reason === '超时') app.advance(150);
    wait.resolve({ revision: 'current', words: [], prefer: [{ text: '灯', pinyin: 'deng' }], extra: [] });
    await settle();
    assert.equal(app.view().selected, reason === '选词' ? '登' : reason === '翻页' ? '噔' : reason === '新输入' ? '啊' : '等');
    app.trigger();
    assert.deepEqual(app.actions.at(-1), { kind: 'select', index: reason === '选词' ? 16 : reason === '翻页' ? 51 : 11 });
  }
});

test('未上屏、部分转换和正文不匹配不学习，禁用状态和选区不查询', async () => {
  for (const patch of [{ composition: 'deng' }, { selStart: 0 }, { dictating: true }, { mode: 'traditional' }, {}]) {
    const app = setup();
    app.update('开', { composition: 'deng', candidates: words('灯') });
    await settle();
    app.trigger();
    app.update(Object.keys(patch).length ? '开灯' : '开门', patch);
    assert.equal(app.confirmations.length, 0);
  }
  for (const patch of [{ mode: 'traditional' }, { settings: { pinMessage: true } }, { dictating: true }, { selStart: 0 }]) {
    const app = setup();
    app.update('等我', patch);
    await settle();
    assert.equal(app.queries.length, 0);
    assert.equal(app.view().prediction, false);
  }
});
