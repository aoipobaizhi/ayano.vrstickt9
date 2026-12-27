import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInput, isKeyboard, isPadInput } from '../ayano.vrstickt9/src/input.ts';
import type { HudModel, InputAction, InputKeyboard, InputOptions } from '../ayano.vrstickt9/src/input.ts';

const keyboard: InputKeyboard = {
  ready: true,
  text: '示例',
  pack: { layoutName: 't9-keys', schema: 't9_pinyin' },
  settings: {},
  candidates: [],
};

function setup(options: Pick<InputOptions, 'slice'> = {}) {
  let now = 0;
  let frame: HudModel | undefined;
  const actions: InputAction[] = [];
  const input = createInput({
    ...options,
    draw: model => { frame = model; },
    act: action => actions.push(action),
    clock: () => now,
  });
  input.update(keyboard);
  input.left(0, 0);
  return {
    input,
    actions,
    view() {
      assert.ok(frame);
      return frame;
    },
    advance(ms: number) {
      now += ms;
      input.tick();
    },
  };
}

test('键盘状态无效时暂停输入，丢弃尚未回中的按键', () => {
  const { input, actions, view } = setup();
  for (const value of [
    null, undefined, [], {}, { text: 4 },
    { ...keyboard, pack: { layoutName: null } },
    { ...keyboard, settings: { pinMessage: '否' } },
    { ...keyboard, candidates: [{ index: Infinity, text: '字' }] },
    { ...keyboard, candidates: [{ index: 1, text: {} }] },
    { ...keyboard, candidates: new Array<unknown>(1) },
    { ...keyboard, candidatesNext: -1 },
    { ...keyboard, caret: '0' },
    { ...keyboard, canDictate: 0 },
  ]) {
    input.left(0, 1);
    assert.equal(view().leftIndex, 0);
    assert.equal(isKeyboard(value), false);
    input.update(value);
    assert.equal(view().ready, false);
    input.update(keyboard);
    input.left(0, 0);
  }
  assert.deepEqual(actions, []);
});

test('无效的手柄事件不能触发按键或改变预选词', () => {
  const { input, actions, view } = setup();
  input.update({ ...keyboard, candidates: [{ index: 2, text: '你' }, { index: 8, text: '呢' }] });
  for (const value of [
    null, undefined, [], true, '', {},
    { kind: 'tilt', slot: 8 }, { kind: 'tilt', slot: 0.2 }, { kind: 'tilt', slot: -1 },
    { kind: 'tilt', slot: '1' }, { kind: 'tilt' },
    { kind: 'key', hand: 'right', key: 'low', down: 1 },
    { kind: 'key', hand: 'right', key: 'unknown', down: true },
    { kind: 'key', hand: 'both', key: 'trigger', down: true },
  ]) {
    assert.equal(isPadInput(value), false);
    input.signal(value);
  }
  assert.equal(view().selected, '你');
  assert.deepEqual(actions, []);
  input.signal({ kind: 'tilt', slot: 1 });
  input.signal({ kind: 'tilt', slot: null });
  assert.equal(view().selected, '呢');
  assert.deepEqual(actions, []);
});

test('0.4.2 读取 ready，0.5 优先使用 status，失败和部署中都不能输入', () => {
  const { input, view } = setup();
  assert.equal(view().ready, true);
  input.update({ ...keyboard, ready: false });
  assert.equal(view().ready, false);
  input.update({ ...keyboard, ready: false, status: 'ready' });
  assert.equal(view().ready, true);
  for (const status of ['deploying', 'failed']) {
    input.update({ ...keyboard, status });
    assert.equal(view().ready, false);
  }
});

test('分页响应无效时保留选词，下一次翻页仍可重试', async () => {
  let calls = 0;
  const { input, view, actions } = setup({
    async slice() {
      calls++;
      if (calls === 1) return { items: [null], next: 9 };
      if (calls === 2) return { items: [{ index: 24, text: '字' }], next: '9' };
      return { items: [{ index: 24, text: '字' }], next: null };
    },
  });
  const candidates = Array.from({ length: 8 }, (_, index) => ({ index, text: '词' + index }));
  input.update({ ...keyboard, candidates, candidatesNext: 8 });
  async function nextPage() {
    for (const down of [true, false]) input.signal({ kind: 'key', hand: 'left', key: 'high', down });
    await Promise.resolve();
  }
  for (let i = 0; i < 2; i++) {
    await nextPage();
    assert.equal(view().feedback, '候选词加载失败，请重试');
    assert.equal(view().selected, '词0');
    assert.equal(view().page, 1);
  }
  await nextPage();
  assert.equal(view().selected, '字');
  assert.equal(view().page, 2);
  assert.equal(calls, 3);
  assert.deepEqual(actions, []);
});

test('手动推进时钟，长按 B 满 600 毫秒打开菜单，松开后再按关闭', () => {
  const { input, advance, view, actions } = setup();
  const button = (down: boolean) => input.signal({ kind: 'key', hand: 'right', key: 'high', down });
  button(true);
  advance(599);
  assert.equal(view().quick, null);
  advance(1);
  assert.equal(view().quick?.index, 0);
  button(false);
  assert.equal(view().quick?.index, 0);
  button(true);
  button(false);
  assert.equal(view().quick, null);
  assert.deepEqual(actions, []);
});
