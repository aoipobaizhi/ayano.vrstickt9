import type { LayerHint } from './input.ts';

// 气泡沿快捷设置画布左边排列。绘制和 VR 纹理裁切共用同一顺序。
export const BUBBLE_SIZE = 140;
export const BUBBLE_NAMES = {
  symbols: '第一层',
  symbols2: '第二层',
  digits: '数字',
  english: '英文',
  chinese: '中文',
} as const satisfies Record<LayerHint['target'], string>;
export const BUBBLE_TARGETS = Object.keys(BUBBLE_NAMES) as (keyof typeof BUBBLE_NAMES)[];
