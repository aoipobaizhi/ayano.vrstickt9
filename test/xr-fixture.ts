import assert from 'node:assert/strict';
import type {
  XrFrame,
  XrHand,
  XrHandle,
  XrLayer,
  XrLayerState,
  XrPose,
  XrVec3,
} from '@konkon-lab/foxpanel-sdk';
import type { Depth } from '../ayano.vrstickt9/src/depth.ts';
import { createInput, type QuickModel } from '../ayano.vrstickt9/src/input.ts';
import { isHudModel } from '../ayano.vrstickt9/src/display-guards.ts';
import { isRecord, type Config } from '../ayano.vrstickt9/src/types.ts';

// 由发布入口加载，测试宿主只提供当前场景可用的接口（包括完全缺少画布的情况）。
interface DepthModule {
  createDepth(ctx: object, handle: Partial<Pick<XrHandle, 'setLayers'>>, config?: Partial<Config>): Depth;
}

function isDepthModule(value: unknown): value is DepthModule {
  return isRecord(value) && typeof value['createDepth'] === 'function';
}

const published: unknown = await import(new URL('../ayano.vrstickt9/depth.js', import.meta.url).href);
assert.ok(isDepthModule(published));
export const { createDepth } = published;

export type MenuMessage = [string, { ticket: number; quick: QuickModel }];
export type FrameListener = (frame: unknown) => void;

export function required<T>(value: T | null | undefined, message = '未收到预期的数据'): T {
  assert.ok(value !== null && value !== undefined, message);
  return value;
}

export function latest<T>(items: readonly T[]): T {
  return required(items.at(-1));
}

export function hudModel() {
  let data: unknown;
  const flow = createInput({
    act() {
      assert.fail('构造显示状态时不应产生键盘输入');
    },
    draw(model) {
      data = model;
    },
  });
  flow.update({ status: 'ready', text: '' });
  flow.dispose();
  assert.ok(isHudModel(data));
  return { ...data, spatialHint: false, spatialMenu: false, handMask: 3 };
}

export function quickModel(index: number, performanceMode = false): QuickModel {
  return {
    index,
    performanceMode,
    confirm: false,
    note: '',
    guide: '',
    showKeyGuide: true,
    candidateBar: false,
    showTyping: true,
    autoSend: false,
  };
}

export function snapshot(head: XrPose, layers: Record<string, XrLayerState>) {
  const idle = { valid: false, mat: head.mat };
  const standing: Record<XrHand | 'head', XrPose> = { head, left: idle, right: idle };
  const frame: XrFrame = {
    session: 'tracking',
    poses: { standing },
    seq: 1,
    time: 0,
    hz: 90,
    headset: 'Quest',
    controllers: { left: null, right: null },
    actions: {},
    dashboard: false,
    layers,
  };
  return { frame, standing };
}

export function controllers() {
  return {
    left: { index: 1, model: 'Quest', tip: null },
    right: { index: 2, model: 'Quest', tip: null },
  };
}

export function plane(layer: XrLayer) {
  const place = layer.place;
  assert.ok(place && 'space' in place);
  assert.equal(place.mat.length, 12);
  return place;
}

export function position(layer: XrLayer): XrVec3 {
  const { mat } = plane(layer);
  return [required(mat[3]), required(mat[7]), required(mat[11])];
}
