import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { KeyCode, PadKey } from '@konkon-lab/foxpanel-sdk';
import type { Hand, InputKeyboard } from '../ayano.vrstickt9/src/input.ts';
import { itemAt, simulateInput, type Options } from './ime-fixture.ts';

const base = {
  status: 'ready',
  text: '',
  composition: '',
  candidates: [],
  settings: {},
  pack: { layoutName: 't9-keys', schema: 't9_pinyin' },
};
const words = [...'一二三四五六七八九'].map((text, i) => ({ text, index: 11 + 3 * i }));
const symbols = [...'，。？！、…～：'];
const symbols2 = [...'“”（）《》；', '——'];
const text = (text: string) => ({ kind: 'text', text });
const key = (code: KeyCode) => ({ kind: 'key', code, shift: false });

function mock({ swapSticks = true, analog = true, ...options }: Options & { analog?: boolean } = {}) {
  let now = 0;
  const simulation = simulateInput({ auxiliaryPad: true, swapSticks, ...options });
  const { flow } = simulation;
  const update = (data: Partial<InputKeyboard>) => flow.update({ ...base, ...data });
  const stick = (right: boolean, slot: number | null) => {
    const angle = ((slot ?? 0) * Math.PI) / 4;
    const x = Math.sin(angle);
    const y = slot === null ? 0 : Math.cos(angle);
    if (!right) flow.left(x, y, ++now);
    else if (swapSticks && analog) flow.right(x, y, ++now);
    else flow.signal({ kind: 'tilt', slot }, ++now);
  };
  const entry = (slot: number | null) => stick(swapSticks, slot);
  const aux = (slot: number | null) => stick(!swapSticks, slot);
  const tap = (hand: Hand, key: PadKey) => {
    for (const down of [true, false]) flow.signal({ kind: 'key', hand, key, down }, ++now);
  };
  update({});
  stick(false, null);
  stick(true, null);
  return {
    ...simulation,
    entry,
    aux,
    update,
    tap,
    type(slot: number) {
      entry(slot);
      entry(null);
    },
    pick(slot: number) {
      aux(slot);
      aux(null);
    },
    wait(ms: number) {
      flow.tick((now += ms));
    },
    chord(down: boolean) {
      for (const hand of ['left', 'right'] as const)
        flow.signal({ kind: 'key', hand, key: 'grip', down }, ++now);
    },
  };
}

test('符号盘跟随选词手，滚动高亮不写入，回中仅写末项一次', () => {
  for (const swapSticks of [false, true]) {
    const { view, aux, actions, pulses } = mock({ swapSticks });
    assert.equal(view().mode, 't9');
    assert.equal(view().auxMode, 'symbols');
    assert.deepEqual(view().right, symbols);
    assert.equal(view().selected, '');
    for (let i = 0; i < 8; i++) {
      aux((i + 1) % 8);
      aux(i);
      assert.equal(view().rightIndex, i);
      assert.equal(view().selected, '');
      assert.deepEqual(actions, []);
      aux(null);
      aux(null);
      assert.deepEqual(actions.splice(0), [text(itemAt(symbols, i))]);
      assert.deepEqual(pulses.splice(0), [swapSticks ? 'left' : 'right']);
      assert.equal(view().rightIndex, null);
    }
  }
});

for (const [name, layout] of [
  ['双轮', {}],
  ['传统双轮', { auxiliaryPad: false }],
] as const) {
  test(name + '选词杆按住时，只有右扳机确认，回中前不重复确认或误输标点', () => {
    for (const swapSticks of [false, true]) {
      const { update, aux, tap, view, actions } = mock({ ...layout, swapSticks, swapButtons: true });
      update({ composition: '2', candidates: words });
      assert.equal(view().rightIndex, 0);
      aux(1);
      assert.equal(view().rightIndex, 1);
      assert.equal(view().selected, '二');
      assert.deepEqual(actions, []);
      tap('right', 'trigger');
      assert.deepEqual(actions.splice(0), [{ kind: 'select', index: itemAt(words, 1).index }]);
      aux(2);
      tap('right', 'trigger');
      assert.deepEqual(actions, [], '原候选尚未刷新时不能确认两次');
      update({ text: '二' });
      tap('right', 'trigger');
      assert.deepEqual(actions, [], '候选已消失但选词杆未回中时不能误输空格');
      aux(3);
      aux(null);
      aux(null);
      assert.deepEqual(actions, []);
      tap('right', 'trigger');
      assert.deepEqual(actions, [text(' ')]);
    }
  });

  test(name + '等值刷新保留当前词，换页、重输、取消或断联重置首选', () => {
    const { update, aux, pick, tap, view, flow, actions } = mock({ ...layout, swapSticks: false });
    const refresh = (composition: string) =>
      update({ composition, candidates: words.map((item) => ({ ...item })) });
    function selected(index: number, word: string) {
      assert.equal(view().rightIndex, index);
      assert.equal(view().selected, word);
    }
    refresh('2');
    pick(1);
    refresh('2');
    selected(1, '二');
    tap('left', 'high');
    selected(0, '九');
    refresh('2');
    assert.equal(view().page, 2);
    selected(0, '九');
    tap('left', 'low');
    selected(0, '一');
    pick(1);
    selected(1, '二');
    refresh('24');
    selected(0, '一');
    aux(1);
    selected(1, '二');
    tap('right', 'high');
    aux(null);
    selected(0, '一');
    pick(1);
    selected(1, '二');
    flow.binding(false);
    flow.binding(true);
    flow.left(0, 0);
    selected(0, '一');
    assert.deepEqual(actions, []);
    tap('right', 'trigger');
    assert.deepEqual(actions, [{ kind: 'select', index: itemAt(words, 0).index }]);
  });
}

test('双轮长拨左上直达数字，短拨切换数字和符号，数字和翻页键不改变拼音盘', () => {
  for (const swapSticks of [false, true])
    for (const swapButtons of [false, true]) {
      const { view, entry, type, actions, pulses, pick, tap, wait, update } = mock({
        swapSticks,
        swapButtons,
      });
      const pageHand = swapButtons ? 'right' : 'left';
      entry(7);
      wait(649);
      assert.equal(view().auxMode, 'symbols');
      assert.ok(!view().layerHint);
      assert.deepEqual(pulses, []);
      wait(1);
      assert.deepEqual(view().layerHint, { wheel: 'entry', slot: 7, target: 'digits' });
      assert.equal(view().auxMode, 'symbols');
      entry(null);
      entry(null);
      assert.equal(view().auxMode, 'digits');
      assert.deepEqual(view().right, [...'12345678']);
      assert.ok(!view().layerHint);
      assert.deepEqual(actions, []);
      type(7);
      assert.equal(view().auxMode, 'symbols');
      type(7);
      assert.equal(view().auxMode, 'digits');
      assert.equal(view().mode, 't9');
      assert.equal(view().center, '5');
      assert.deepEqual(view().left, [...'23698741']);
      assert.deepEqual(view().right, [...'12345678']);
      assert.equal(view().selected, '');
      assert.match(view().hint, swapButtons ? /A 输入 9.*B 输入 0/ : /X 输入 9.*Y 输入 0/);
      for (let i = 0; i < 8; i++) {
        pick(i);
        update({ text: '12345678'.slice(0, i + 1) });
      }
      tap(pageHand, 'low');
      tap(pageHand, 'high');
      assert.deepEqual(actions.splice(0), [...'1234567890'].map(text));
      type(7);
      assert.equal(view().auxMode, 'symbols');
      type(7);
      tap(swapButtons ? 'left' : 'right', 'high');
      assert.equal(view().auxMode, 'symbols');
      assert.deepEqual(actions, []);
    }
});

test('长按任一标点到时显示气泡，回中切换符号层且不写入文字', () => {
  for (const swapSticks of [false, true]) {
    const { aux, wait, view, actions } = mock({ swapSticks, modeMs: 450 });
    for (let i = 0; i < 8; i++)
      for (const next of ['symbols2', 'symbols']) {
        aux(i);
        wait(449);
        assert.ok(!view().layerHint);
        wait(1);
        assert.deepEqual(view().layerHint, { wheel: 'choices', slot: i, target: next });
        assert.notEqual(view().auxMode, next);
        aux(null);
        assert.equal(view().auxMode, next);
        assert.ok(!view().layerHint);
        assert.deepEqual(actions, []);
      }
  }
});

test('离开已长按的格子取消气泡，新格重新计时，短拨只输入新格', () => {
  for (const swapSticks of [false, true]) {
    const { entry, aux, view, wait, tap, actions } = mock({ swapSticks, swapButtons: swapSticks });
    aux(0);
    wait(650);
    assert.ok(view().layerHint);
    aux(1);
    assert.ok(!view().layerHint);
    wait(500);
    aux(null);
    assert.deepEqual(actions.splice(0), [text('。')]);
    entry(7);
    wait(650);
    assert.ok(view().layerHint);
    entry(0);
    entry(null);
    assert.deepEqual(actions.splice(0), [key('KeyA')]);
    assert.equal(view().auxMode, 'symbols');
    aux(2);
    wait(650);
    aux(3);
    wait(649);
    assert.ok(!view().layerHint);
    wait(1);
    aux(null);
    assert.equal(view().auxMode, 'symbols2');
    tap(swapSticks ? 'left' : 'right', 'high');
    assert.equal(view().auxMode, 'symbols');
    assert.deepEqual(actions, []);
  }
});

test('自定义两层符号按方向逐格生效，空槽回退且重复项、表情与连写均完整输入', () => {
  const first = ['……', '！', '', '？', '！', '👩‍💻', 'OK', ' '];
  const second = ['「', '」', '『', '』', '［', '］', '', '——'];
  const { view, aux, wait, pick, actions } = mock({ symbolRows: [first, second] });
  for (const row of [
    [...first.slice(0, 2), itemAt(symbols, 2), ...first.slice(3)],
    [...second.slice(0, 6), itemAt(symbols2, 6), '——'],
  ]) {
    assert.deepEqual(view().right, row);
    for (let i = 0; i < 8; i++) pick(i);
    assert.deepEqual(actions.splice(0), row.map(text));
    aux(0);
    wait(650);
    aux(null);
  }
  assert.equal(view().auxMode, 'symbols');
  assert.deepEqual(mock().view().right, symbols);
});

test('长按数字或候选不触发符号气泡，断联和开始拼音清除待切层动作', () => {
  for (const swapSticks of [false, true]) {
    const { view, aux, type, entry, update, wait, actions, flow } = mock({ swapSticks });
    type(7);
    aux(7);
    wait(1800);
    assert.ok(!view().layerHint);
    aux(null);
    assert.deepEqual(actions.splice(0), [text('8')]);
    type(7);
    aux(2);
    wait(650);
    assert.ok(view().layerHint);
    update({ composition: '2', candidates: words });
    assert.ok(!view().layerHint);
    aux(null);
    aux(1);
    wait(1800);
    assert.equal(view().rightIndex, 1);
    assert.ok(!view().layerHint);
    aux(null);
    entry(7);
    wait(1800);
    assert.ok(!view().layerHint);
    entry(null);
    assert.equal(view().auxMode, 'candidates');
    update({});
    aux(4);
    wait(650);
    assert.ok(view().layerHint);
    flow.suspend();
    entry(null);
    aux(null);
    assert.equal(view().auxMode, 'symbols');
    assert.ok(!view().layerHint);
    assert.deepEqual(actions, []);
  }
});

test('数字时可继续拼音，有编码无候选时不写标点，选词或取消编码后恢复符号', () => {
  for (const swapSticks of [false, true]) {
    const { type, update, pick, tap, actions, view } = mock({ swapSticks });
    type(7);
    type(2);
    assert.deepEqual(actions.splice(0), [key('KeyM')]);
    update({ composition: '6' });
    assert.equal(view().auxMode, 'candidates');
    assert.deepEqual(view().right, []);
    pick(0);
    type(7);
    tap('right', 'trigger');
    assert.deepEqual(actions, []);
    update({ composition: '64', candidates: words });
    assert.equal(view().selected, '一');
    tap('left', 'high');
    assert.deepEqual(view().right, ['九']);
    pick(3);
    pick(0);
    assert.equal(view().rightIndex, 0);
    assert.deepEqual(actions, []);
    tap('right', 'trigger');
    assert.deepEqual(actions.splice(0), [{ kind: 'select', index: itemAt(words, 8).index }]);
    update({ text: '九' });
    assert.equal(view().auxMode, 'symbols');
    assert.equal(view().selected, '');
    type(7);
    tap('left', 'trigger');
    update({ composition: '5' });
    tap('right', 'high');
    assert.deepEqual(actions, [key('KeyJ'), key('Delete')]);
    update({});
    assert.equal(view().auxMode, 'symbols');
  }
});

test('取消、切换、编码更新和断联均丢弃辅助盘上的未提交手势', () => {
  for (const swapSticks of [false, true]) {
    const { aux, entry, type, update, tap, actions, view, flow } = mock({ swapSticks });
    aux(2);
    tap('right', 'high');
    aux(3);
    aux(null);
    aux(1);
    type(7);
    aux(4);
    aux(null);
    assert.equal(view().auxMode, 'digits');
    aux(2);
    update({ candidates: words });
    aux(0);
    aux(null);
    aux(3);
    update({});
    aux(4);
    aux(null);
    aux(1);
    flow.suspend();
    entry(null);
    aux(null);
    assert.deepEqual(actions, []);
    assert.equal(view().auxMode, 'symbols');
    aux(0);
    aux(null);
    assert.deepEqual(actions, [text('，')]);
  }
});

test('右杆轻推 5 不会夹带辅助盘输入，未绑定右轴时左扳机仍可输入 5', () => {
  const { flow, aux, actions } = mock();
  aux(3);
  flow.right(0.34, 0, 10);
  aux(null);
  flow.right(0.34, 0, 130);
  flow.right(0, 0, 140);
  assert.deepEqual(actions, [key('KeyJ')]);
  const fallback = mock({ analog: false });
  fallback.type(7);
  assert.equal(fallback.view().auxMode, 'digits');
  fallback.tap('left', 'trigger');
  fallback.tap('right', 'trigger');
  fallback.type(0);
  fallback.update({ composition: '2', candidates: words });
  fallback.tap('right', 'trigger');
  assert.deepEqual(fallback.actions, [
    key('KeyJ'),
    text(' '),
    key('KeyA'),
    { kind: 'select', index: itemAt(words, 0).index },
  ]);
});

test('辅助盘有符号时仍可发送正文，摇杆未回中或仍有编码时不能发送', () => {
  const { aux, update, chord, tap, actions } = mock({ instantSend: true });
  update({ text: '草稿' });
  aux(1);
  chord(true);
  tap('right', 'high');
  aux(null);
  chord(false);
  update({ text: '草稿', composition: '6' });
  chord(true);
  chord(false);
  assert.deepEqual(actions, []);
  update({ text: '草稿' });
  chord(true);
  chord(true);
  chord(false);
  assert.deepEqual(actions, [{ kind: 'send' }]);
});

test('练习页可保留数字盘，旧接口和单轮盘模式均支持两层符号与数字盘', () => {
  assert.equal(mock({ initialAuxMode: 'digits' }).view().auxMode, 'digits');
  for (const options of [{ auxiliaryPad: false }, { candidateBar: true }]) {
    const { view, type, entry, wait, tap, actions } = mock(options);
    assert.deepEqual(view().right, []);
    type(7);
    assert.equal(view().mode, 'symbols');
    assert.deepEqual(view().left, symbols);
    entry(2);
    wait(650);
    assert.ok(view().layerHint);
    entry(null);
    assert.equal(view().mode, 'symbols2');
    assert.deepEqual(view().left, symbols2);
    entry(4);
    wait(650);
    entry(null);
    assert.equal(view().mode, 'symbols');
    type(2);
    assert.equal(view().mode, 't9');
    entry(7);
    wait(650);
    entry(null);
    assert.equal(view().mode, 'digits');
    tap('left', 'trigger');
    type(7);
    assert.equal(view().mode, 'symbols');
    entry(7);
    wait(650);
    entry(null);
    assert.equal(view().mode, 'symbols2');
    type(7);
    assert.equal(view().mode, 't9');
    assert.deepEqual(actions.splice(0), [text('？'), text('——')]);
    type(7);
    tap('right', 'trigger');
    assert.equal(view().mode, 'digits');
    entry(0);
    wait(1800);
    assert.ok(!view().layerHint);
    entry(null);
    tap('left', 'trigger');
    assert.deepEqual(actions, [text('1')]);
    assert.equal(view().mode, 't9');
  }
});
