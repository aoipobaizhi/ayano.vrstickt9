import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { createInput } from '../ayano.vrstickt9/src/input.ts';
import type { Hand, HudModel, InputAction, InputOptions } from '../ayano.vrstickt9/src/input.ts';
import { isRecord } from '../ayano.vrstickt9/src/types.ts';
import { createHost, type TestConfig, type TestKeyboard } from '../tools/ime-fixture.ts';
export { keyboard, type TestConfig } from '../tools/ime-fixture.ts';

export function itemAt<T>(items: readonly T[], index: number): T {
  const item = items[index];
  assert.ok(item !== undefined, '缺少第 ' + (index + 1) + ' 项');
  return item;
}

export function keyCode(action: unknown) {
  assert.ok(isRecord(action) && action['kind'] === 'key');
  assert.equal(typeof action['code'], 'string');
  return action['code'];
}

export type Options = Omit<InputOptions, 'draw' | 'act' | 'pulse'>;

export function simulateInput(options: Options) {
  const actions: InputAction[] = [];
  const pulses: Hand[] = [];
  let hud: HudModel | undefined;
  const flow = createInput({
    ...options,
    draw(model) {
      hud = model;
    },
    act(action) {
      actions.push(action);
    },
    pulse(hand) {
      pulses.push(hand);
    },
  });
  return {
    flow,
    actions,
    pulses,
    view() {
      assert.ok(hud);
      return hud;
    },
  };
}

export function simulateHost(t: TestContext, state: TestKeyboard, config: TestConfig) {
  const host = createHost(state, config);
  t.after(host.dispose);
  t.after(() => assert.equal(host.clipboardReads, 0, '不应读取剪贴板'));
  return host;
}
