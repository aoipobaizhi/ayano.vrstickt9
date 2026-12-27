import assert from 'node:assert/strict';
import type { PadInput } from '@konkon-lab/foxpanel-sdk';
import { isHudModel } from '../ayano.vrstickt9/src/display-guards.ts';
import type { Hand, InputKeyboard } from '../ayano.vrstickt9/src/input.ts';
import { isRecord, type Config } from '../ayano.vrstickt9/src/types.ts';

const pack = { id: 'yanuo.lang-t9', layoutName: 't9-keys', schema: 't9_pinyin' };
export const base = {
  status: 'ready' as const,
  text: '',
  composition: '',
  settings: {},
  candidates: [],
  packs: [pack],
  pack,
  lang: pack.id,
};

export type Key = Extract<PadInput, { kind: 'key' }>['key'];
export interface ActionSet {
  name: string;
  block: boolean;
}
export type Samples = Record<string, Partial<Record<Hand, { bound: boolean; x: number; y: number }>>>;

export function required<T>(value: T | undefined, name: string): T {
  assert.ok(value !== undefined, name);
  return value;
}

// 用发布入口测试手柄与宿主的交互，宿主替身只提供这些用例会调用的接口。
function isPlugin(value: unknown): value is { name: string; apply(context: object): void } {
  return isRecord(value) && typeof value['name'] === 'string' && typeof value['apply'] === 'function';
}

const built: unknown = await import(new URL('../ayano.vrstickt9/main.js', import.meta.url).href);
assert.ok(isRecord(built));
const entry = built['default'];
assert.ok(isPlugin(entry));
export const plugin = entry;

export function mountAxes(
  config: Partial<Config>,
  draft: Partial<InputKeyboard> = {},
  initialPad = plugin.name
) {
  const sets: ActionSet[][] = [];
  const pulses: [Hand, string][] = [];
  const actions: unknown[] = [];
  let frame: ((value: unknown) => void) | undefined;
  let event: ((value: unknown) => void) | undefined;
  let signal: ((value: PadInput) => void) | undefined;
  let changed: (() => void) | undefined;
  let dispose: (() => void) | undefined;
  let state: unknown;
  let draws = 0,
    releases = 0;

  const keyboard = {
    state: { ...base, ...draft },
    watch() {},
    tell(method: string, action: unknown) {
      assert.equal(method, 'act');
      actions.push(action);
    },
  };
  const panelState: { pad: string | null } = { pad: initialPad };
  const panels = {
    state: panelState,
    watch(fn: () => void) {
      changed = fn;
    },
  };
  const handle = {
    setActionSets(list: ActionSet[]) {
      sets.push(list);
    },
    onFrame(fn: (value: unknown) => void) {
      frame = fn;
    },
    onEvent(fn: (value: unknown) => void) {
      event = fn;
    },
    pulse(hand: Hand, path: string) {
      pulses.push([hand, path]);
    },
    release() {
      releases++;
    },
  };
  plugin.apply({
    id: plugin.name,
    config,
    xr: { acquire: () => handle },
    relay: { use: (name: string) => (name === 'keyboard' ? keyboard : panels) },
    bus: {
      on(channel: string, fn: (value: PadInput) => void) {
        if (channel === plugin.name + '/pad') signal = fn;
      },
      send() {},
    },
    state: {
      set(next: unknown) {
        state = next;
        draws++;
      },
    },
    effect(fn: () => () => void) {
      dispose = fn();
    },
  });
  const send = (value: PadInput) => required(signal, 'pad')(value);
  return {
    sets,
    pulses,
    actions,
    tracking(samples: Samples) {
      required(
        frame,
        'onFrame'
      )({ session: 'tracking', controllers: { left: {}, right: {} }, actions: samples });
    },
    hasFrame: () => !!frame,
    off: () => required(frame, 'onFrame')({ session: 'off' }),
    event: (value: { kind: 'disconnected' }) => required(event, 'onEvent')(value),
    signal: send,
    tilt: (slot: number | null) => send({ kind: 'tilt', slot }),
    draws: () => draws,
    releases: () => releases,
    view() {
      assert.ok(isRecord(state));
      const model = state['hud'];
      assert.ok(isHudModel(model));
      return model;
    },
    active() {
      assert.ok(isRecord(state));
      return state['active'];
    },
    setPad(pad: string | null) {
      panelState.pad = pad;
      required(changed, 'panels.watch')();
    },
    stop: () => required(dispose, 'effect')(),
  };
}
