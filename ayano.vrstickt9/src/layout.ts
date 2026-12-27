import type { CanvasOptions, XrHand, XrVec3 } from '@konkon-lab/foxpanel-sdk';
import type { Config } from './types.ts';

export type DisplayProfile = CanvasOptions;
export type Offset = readonly [x: number, y: number];
export interface HandLayout {
  x: number;
  y: number;
  scale: number;
}
export type Hands = Record<XrHand, HandLayout>;

interface PanelLayout {
  pageWidth: number;
  pageHeight: number;
  headHeight: number;
  width: number;
  height: number;
  left: number;
  top: number;
  scale: number;
  opacity: number;
  menuTop: number;
  menuLeft?: number;
  hands: Hands | null;
  singleHands: Hands | null;
}

export interface CompactLayout extends PanelLayout {
  headMeters: number;
  handMeters: number;
  headOffset: Offset;
  handOffset: Offset;
}

export interface HudPlacement extends PanelLayout {
  headWidth: number;
  menuLeft: number;
  menuHeight: number;
}

export type Layout = CompactLayout | HudPlacement;

// 相对手柄的位置，单位为米。移动和缩放直接作用于图层，不预留透明边缘。
export const HAND_AT: XrVec3 = [0, .085, -.035];

export function displayProfile(config: Partial<Config> = {}): DisplayProfile {
  return config.performanceMode === true
    ? { width: 800, height: 640, scale: 1, fps: 45 }
    : { width: 1000, height: 800, scale: 1, fps: 60 };
}

// 菜单和气泡按同一比例缩放，保持裁片边界和实际高度不变。
export function sheetProfile(config: Partial<Config> = {}): DisplayProfile {
  const { fps } = displayProfile(config);
  const factor = config.performanceMode === true ? .75 : 1;
  return { width: 1000 * factor, height: 716 * factor, scale: 1, fps };
}

function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  return value !== undefined && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function metrics(config: Partial<Config>) {
  const follow = config.followHands === true;
  const unit = clamp(config.size, 135, 95, 170) / 100 * .55 / 1440;
  const handUnit = unit * .715;
  return {
    follow, unit, handUnit,
    // 限制单轮盘的最大尺寸，给两排按键提示留出空间。
    singleRatio: Math.min(1, 290 / 287 * (.312 / 720) / handUnit),
    dx: clamp(config.offsetCm, 0, -6, 6) / 100,
    // 跟手时输入框、拼音和候选框共用头显锚点，整组下移 3 厘米。
    dy: (clamp(config.heightCm, -6, -20, 8) + 6 - (follow ? 3 : 0)) / 100,
    menuHeight: clamp(config.menuHeightCm, 4, -10, 12) / 100,
    opacity: clamp(config.opacity, 94, 80, 100) / 100,
  };
}

export function compactLayout(config: Partial<Config> = {}): CompactLayout {
  const { width: pageWidth, height: pageHeight } = displayProfile(config);
  const { follow, unit, handUnit, singleRatio, dx, dy, opacity } = metrics(config);
  const f = pageWidth / 1000;
  // 固定轮盘占整张画布。跟手时上方显示拼音、候选词和复制提示，下方两块给双手。
  const headHeight = follow ? 320 * f : pageHeight;
  const scale = (follow ? .96 : 1.08) * f;
  const width = 800 * scale, height = 716 * scale;
  const left = (pageWidth - width) / 2;
  const top = headHeight / 2 - (follow ? 157.5 : 358) * scale;
  // 轮心上移给双排提示腾出空间，图层向下补偿同一距离。
  const wheelY = 507 * f;
  const hand = (x: number, ratio: number): HandLayout => ({
    x: (x * f - left) / scale, y: (wheelY - top) / scale, scale: f * ratio / scale,
  });
  const hands = (ratio: number): Hands | null => follow ? { left: hand(250, ratio), right: hand(750, ratio) } : null;
  return {
    pageWidth, pageHeight, headHeight, width, height, left, top, scale, opacity, menuTop: top,
    hands: hands(1), singleHands: hands(singleRatio),
    headMeters: pageWidth * unit / scale, handMeters: pageWidth / 2 * handUnit / f,
    headOffset: [dx, dy - (headHeight / 2 - top - 60 * scale) * unit / scale],
    handOffset: [0, (wheelY - (headHeight + pageHeight) / 2) * handUnit / f],
  };
}

// 原生面板的固定裁片用于首帧、重连、画布不足和菜单的平面回退。
// 头显裁片在左侧，双手裁片在右侧上下排列。像素比例按米计算。
const HEAD_WIDTH = 462, HEAD_HEIGHT = 792;
export const HEAD_PIXEL = .672 / HEAD_WIDTH;
export const HAND_PIXEL = .2184 / 336;

export function hudPlacement(config: Partial<Config> = {}): HudPlacement {
  const { follow, unit, handUnit, singleRatio, dx, dy, opacity, menuHeight } = metrics(config);
  const scale = unit / HEAD_PIXEL;
  const width = 800 * scale, height = 716 * scale;
  const left = HEAD_WIDTH / 2 + dx / HEAD_PIXEL - width / 2;
  const top = HEAD_HEIGHT / 2 - dy / HEAD_PIXEL - 60 * scale;
  // 补偿头显裁片向下的 6 厘米偏移。快捷设置独立于键盘位置。
  const menuLeft = HEAD_WIDTH / 2 - width / 2;
  const menuTop = HEAD_HEIGHT / 2 - (.06 + menuHeight) / HEAD_PIXEL - height / 2;
  const hand = (y: number, ratio: number): HandLayout => ({
    x: (730 - left) / scale, y: (y - top) / scale, scale: handUnit * ratio / HAND_PIXEL / scale,
  });
  const hands = (ratio: number): Hands | null => follow ? { left: hand(198, ratio), right: hand(602, ratio) } : null;
  return {
    width, height, left, top, scale, menuTop, menuLeft, menuHeight, opacity,
    pageWidth: 1000, pageHeight: 800, headWidth: HEAD_WIDTH, headHeight: HEAD_HEIGHT,
    hands: hands(1), singleHands: hands(singleRatio),
  };
}
