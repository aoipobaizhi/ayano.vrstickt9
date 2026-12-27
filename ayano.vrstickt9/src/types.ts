import type { HudModel } from './input.ts';
export type { MainContext } from '@konkon-lab/foxpanel-sdk';

export type DisplayModel = HudModel & {
  spatialHint: boolean;
  spatialMenu: boolean;
  handMask: number;
};

export interface HudRelay {
  state: { ticket: number; revision: number };
  calls: {
    read(ticket: number): unknown;
    drawn(ticket: number): void;
    failed(ticket: number): void;
  };
}

declare module '@konkon-lab/foxpanel-sdk' {
  interface RemoteMap {
    'vrstickt9-hud': HudRelay;
  }
}

const flags = ['followHands', 'swapSticks', 'swapButtons', 'candidateBar', 'showCandidateList', 'customSymbols',
  'showKeyGuide', 'performanceMode', 'dualGripSend', 'rightHoldSend', 'instantSend', 'splitGrips'] as const;
const numbers = ['rightHoldMs', 'sendMs', 'modeMs', 'copyMs', 'vibration', 'size', 'heightCm', 'menuHeightCm',
  'offsetCm', 'opacity', 'leftInnerPct', 'leftOuterPct', 'rightInnerPct', 'rightOuterPct'] as const;
const colors = ['highlightColor', 'customHighlight'] as const;
type SymbolKey = `symbol${number}Slot${number}`;
export type Config = Record<typeof flags[number], boolean> & Record<typeof numbers[number], number> &
  Record<typeof colors[number] | SymbolKey, string>;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 宿主已按清单补全默认值。旧版缺少的键继续使用各模块的兼容值。
export function readConfig(raw: unknown): Partial<Config> {
  const config: Partial<Config> = {};
  if (!isRecord(raw)) return config;
  for (const key of flags) {
    const value = raw[key];
    if (typeof value === 'boolean') config[key] = value;
  }
  for (const key of numbers) {
    const value = raw[key];
    if (typeof value === 'number' && Number.isFinite(value)) config[key] = value;
  }
  for (const key of colors) {
    const value = raw[key];
    if (typeof value === 'string') config[key] = value;
  }
  for (const layer of [1, 2]) {
    for (let slot = 1; slot <= 8; slot++) {
      const key: SymbolKey = `symbol${layer}Slot${slot}`;
      const value = raw[key];
      if (typeof value === 'string') config[key] = value;
    }
  }
  return config;
}
