import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PadInput } from '@konkon-lab/foxpanel-sdk';
import { isHudModel } from '../ayano.vrstickt9/src/display-guards.ts';
import type { Hand, InputKeyboard } from '../ayano.vrstickt9/src/input.ts';
import { isRecord } from '../ayano.vrstickt9/src/types.ts';
import type { Config } from '../ayano.vrstickt9/src/types.ts';

const pack = { id: 'yanuo.lang-t9', layoutName: 't9-keys', schema: 't9_pinyin' };
export const keyboard = {
  status: 'ready' as const,
  text: '',
  composition: '',
  settings: {},
  candidates: [],
  packs: [pack],
  pack,
  lang: pack.id,
};

const entries = process.env['AYANO_TEST_COMPONENTS'] ?? join(import.meta.dirname, '..');
const built: unknown = await import(pathToFileURL(join(entries, 'ayano.vrstickt9/main.js')).href);

function isPlugin(value: unknown): value is { name: string; apply(context: object): void } {
  return isRecord(value) && value['name'] === 'ayano.vrstickt9' && typeof value['apply'] === 'function';
}

// 语音输入的开始和结束共用一个指令，按键和宿主回执要能独立推进。
function remote<State extends object>(state: State) {
  const listeners = new Set<(value: State) => void>();
  return {
    state,
    watch(fn: (value: State) => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    update(patch: Partial<State>) {
      this.state = { ...this.state, ...patch };
      for (const fn of listeners) fn(this.state);
    },
  };
}

export type TestConfig = { [K in keyof Config]?: Config[K] | undefined };
export type TestKeyboard = InputKeyboard & { selStart?: number; selEnd?: number; packs?: (typeof pack)[] };
interface TrackingFrame {
  session: 'tracking';
  controllers: Partial<Record<Hand, object>>;
  actions: Record<string, Partial<Record<Hand, { x: number; y: number; bound: boolean }>>>;
}

export function createHost(state: TestKeyboard, config: TestConfig, onAction?: (action: unknown) => void, assist?: object) {
  assert.ok(isRecord(built));
  const plugin = built['default'];
  assert.ok(isPlugin(plugin));
  const actions: unknown[] = [],
    pulses: unknown[][] = [];
  const logs: string[] = [],
    copies: string[] = [];
  let reads = 0;
  const clipboard = {
    write(text: string) {
      copies.push(text);
    },
    read() {
      reads++;
      return '';
    },
  };
  const cleanups: (() => void)[] = [];
  let pad: ((event: PadInput) => void) | undefined;
  let tick: ((frame: TrackingFrame) => void) | undefined;
  let event: ((data: { kind: 'disconnected' }) => void) | undefined;
  let panel: unknown;
  const record = (method: string, action: unknown) => {
    assert.equal(method, 'act');
    onAction?.(action);
    actions.push(action);
  };
  const kb = {
    ...remote(state),
    tell: record,
    call: async (method: string, action: unknown) => record(method, action),
  };
  const panels = remote<{ connected: boolean; pad: string | null }>({ connected: true, pad: plugin.name });
  const handle = {
    onFrame(fn: (frame: TrackingFrame) => void) {
      tick = fn;
    },
    onEvent(fn: (data: { kind: 'disconnected' }) => void) {
      event = fn;
    },
    setActionSets() {},
    release() {},
    pulse(...args: unknown[]) {
      pulses.push(args);
    },
  };
  plugin.apply({
    id: plugin.name,
    config,
    log(line: string) {
      logs.push(line);
    },
    app: { clipboard },
    relay: {
      use: (name: string) => name === 'keyboard' ? kb : name === 'input-assist' ?
        assist ?? { state: null, watch() {} } : panels,
    },
    xr: { acquire: () => handle },
    bus: {
      on(channel: string, fn: (event: PadInput) => void) {
        if (channel === 'ayano.vrstickt9/pad') pad = fn;
      },
    },
    state: {
      set(value: unknown) {
        panel = value;
      },
    },
    effect(fn: () => () => void) {
      cleanups.push(fn());
    },
  });
  function dispose() {
    for (const fn of cleanups.splice(0).reverse()) fn();
  }
  return {
    kb,
    actions,
    copies,
    logs,
    pulses,
    dispose,
    get clipboardReads() {
      return reads;
    },
    frame(data: TrackingFrame) {
      assert.ok(tick);
      tick(data);
    },
    signal(input: PadInput) {
      assert.ok(pad);
      pad(input);
    },
    hud() {
      assert.ok(isRecord(panel));
      const model = panel['hud'];
      assert.ok(isHudModel(model));
      return model;
    },
    disconnect() {
      assert.ok(event);
      event({ kind: 'disconnected' });
    },
    leave() {
      panels.update({ pad: null });
    },
  };
}
