// 浏览器回归页的元素和输入状态。找不到目标时立即给出失败信息。
import type { HudModel, QuickModel } from '../ayano.vrstickt9/src/input.ts';

export function required<T>(value: T | null | undefined, description = 'DOM fixture'): T {
  if (value == null) throw Error('missing ' + description);
  return value;
}

export function find<E extends Element = Element>(scope: ParentNode, selector: string): E {
  return required(scope.querySelector<E>(selector), selector);
}

export function previewDom() {
  const scope = required(find(document, '#app > :first-child').shadowRoot);
  const main = find<HTMLElement>(scope, 'main');
  const stage = find<HTMLElement>(scope, '.hud');
  const hud = required(find(stage, 'div:not(.loading)').shadowRoot);
  const byId = (name: string) => find<HTMLButtonElement>(document, '#' + name);
  const reset = find<HTMLButtonElement>(scope, '.reset');
  return { scope, main, stage, hud, byId, reset };
}

export function menuState(overrides: Partial<QuickModel>): QuickModel {
  return {
    index: 0,
    confirm: false,
    note: '',
    guide: 'L摇杆  ↑↓      A 确定      B退出',
    showKeyGuide: true,
    candidateBar: false,
    performanceMode: false,
    showTyping: true,
    autoSend: false,
    ...overrides,
  };
}

export function hudState(overrides: Partial<HudModel>): HudModel {
  return {
    mode: 't9',
    english: false,
    letters: '',
    auxMode: 'candidates',
    left: [...'23698741'],
    center: '5',
    leftIndex: null,
    right: [],
    rightIndex: null,
    page: 1,
    more: false,
    composition: '',
    text: '',
    caret: 0,
    ready: true,
    progress: 0,
    splitGrips: false,
    dark: false,
    showKeyGuide: true,
    quick: null,
    layerHint: null,
    layerWheel: undefined,
    copyNote: '',
    swapSticks: false,
    swapButtons: false,
    candidateBar: false,
    instantSend: true,
    rightAnalog: true,
    rightDeclared: true,
    voicePhase: '',
    dictation: '',
    innerPending: false,
    heldKeys: [],
    hint: '',
    feedback: '',
    selected: '',
    ...overrides,
  };
}
