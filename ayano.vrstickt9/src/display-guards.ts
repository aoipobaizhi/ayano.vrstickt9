import type { HudModel, LayerHint, QuickModel } from './input.ts';
import { isRecord } from './types.ts';

// 面板状态和画布消息都要经过进程边界。字段名只存一份，校验时不复制文本和候选列表。
const flags = ['dark', 'showKeyGuide', 'swapSticks', 'swapButtons', 'candidateBar', 'instantSend',
  'rightAnalog', 'splitGrips', 'innerPending', 'more', 'ready'] as const satisfies readonly (keyof HudModel)[];
const texts = ['copyNote', 'dictation', 'center', 'text', 'composition', 'hint', 'feedback',
  'selected'] as const satisfies readonly (keyof HudModel)[];

function integer(value: unknown, max: number): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;
}

function strings(value: unknown, max: number): boolean {
  if (!Array.isArray(value) || value.length > max) return false;
  for (const item of value) if (typeof item !== 'string') return false;
  return true;
}

function isWheel(value: unknown): boolean {
  return value === 'entry' || value === 'choices';
}

function isLayerHint(value: unknown): value is LayerHint {
  return isRecord(value) && isWheel(value['wheel']) && integer(value['slot'], 7) &&
    (value['target'] === 'symbols' || value['target'] === 'symbols2');
}

export function isQuickModel(value: unknown): value is QuickModel {
  return isRecord(value) && integer(value['index'], 5) && typeof value['confirm'] === 'boolean' &&
    typeof value['note'] === 'string' && typeof value['guide'] === 'string' &&
    (value['close'] === undefined || typeof value['close'] === 'boolean') &&
    typeof value['showKeyGuide'] === 'boolean' && typeof value['candidateBar'] === 'boolean' &&
    typeof value['performanceMode'] === 'boolean' && typeof value['showTyping'] === 'boolean' &&
    typeof value['autoSend'] === 'boolean';
}

export function isHudModel(value: unknown): value is HudModel {
  if (!isRecord(value)) return false;
  for (const key of flags) if (typeof value[key] !== 'boolean') return false;
  for (const key of texts) if (typeof value[key] !== 'string') return false;
  const mode = value['mode'], aux = value['auxMode'], voice = value['voicePhase'];
  const page = value['page'], progress = value['progress'];
  // 八个扇区编号 0–7，打字盘的轻推中心为 8。每页最多八个候选词。
  return (mode === 't9' || mode === 'symbols' || mode === 'symbols2' || mode === 'digits') &&
    (aux === 'candidates' || aux === 'symbols' || aux === 'symbols2' || aux === 'digits') &&
    (voice === '' || voice === 'listening' || voice === 'processing') &&
    (value['rightDeclared'] === null || typeof value['rightDeclared'] === 'boolean') &&
    (value['quick'] === null || isQuickModel(value['quick'])) &&
    (value['layerHint'] === null || isLayerHint(value['layerHint'])) &&
    (value['layerWheel'] === undefined || isWheel(value['layerWheel'])) &&
    strings(value['heldKeys'], 10) && strings(value['left'], 8) && strings(value['right'], 8) &&
    (value['leftIndex'] === null || integer(value['leftIndex'], 8)) &&
    (value['rightIndex'] === null || integer(value['rightIndex'], 7)) &&
    typeof page === 'number' && Number.isSafeInteger(page) && page >= 1 &&
    integer(value['caret'], Number.MAX_SAFE_INTEGER) &&
    typeof progress === 'number' && progress >= 0 && progress <= 1 &&
    (value['prediction'] === undefined || typeof value['prediction'] === 'boolean') &&
    (value['spatialHint'] === undefined || typeof value['spatialHint'] === 'boolean') &&
    (value['spatialMenu'] === undefined || typeof value['spatialMenu'] === 'boolean') &&
    (value['handMask'] === undefined || integer(value['handMask'], 3));
}
