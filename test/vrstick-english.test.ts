import { test } from 'node:test';
import { isHudModel } from '../ayano.vrstickt9/src/display-guards.ts';
import { simulateInput } from './ime-fixture.ts';
import assert from 'node:assert/strict';
import {
  createInput,
  entryAngle,
  entrySlot,
  type Hand,
  type HudModel,
  type InputAction,
  type InputKeyboard,
} from '../ayano.vrstickt9/src/input.ts';

const groups = ['ABC', 'DEF', 'GHI', 'JKL', 'MNO', 'PQRS', 'TUV', 'WXYZ'];
const keys = [0, 1, 6, 8, 2, 5, 4, 3];
test('主轮盘以十二点为中心，字母盘从十二点分界，越过边界 5 度再切换', () => {
  for (const letters of ['', 'ABC', 'PQRS']) {
    const count = letters ? letters.length * 2 : 8;
    const step = (2 * Math.PI) / count;
    const radians = (deg: number) => (deg * Math.PI) / 180;
    for (let i = 0; i < count; i++) {
      const center = (i + (letters ? 0.5 : 0)) * step;
      assert.ok(Math.abs(entryAngle(i, letters) - center) < 1e-10);
      const slot = (angle: number, previous?: number) =>
        entrySlot(Math.sin(angle), Math.cos(angle), letters, previous);
      assert.equal(slot(center), i);
      for (const sign of [1, -1]) {
        const edge = center + (sign * step) / 2;
        assert.equal(slot(edge - sign * radians(1)), i);
        assert.equal(slot(edge + sign * radians(4), i), i);
        assert.equal(slot(edge + sign * radians(6), i), (i + count + sign) % count);
      }
    }
  }
});

test('仅支持右杆离散方向时仍能选到六扇区、八扇区的每个字母', () => {
  const { flow, actions, view } = simulateInput({
    candidateBar: true,
    swapSticks: true,
    initialEnglish: true,
  });
  flow.update({ status: 'ready', pack: { layoutName: 't9-keys' }, text: '' });
  flow.rightBinding(false);
  const tap = (slot: number) => {
    flow.signal({ kind: 'tilt', slot });
    flow.signal({ kind: 'tilt', slot: null });
  };
  for (const [index, letter] of [...'aabcCCBA'].entries()) {
    tap(0);
    assert.equal(view().letters, 'ABC');
    tap(index);
    assert.deepEqual(actions.at(-1), { kind: 'text', text: letter });
  }
  for (const [index, letter] of [...'pqrsSRQP'].entries()) {
    tap(5);
    assert.equal(view().letters, 'PQRS');
    tap(index);
    assert.deepEqual(actions.at(-1), { kind: 'text', text: letter });
  }
  flow.dispose();
});

test('迟到的宿主拼音会取消正在拨动的字母，保留原候选的引擎下标', () => {
  const { flow, actions, view } = simulateInput({ candidateBar: true, initialEnglish: true });
  const state: InputKeyboard = { status: 'ready', pack: { layoutName: 't9-keys' }, text: '原文' };
  flow.update(state);
  flow.left(0, 0);
  flow.left(0, 1);
  flow.left(0, 0);
  assert.equal(view().letters, 'ABC');
  flow.left(1, 0);
  assert.equal(view().leftIndex, 1);
  assert.equal(isHudModel({ ...view(), leftIndex: 7 }), false);
  assert.equal(isHudModel({ ...view(), english: false }), false);
  assert.equal(isHudModel({ ...view(), letters: '123' }), false);
  flow.update({ ...state, composition: 'ni', candidates: [{ index: 10, text: '你' }] });
  flow.left(0, 0);
  assert.equal(view().english, false);
  assert.equal(view().letters, '');
  assert.equal(view().selected, '你');
  assert.deepEqual(actions, []);
  flow.signal({ kind: 'key', hand: 'right', key: 'trigger', down: true });
  assert.deepEqual(actions, [{ kind: 'select', index: 10 }]);
  flow.dispose();
});

for (const candidateBar of [false, true])
  for (const swapSticks of [false, true])
    for (const swapButtons of [false, true]) {
      const label = [
        candidateBar ? '单轮盘' : '双轮盘',
        swapSticks ? '右手' : '左手',
        swapButtons ? '交换按键' : '标准按键',
      ].join(' · ');
      test(label + '：从中文切入英文，两次回中输入 52 个字母，保留符号和数字', () => {
        let now = 0;
        let state: HudModel | undefined;
        const view = (): HudModel => {
          assert.ok(state);
          return state;
        };
        const host: InputKeyboard = {
          status: 'ready',
          pack: { layoutName: 't9-keys', schema: 't9_pinyin' },
          text: '你好',
          composition: '',
          candidates: [],
        };
        const input: InputAction[] = [];
        const flow = createInput({
          candidateBar,
          swapSticks,
          swapButtons,
          auxiliaryPad: true,
          modeMs: 600,
          clock: () => now,
          draw(model) {
            assert.ok(isHudModel(model));
            state = model;
          },
          act(action) {
            input.push(action);
            if (action.kind === 'text') {
              host.text += action.text;
              flow.update({ ...host });
            }
          },
        });
        flow.update({ ...host });
        const direction = (slot: number | null, auxiliary = false) => {
          const hand = swapSticks !== auxiliary ? 'right' : 'left';
          if (hand === 'right' && !swapSticks) return flow.signal({ kind: 'tilt', slot });
          if (slot === null) return flow[hand](0, 0);
          // 用画布布局独立推导物理角度。六个扇区从正上开始，每个宽 60°，八个扇区宽 45°。
          const angle =
            !auxiliary && view().letters
              ? ((slot + 0.5) * Math.PI) / view().letters.length
              : (slot * Math.PI) / 4;
          flow[hand](Math.sin(angle), Math.cos(angle));
        };
        const press = (hand: Hand, key: 'trigger' | 'high' | 'low', ms = 50) => {
          flow.signal({ kind: 'key', hand, key, down: true });
          flow.tick((now += ms));
          flow.signal({ kind: 'key', hand, key, down: false });
        };
        const tap = (slot: number, auxiliary = false) => {
          if (slot === 8) return press('left', 'trigger');
          direction(slot, auxiliary);
          flow.tick((now += 50));
          assert.equal(auxiliary ? view().rightIndex : view().leftIndex, slot);
          direction(null, auxiliary);
        };
        const hold = (slot: number, expected?: string, auxiliary = false) => {
          direction(slot, auxiliary);
          flow.tick((now += 599));
          assert.equal(view().layerHint, null);
          flow.tick(++now);
          assert.equal(view().layerHint?.target, expected);
          flow.tick((now += 800));
          assert.equal(view().layerHint?.target, expected);
          direction(null, auxiliary);
          assert.equal(view().layerHint, null);
        };
        const cancel = () => press(swapButtons ? 'left' : 'right', 'high');
        flow.left(0, 0);
        flow.right(0, 0);
        hold(0, 'english');
        assert.equal(view().english, true);
        assert.equal(view().text, '你好');
        for (const [n, group] of groups.entries()) {
          const key = keys[n];
          assert.ok(key !== undefined);
          const expected = [...group.toLowerCase(), ...[...group].reverse()];
          for (const [slot, letter] of expected.entries()) {
            tap(key);
            assert.equal(view().letters, group);
            assert.deepEqual(view().left, expected);
            tap(slot);
            assert.equal(view().letters, '');
            assert.deepEqual(input.at(-1), { kind: 'text', text: letter });
          }
        }
        assert.equal(input.length, 52);
        tap(0);
        cancel();
        assert.equal(view().letters, '');
        tap(8);
        tap(8);
        assert.equal(view().letters, '');
        assert.equal(input.length, 52);
        press('right', 'trigger');
        assert.deepEqual(input.at(-1), { kind: 'text', text: ' ' });
        hold(7, 'digits');
        assert.equal(candidateBar ? view().mode : view().auxMode, 'digits');
        tap(0, !candidateBar);
        assert.deepEqual(input.at(-1), { kind: 'text', text: '1' });
        press(swapButtons ? 'right' : 'left', 'high');
        assert.deepEqual(input.at(-1), { kind: 'text', text: '0' });
        if (candidateBar) tap(8);
        tap(7);
        assert.equal(candidateBar ? view().mode : view().auxMode, 'symbols');
        hold(0, 'symbols2', !candidateBar);
        assert.equal(candidateBar ? view().mode : view().auxMode, 'symbols2');
        hold(2, 'symbols', !candidateBar);
        tap(0, !candidateBar);
        assert.deepEqual(input.at(-1), { kind: 'text', text: '，' });
        assert.equal(view().english, true);
        hold(0, 'chinese');
        assert.equal(view().english, false);
        hold(1);
        assert.deepEqual(input.at(-1), { kind: 'key', code: 'KeyD', shift: false });
        const length = input.length;
        flow.update({ ...host, composition: 'ni', candidates: [{ index: 0, text: '你' }] });
        hold(0);
        hold(7);
        assert.equal(view().english, false);
        assert.equal(view().composition, 'ni');
        assert.equal(flow.toggleLanguage(), false);
        flow.openDigits();
        assert.equal(view().mode, 't9');
        assert.equal(view().auxMode, 'candidates');
        assert.equal(input.length, length);
        assert.match(view().feedback, /取消拼音/);
        tap(0);
        assert.deepEqual(input.at(-1), { kind: 'key', code: 'KeyA', shift: false });
        flow.update({ ...host });
        direction(0);
        flow.tick((now += 601));
        direction(2);
        direction(null);
        assert.equal(view().english, false);
        assert.deepEqual(input.at(-1), { kind: 'key', code: 'KeyM', shift: false });
        assert.equal(flow.toggleLanguage(), true);
        flow.openMenu();
        assert.ok(view().quick);
        flow.openDigits();
        assert.equal(view().mode, 't9');
        assert.notEqual(view().auxMode, 'digits');
        assert.equal(flow.toggleLanguage(), true);
        flow.point('close');
        press('right', 'low');
        assert.equal(view().quick, null);
        direction(null, true);
        direction(null);
        tap(1);
        assert.equal(view().letters, 'DEF');
        flow.openDigits();
        assert.equal(view().letters, '');
        assert.equal(candidateBar ? view().mode : view().auxMode, 'digits');
        flow.dispose();
      });
    }
