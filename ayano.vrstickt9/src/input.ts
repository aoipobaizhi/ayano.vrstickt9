// SteamVR 和离线练习共用的手柄输入。扇区从正上方起顺时针编号。
import type { CandidateItem, CandidateSlice, KeyCode, KeyboardAction, KeyboardStatus, PadInput } from '@konkon-lab/foxpanel-sdk';
import { systemClock } from './clock.ts';
import { isRecord } from './types.ts';
import type { AssistQuery } from '@ayano/input-assist';
import { confirmed, mergeChoices, requestFor, sameCandidates, sameDraft, sameMode, validReply } from './adapter.ts';
import type { AssistClient, Choice } from './adapter.ts';

export type { CandidateSlice };
export type Hand = 'left' | 'right';
export type VoicePhase = '' | 'listening' | 'processing';
export type VoiceCommand = 'start' | 'stop' | 'cancel';
export type InputAction = Extract<KeyboardAction, { kind: 'key' | 'text' | 'select' | 'send' }>;

type SymbolPage = 'symbols' | 'symbols2';
type AuxPage = SymbolPage | 'digits';
type Wheel = 'entry' | 'choices';
export type InputMode = 't9' | AuxPage;
export type AuxMode = 'candidates' | AuxPage;
const menuKeys = ['showTyping', 'autoSend', 'dark', 'showKeyGuide', 'candidateBar', 'performanceMode'] as const;
export type SettingKey = typeof menuKeys[number];

interface QuickSelection {
  index: number;
  confirm: boolean;
  note: string;
  close?: boolean;
}

export interface QuickModel extends QuickSelection {
  guide: string;
  showKeyGuide: boolean;
  candidateBar: boolean;
  performanceMode: boolean;
  showTyping: boolean;
  autoSend: boolean;
}

export interface LayerHint {
  wheel: Wheel;
  slot: number;
  target: AuxPage | 'english' | 'chinese';
}

// left 和 right 表示打字盘、辅助盘。实际显示在哪只手上由 swapSticks 决定。
export interface HudModel {
  mode: InputMode;
  english: boolean;
  letters: string;
  auxMode: AuxMode;
  dark: boolean;
  showKeyGuide: boolean;
  quick: QuickModel | null;
  layerHint: LayerHint | null;
  layerWheel: Wheel | undefined;
  copyNote: string;
  swapSticks: boolean;
  swapButtons: boolean;
  candidateBar: boolean;
  instantSend: boolean;
  rightAnalog: boolean;
  rightDeclared: boolean | null;
  splitGrips: boolean;
  voicePhase: VoicePhase;
  dictation: string;
  innerPending: boolean;
  heldKeys: string[];
  left: string[];
  center: string;
  leftIndex: number | null;
  right: string[];
  rightIndex: number | null;
  page: number;
  more: boolean;
  text: string;
  caret: number;
  composition: string;
  prediction?: boolean;
  hint: string;
  feedback: string;
  ready: boolean;
  progress: number;
  selected: string;
  spatialMenu?: boolean;
  spatialHint?: boolean;
  handMask?: number;
}

export interface InputOptions {
  draw(model: HudModel): void;
  act(action: InputAction, snapshot?: InputKeyboard, replace?: boolean): unknown;
  assist?: AssistClient | undefined;
  slice?(from: number, count: number): Promise<unknown>;
  pulse?(hand: Hand): void;
  voice?(command: VoiceCommand): boolean | 'pending';
  copy?(text: string): string | boolean;
  setSetting?(key: SettingKey, value: boolean): boolean;
  clock?(): number;
  swapSticks?: boolean;
  swapButtons?: boolean;
  candidateBar?: boolean;
  instantSend?: boolean;
  auxiliaryPad?: boolean;
  splitGrips?: boolean;
  dark?: boolean;
  showKeyGuide?: boolean;
  performanceMode?: boolean;
  initialMode?: InputMode;
  initialEnglish?: boolean;
  initialAuxMode?: AuxPage;
  symbolRows?: readonly (readonly unknown[])[] | undefined;
  // 组件设置中的毫秒数和推幅百分比，初始化时校验并限制范围。
  modeMs?: unknown;
  sendMs?: unknown;
  copyMs?: unknown;
  leftInnerPct?: unknown;
  leftOuterPct?: unknown;
  rightInnerPct?: unknown;
  rightOuterPct?: unknown;
}

export type InputFlow = ReturnType<typeof createInput>;

// 只接收手柄输入所需的键盘状态。
export interface InputKeyboard {
  status: KeyboardStatus;
  lang?: string;
  pack?: { layoutName: string; schema?: string };
  text: string;
  caret?: number;
  selStart?: number;
  selEnd?: number;
  mode?: string | { id: string };
  composition?: string;
  candidates?: CandidateItem[];
  candidatesNext?: number | null;
  dictating?: boolean;
  dictation?: string;
  canDictate?: boolean;
  settings?: { pinMessage?: boolean; showTyping?: boolean; autoSend?: boolean };
}

function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isCandidates(value: unknown): value is CandidateItem[] {
  if (!Array.isArray(value)) return false;
  for (let i = 0; i < value.length; i++) {
    const item: unknown = value[i];
    if (!isRecord(item) || !isIndex(item['index']) || typeof item['text'] !== 'string') return false;
  }
  return true;
}

function isSlice(value: unknown): value is CandidateSlice {
  return isRecord(value) && isCandidates(value['items']) && (value['next'] === null || isIndex(value['next']));
}

export function isKeyboard(value: unknown): value is InputKeyboard {
  if (!isRecord(value) || typeof value['text'] !== 'string') return false;
  const { status, pack, settings, candidates, candidatesNext, caret } = value;
  if (status !== 'ready' && status !== 'deploying' && status !== 'failed') return false;
  if (pack !== undefined && (!isRecord(pack) || typeof pack['layoutName'] !== 'string' ||
      (pack['schema'] !== undefined && typeof pack['schema'] !== 'string'))) return false;
  if (settings !== undefined && (!isRecord(settings) || !['pinMessage', 'showTyping', 'autoSend'].every(key =>
    settings[key] === undefined || typeof settings[key] === 'boolean'))) return false;
  const mode = value['mode'];
  if (mode !== undefined && typeof mode !== 'string' && (!isRecord(mode) || typeof mode['id'] !== 'string')) return false;
  if (![value['selStart'], value['selEnd']].every(v => v === undefined || isIndex(v))) return false;
  return (candidates === undefined || isCandidates(candidates)) &&
    (candidatesNext == null || isIndex(candidatesNext)) && (caret === undefined || isIndex(caret)) &&
    ['lang', 'composition', 'dictation'].every(key => value[key] === undefined || typeof value[key] === 'string') &&
    ['dictating', 'canDictate'].every(key => value[key] === undefined || typeof value[key] === 'boolean');
}

export function isPadInput(value: unknown): value is PadInput {
  if (!isRecord(value)) return false;
  const { kind, hand, key, down, slot } = value;
  if (kind === 'tilt') return slot === null || (isIndex(slot) && slot < 8);
  return kind === 'key' && (hand === 'left' || hand === 'right') && typeof down === 'boolean' &&
    (key === 'trigger' || key === 'grip' || key === 'low' || key === 'high' || key === 'stick');
}

const defaults = {
  t9: ['2','3','6','9','8','7','4','1'],
  symbols: ['，','。','？','！','、','…','～','：'],
  symbols2: ['“','”','（','）','《','》','；','——'],
  digits: ['1','2','3','4','5','6','7','8']
};
const symbolPage = (name: InputMode): name is SymbolPage => name === 'symbols' || name === 'symbols2';
const codes: readonly KeyCode[] = ['KeyA','KeyD','KeyG','KeyJ','KeyM','KeyP','KeyT','KeyW'];
const groups = ['ABC','DEF','GHI','JKL','MNO','PQRS','TUV','WXYZ'] as const;
// 从正上方沿顺时针排布，两侧从上往下均按字母顺序排列。
const letterWheels = new Map<string, string[]>(
  groups.map(group => [group, [...group.toLowerCase(), ...[...group].reverse()]])
);

const turn = 2 * Math.PI;

// 主轮盘的第一个键居中朝上。字母盘正上方是大小写的分界线，每个字母占等宽扇区。
export function entryAngle(slot: number, letters = '') {
  return letters ? (slot + .5) * turn / (2 * letters.length) : slot * turn / 8;
}

export function entrySlot(x: number, y: number, letters = '', previous: number | null = null) {
  const count = letters ? letters.length * 2 : 8;
  const angle = Math.atan2(x,y) * count / turn - (letters ? .5 : 0);
  // 跨过边界约 5 度才切换，防止手部微动改变选区。轻推中心键 8 不参与角度计算。
  if (previous !== null && previous < count) {
    const delta = (angle - previous + count * 2.5) % count - count / 2;
    if (Math.abs(delta) < .5 + count * 5 / 360) return previous;
  }
  return Math.floor(angle + count + .5) % count;
}

const keyAction = (code: KeyCode): InputAction => ({ kind:'key', code, shift:false });
const duration = (value: unknown, min: number, max: number, fallback: number) => typeof value === 'number' && Number.isFinite(value)
  ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
const axisRatio = (value: unknown, min: number, max: number, fallback: number) =>
  (typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback) / 100;

export function createInput({
  draw, act, assist, slice, pulse = () => {}, swapSticks = false, swapButtons = false, modeMs: modeDelay, sendMs: sendDelay,
  leftInnerPct, leftOuterPct, rightInnerPct, rightOuterPct,
  initialMode = 't9', initialEnglish = false, candidateBar = false, instantSend = false,
  auxiliaryPad = false, initialAuxMode = 'symbols', splitGrips = false, voice, symbolRows, copy, copyMs: copyDelay,
  setSetting, dark = false, showKeyGuide = true, performanceMode = false, clock = systemClock.now
}: InputOptions) {
  // 仅长按进度随画布限帧，按键即时响应。
  const interval = () => 1000/(performanceMode ? 45 : 60) - .5;
  // 每个位置独立取值。保留重复符号、空格和组合表情，不拆分连写的标点。
  function row(name: SymbolPage, layer: number) {
    return defaults[name].map((fallback, i) => {
      const value = symbolRows?.[layer]?.[i];
      return typeof value === 'string' && value.length ? value : fallback;
    });
  }
  const wheels = {...defaults, symbols:row('symbols',0), symbols2:row('symbols2',1)};
  const copyMs = duration(copyDelay, 350, 1500, 650);
  const modeMs = duration(modeDelay, 350, 1200, 650);
  const inner = axisRatio(swapSticks ? rightInnerPct : leftInnerPct, 18, 40, swapSticks ? 22 : 26);
  const outer = axisRatio(swapSticks ? rightOuterPct : leftOuterPct, 47, 75, swapSticks ? 60 : 47);
  const sendMs = splitGrips ? duration(sendDelay, 300, 2400, 800) : duration(sendDelay, 800, 2400, 1200);
  const entryHand = swapSticks ? 'right' : 'left';
  const candidateHand = swapSticks ? 'left' : 'right';
  // 面键按物理手和上下位置区分。扳机、握把与振动始终跟随物理手。
  const editHand = swapButtons ? 'left' : 'right';
  const pageHand = swapButtons ? 'right' : 'left';
  const [cancelKey, prevKey, nextKey] = swapButtons ? ['Y', 'A', 'B'] : ['B', 'X', 'Y'];
  // 选区记在打字盘和辅助盘上，和物理手解耦。
  let dual = auxiliaryPad && !candidateBar;
  let rightOnly = candidateBar && swapSticks;
  let mode: InputMode = !dual && Object.hasOwn(wheels, initialMode) ? initialMode : 't9';
  let english = initialEnglish, letters = '';
  let auxPage: AuxPage = initialAuxMode === 'digits' || initialAuxMode === 'symbols2' ? initialAuxMode : 'symbols';
  let kb: InputKeyboard | null = null;
  let leftIndex: number | null = null, auxIndex: number | null = null, primed = false;
  let candidateSlot: number | null = null, candidateCentered = false, entryHeld = false;
  let rightAnalog = false, rightPrimed = false, rightDeclared: boolean | null = null;
  let leftNeutral = false, gripLatched = false;
  const leftReady = () => rightOnly || leftNeutral;
  let rightHeld = false, rightBlocked = false, confirmedWhileHeld = false, centerAt: number | null = null;
  let now = 0, stopped = false, bound = true;
  let sendHold: {start: number; text: string; armed: boolean} | null = null;
  let version = 0, page = 0, cursor = 0, choices: Choice[] = [], next: number | null = null, loading = false;
  let predictions: Choice[] = [], spelling: string | undefined;
  let pending: { at: number; word: string; query: AssistQuery | null } | undefined;
  let requestId = 0, keyUntil = 0, predictionUntil = 0;
  const predicting = () => predictions.length > 0;
  function dismiss() {
    requestId++;
    predictionUntil = 0;
    if (!predicting()) return;
    predictions = [];
    cursor = page = 0;
    blockRight();
  }
  let message = '', until = 0, lastProgress = 0, lastPaintAt = -Infinity;
  let layerHold: (LayerHint & {start: number; armed: boolean}) | null = null;
  let triggerHold: {start: number; copied: boolean} | null = null;
  let copyNote = '';
  let voicePhase: VoicePhase = '';
  const held = new Set<string>();
  const gripping = () => held.has('left/grip') || held.has('right/grip');
  const composing = () => !!kb?.composition || choices.length > 0;
  // 拼音还没选完时，即使没有候选也不能把摇杆回中解释成插入符号。
  const auxiliary = (): AuxMode => dual && !composing() && !predicting() ? auxPage : 'candidates';
  const ready = () => kb?.status === 'ready' && kb?.pack?.layoutName === 't9-keys' &&
    !voicePhase && !kb.dictating && !kb.settings?.pinMessage;
  const more = () => (page+1)*8 < choices.length || next != null;
  const current = () => predicting() ? predictions : choices.slice(page*8,page*8+8);
  // 快捷设置跟随取消键（默认 B，交换面键后为 Y）。按下立即中断待提交手势，短按功能在松开时才执行。
  function setPerformanceMode(value: boolean) {
    if (stopped || typeof value !== 'boolean' || performanceMode === value) return;
    performanceMode = value;
    paint();
  }
  function setKeyGuide(value: boolean) {
    if (stopped || typeof value !== 'boolean' || value === showKeyGuide) return;
    showKeyGuide = value;
    paint();
  }
  function setCandidateBar(value: boolean) {
    if (stopped || typeof value !== 'boolean' || value === candidateBar) return;
    // 切换轮盘只取消未松开的手势，保留拼音、候选页和选中位置。
    cancel();
    candidateBar = value;
    dual = auxiliaryPad && !candidateBar;
    rightOnly = candidateBar && swapSticks;
    mode = 't9';
    letters = '';
    auxPage = 'symbols';
    message = '';
    if (candidateBar && !swapSticks) physicalTilt = null;
    resumeEditing();
    paint();
  }
  const menuKey = editHand+'/high';
  let quick: QuickSelection | null = null, draining = false;
  let menuHold: {start: number; short: boolean; moving: boolean} | null = null;
  let physicalTilt: number | null = null, leftRest = true, navLeft = false;
  const editing = () => !(quick || menuHold || draining);
  function openMenu() {
    if (stopped || !editing()) return;
    now = clock();
    openQuick();
  }
  function openQuick() {
    dismiss();
    menuHold = null;
    cancel();
    version++;
    loading = false;
    message = '';
    quick = {index:0,confirm:false,note:''};
    // 从游戏接管左摇杆时先等回中，避免菜单误跳。
    navLeft = !rightOnly && leftRest;
    if (voicePhase === 'listening') endVoice('cancel');
    pulse(editHand);
    paint();
  }
  function closeQuick() {
    quick = null;
    // 关闭用的取消键和菜单中按下的所有键都必须松开。摇杆要先回中再重新激活。
    draining = held.size > 0;
    pulse(editHand);
    if (!draining) resumeEditing();
    paint();
  }
  function resumeEditing() {
    primed = rightPrimed = candidateCentered = leftNeutral = false;
    candidateSlot = null;
    rightHeld = rightBlocked = entryHeld = confirmedWhileHeld = false;
    if (physicalTilt != null) {
      if (swapSticks && !rightAnalog) entryHeld = true;
      else if (!swapSticks && !candidateBar) rightHeld = rightBlocked = true;
    }
  }
  // 只有网页练习用鼠标点选。VR 只通过实体按键和左摇杆导航。
  function point(index: unknown) {
    if (stopped || !quick) return;
    const close = index === 'close';
    const row = isIndex(index) && index < menuKeys.length ? index : quick.index;
    if (!!quick.close === close && quick.index === row) return;
    quick.close = close;
    quick.index = row;
    quick.confirm = false;
    quick.note = '';
    paint();
  }
  function navigate(delta: number, hand: Hand) {
    if (!quick) return;
    quick.close = false;
    quick.index = (quick.index + delta + menuKeys.length) % menuKeys.length;
    quick.confirm = false;
    quick.note = '';
    pulse(hand);
    paint();
  }
  function switchSetting() {
    if (!quick) return;
    if (quick.close) return closeQuick();
    const key = menuKeys[quick.index];
    if (!key) return;
    const states = {dark,showKeyGuide,candidateBar,performanceMode,showTyping:kb?.settings?.showTyping !== false,
      autoSend:kb?.settings?.autoSend === true};
    const value = !states[key];
    quick.note = '';
    if (key === 'autoSend' && value && !quick.confirm) {
      // FoxPanel 会立即为已有草稿启动自动发送计时。
      quick.confirm = true;
      pulse('right');
      return paint();
    }
    quick.confirm = false;
    let applied = false;
    try { applied = setSetting?.(key,value) === true; } catch {}
    if (!applied) quick.note = '设置未生效，请重试';
    else {
      if (key === 'dark') dark = value;
      if (key === 'showKeyGuide') showKeyGuide = value;
      pulse('right');
      if (key === 'candidateBar') return setCandidateBar(value);
      if (key === 'performanceMode') return setPerformanceMode(value);
    }
    paint();
  }
  function menuButton(id: string, down: boolean) {
    if (held.has(id) === down) return;
    if (down) held.add(id); else held.delete(id);
    if (!gripping()) gripLatched = false;
    if (draining) {
      draining = held.size > 0;
      if (!draining) { resumeEditing(); paint(); }
      return;
    }
    if (quick) {
      if (down && id === menuKey) closeQuick();
      else if (down && (id === 'right/low' || id === 'right/trigger')) {
        // 物理 A 与右扳机任选其一。同时按下只算一次，避免误确认自动送出。
        if (!(held.has('right/low') && held.has('right/trigger'))) switchSetting();
      }
      return;
    }
    if (down && id === menuKey) {
      const moving = leftIndex != null || centerAt != null || entryHeld || rightHeld || sendHold || triggerHold;
      menuHold = {start:now,short:ready(),moving:!!moving};
      if (gripping()) gripLatched = true;
      cancel();
      if (moving && !predicting()) notice('已取消本次操作');
    } else if (!down && id === menuKey && menuHold) {
      const hold = menuHold;
      if (now-hold.start >= 600) return openQuick();
      menuHold = null;
      if (hold.short && ready()) {
        if (hold.moving && !predicting()) cursor = 0;
        else press(id);
      }
    } else if (!down && id === 'left/grip' && voicePhase === 'listening') endVoice('stop');
    paint();
  }
  // 只有当前格子能换层。滑向另一格时丢弃旧气泡，重新计算停留时间。
  function beginLayerHold(wheel: Wheel, slot: number, from: InputMode) {
    layerHold = null;
    if (slot >= 8) return;
    let target: LayerHint['target'];
    if (wheel === 'entry' && from === 't9' && !letters) {
      if (slot === 0) target = english ? 'chinese' : 'english';
      else if (slot === 7) target = 'digits';
      else return;
    } else if (!composing() && symbolPage(from)) {
      target = from === 'symbols2' ? 'symbols' : 'symbols2';
    } else return;
    layerHold = {wheel,slot,start:now,target,armed:false};
  }
  function releaseLayer(wheel: Wheel) {
    if (layerHold?.wheel !== wheel) return null;
    const hold = layerHold;
    layerHold = null;
    return now-hold.start >= modeMs ? hold.target : null;
  }
  const progress = () => sendHold ? Math.min(1,(now-sendHold.start)/sendMs) :
    triggerHold ? (triggerHold.copied ? 0 : Math.min(1,(now-triggerHold.start)/copyMs)) :
    layerHold ? Math.min(1,(now-layerHold.start)/modeMs) : 0;
  function notice(text: string) { message = text; until = now + 1350; }
  const finishSpelling = '请先确认候选词或取消拼音';
  // 词库服务启用时，前一次拼音按键可能还在等待宿主回执。
  const spellingBusy = () => composing() || keyUntil > clock();
  function applyLayer(target: LayerHint['target']) {
    if (spellingBusy()) return notice(finishSpelling);
    dismiss();
    message = '';
    letters = '';
    if (target === 'english' || target === 'chinese') {
      english = target === 'english';
      mode = 't9';
    } else if (dual) auxPage = target;
    else mode = target;
  }
  function selectLayer(target: LayerHint['target']) {
    if (stopped || !editing() || !ready() || !bound) return;
    now = clock();
    cancel();
    applyLayer(target);
    paint();
  }
  function toggleLanguage() {
    selectLayer(english ? 'chinese' : 'english');
    return english;
  }
  function nextLayer() {
    if (mode === 'symbols' || mode === 'symbols2') selectLayer(mode === 'symbols' ? 'symbols2' : 'symbols');
  }
  function openDigits() {
    selectLayer('digits');
  }
  function copyDraft() {
    if (!triggerHold) return;
    triggerHold.copied = true;
    const text = kb?.text;
    if (!text?.trim()) copyNote = '没有可复制的文字';
    else {
      try {
        const result = copy?.(text);
        copyNote = typeof result === 'string' ? result : result === true ? '已复制全文' : '复制失败';
        if (result) pulse('left');
      } catch {
        copyNote = '复制失败';
      }
    }
    notice(copyNote);
  }
  function releaseTrigger() {
    if (!triggerHold) return;
    if (!triggerHold.copied && ready() && bound) {
      if (now - triggerHold.start >= copyMs) copyDraft();
      else commit(8,'left');
    }
    triggerHold = null;
  }
  function hint(auxMode: AuxMode) {
    if (quick) return `L摇杆  ↑↓      A 确定      ${cancelKey}退出`;
    if (kb?.settings?.pinMessage) return '请关闭置顶后再输入';
    if (voicePhase === 'processing') return '正在识别…';
    if (voicePhase === 'listening') return '语音输入中 · 松开左握把结束';
    if (kb?.dictating) return '语音输入中';
    if (kb?.status === 'failed') return '输入引擎不可用，请检查 FoxPanel';
    if (kb?.pack?.layoutName !== 't9-keys') return '请检查九宫格拼音语言包是否已启用';
    if (!ready()) return '正在准备拼音词库…';
    if (sendHold) {
      const gripName = splitGrips ? '右握把' : '两侧握把';
      return sendHold.armed ? `松开${gripName}发送 · ${cancelKey} 取消` :
        `按住${gripName} ${sendMs/1000} 秒 · 提前松开取消`;
    }
    if (!bound) return '左摇杆未绑定，请检查 SteamVR 控制器设置';
    if (letters) {
      if (leftIndex === 8) return '回中返回字母组';
      const letter = leftIndex == null ? '' : letterWheels.get(letters)?.[leftIndex];
      return letter ? `回中输入 ${letter}` : '左侧大写 · 右侧小写';
    }
    if (mode === 't9' && leftIndex === 7) {
      if (spellingBusy()) return finishSpelling;
      const short = !dual || auxPage === 'digits' ? '符号' : '数字';
      return short === '数字' ? '回中切换到数字' : '短拨进入符号 · 长按进入数字';
    }
    if (mode === 't9' && leftIndex === 0) {
      if (spellingBusy()) return layerHold?.armed ? finishSpelling : '回中输入 2';
      return english ? '短拨选择 ABC · 长按切回中文' : '短拨输入 2 · 长按切换英文';
    }
    if (mode === 't9' && english && leftIndex != null) return '回中选择字母组';
    if (leftIndex != null) return leftIndex === 8 ? (mode === 't9' ? '回中输入 5' : '回中返回主盘') : `回中输入 ${wheels[mode][leftIndex]}   ·   ${cancelKey} 取消`;
    if (auxMode !== 'candidates' && auxIndex != null) return `回中输入 ${wheels[auxMode][auxIndex]}   ·   ${cancelKey} 取消`;
    if (loading) return '正在加载候选词…';
    if (message) return message;
    if (mode === 'digits') return `${prevKey} 输入 9   ·   ${nextKey} 输入 0   ·   左扳机返回`;
    if (symbolPage(mode)) return '短拨输入符号 · 长按换层 · 右扳机切换到数字';
    if (english) return '选择字母组 · 长按 ABC 切回中文';
    if (predicting()) return `联想 · ${prevKey} / ${nextKey} 选词 · 右扳机上屏 · ${cancelKey} 收起`;
    if (composing() && candidateBar) return `${prevKey} / ${nextKey} 逐词选择   ·   右扳机确认`;
    if (composing()) return `${swapSticks ? '左杆' : '右杆'}选词   ·   右扳机确认   ·   ${prevKey} / ${nextKey} 翻页`;
    if (dual) return auxPage === 'digits'
      ? `${prevKey} 输入 9   ·   ${nextKey} 输入 0   ·   左上切回符号`
      : `${swapSticks ? '右杆拼音   ·   左杆符号' : '左杆拼音   ·   右杆符号'}   ·   左上切换数字`;
    return (swapSticks ? '右杆' : '左杆') + '输入   ·   左扳机输入 5   ·   左上角打开符号盘';
  }
  function paint() {
    if (stopped) return;
    lastPaintAt = now;
    const auxMode = auxiliary();
    const list = auxMode === 'candidates' ? current().map(c => c.text) : wheels[auxMode];
    lastProgress = Math.max(0,progress());
    // 练习页保留完整操作提示，头显仅显示需要当下处理的信息。
    const help = hint(auxMode);
    const needsAttention = !ready() || !bound || sendHold || loading || message ||
      (mode === 't9' && !letters && leftIndex === 7 && !layerHold?.armed);
    const feedback = needsAttention ? help :
      mode === 'digits' ? `${prevKey} 输入 9　 ${nextKey} 输入 0` : '';
    const picked = current()[cursor];
    const reading = picked && 'extra' in picked ? picked.pinyin : page === 0 && cursor === 0 ? spelling : undefined;
    const index = auxMode === 'candidates' ? (list.length ? cursor : null) : auxIndex;
    const layerHint = layerHold?.armed && !spellingBusy() ? {wheel:layerHold.wheel,slot:layerHold.slot,target:layerHold.target} : null;
    draw({mode,english,letters,auxMode,dark,showKeyGuide,quick:quick && {...quick,guide:help,showKeyGuide,candidateBar,performanceMode,showTyping:kb?.settings?.showTyping !== false,
      autoSend:kb?.settings?.autoSend === true},layerHint,layerWheel:layerHold?.wheel,copyNote:message === copyNote ? copyNote : '',
      swapSticks,swapButtons,candidateBar,instantSend,rightAnalog,rightDeclared,
      splitGrips,voicePhase,dictation:kb?.dictating ? kb.dictation ?? '' : '',
      innerPending: centerAt != null && leftIndex == null,
      heldKeys: Array.from(held, id => id.replace('/', '-')),
      left:letterWheels.get(letters) ?? wheels[mode],center:mode === 't9' && !letters ? '5' : '返回',leftIndex,
      right:list,rightIndex:index,page:page+1,more:more(),text:kb?.text ?? '',caret:kb?.caret ?? 0,
      prediction:predicting(),composition:reading || kb?.composition || '',
      hint:candidateBar && !predicting() ? feedback : help,feedback,ready:!!ready(),progress:lastProgress,
      selected:auxMode === 'candidates' ? list[index ?? 0] ?? '' : ''});
  }
  function blockRight() {
    if (layerHold?.wheel === 'choices') layerHold = null;
    rightBlocked = rightHeld;
    auxIndex = null;
  }
  function cancel() {
    if (leftIndex != null || centerAt != null || entryHeld || (!swapSticks && !leftNeutral)) primed = false;
    leftIndex = null;
    centerAt = null;
    blockRight();
    sendHold = null;
    layerHold = triggerHold = null;
  }
  function suspend({isBound = bound} = {}) {
    bound = isBound;
    pending = undefined;
    keyUntil = 0;
    if (!isBound) dismiss();
    menuHold = null;
    draining = false;
    if (quick) { quick.confirm = quick.close = false; navLeft = false; }
    physicalTilt = null;
    if (voicePhase === 'listening') endVoice('cancel');
    cancel();
    cursor = 0;
    version++;
    loading = false;
    primed = false;
    leftNeutral = false;
    rightPrimed = false;
    candidateSlot = null;
    candidateCentered = false;
    entryHeld = false;
    // 丢失追踪时保持握把锁定，直到两手确实松开，防止重新绑定时误发送。
    if ((instantSend === true || splitGrips) && gripping()) {
      gripLatched = true;
      for (const id of held) if (!id.endsWith('/grip')) held.delete(id);
    } else held.clear();
    rightHeld = rightBlocked = confirmedWhileHeld = false;
    mode = 't9';
    letters = '';
    auxPage = 'symbols';
    message = '';
    paint();
  }
  // 原生候选立即可用。用户已移动摇杆、翻页、开始输入或更换服务后，忽略迟到的结果。
  function propose(state: InputKeyboard, inserted: boolean) {
    const service = assist?.state;
    if (!assist || !service || english || voicePhase || !editing() || mode !== 't9' || !bound ||
        leftIndex !== null || (rightHeld && !confirmedWhileHeld) || centerAt !== null || entryHeld || triggerHold || sendHold) return;
    const query = requestFor(state, service);
    if (!query || (!query.code && (!inserted || keyUntil > clock() || auxPage !== 'symbols'))) return;
    const id = ++requestId;
    const deadline = clock() + (query.code ? 120 : 220);
    if (!query.code) predictionUntil = deadline;
    const settled = () => { if (id === requestId) predictionUntil = 0; };
    const apply = (reply: unknown) => {
      settled();
      if (stopped || english || id !== requestId || clock() > deadline || !bound || !editing() ||
          !ready() || mode !== 't9' || loading || page || cursor || leftIndex !== null || (rightHeld && !confirmedWhileHeld) ||
          centerAt !== null || entryHeld || triggerHold || sendHold || !assist.state ||
          !validReply(reply, query, assist.state)) return;
      if (query.code) {
        const merged = mergeChoices(state.candidates ?? [], reply);
        choices = merged.choices;
        spelling = merged.spelling;
      } else if (reply.words.length) {
        predictions = reply.words.map(text => ({ text, extra: true, pinyin: '' }));
        layerHold = null;
      } else return;
      paint();
    };
    try { void assist.query(query).then(apply).catch(settled); }
    catch { settled(); }
  }

  function resetChoices(state: InputKeyboard | null) {
    dismiss();
    version++;
    loading = false;
    choices = [...(state?.candidates ?? [])];
    spelling = undefined;
    next = state?.candidatesNext ?? null;
    page = cursor = 0;
    blockRight();
    sendHold = null;
  }

  function refreshAssist() {
    if (stopped) return;
    const visible = predicting();
    pending = undefined;
    keyUntil = 0;
    resetChoices(kb);
    if (kb) propose(kb, visible);
    paint();
  }

  function update(source: unknown, phase: VoicePhase = voicePhase, theme = dark) {
    if (stopped) return;
    const state = isKeyboard(source) ? source : null;
    const wasSpeaking = !!voicePhase || !!kb?.dictating;
    voicePhase = phase;
    dark = theme === true;
    if (quick && kb?.settings?.autoSend !== state?.settings?.autoSend) quick.confirm = false;
    // 对照宿主上次的候选，重发相同内容时保留页码和高亮。
    const changed = !kb || !state || !sameCandidates(state, kb) || state.text !== kb.text ||
      state.lang !== kb.lang || (!!assist?.state && !sameDraft(state, kb));
    const blocked = wasSpeaking || !!voicePhase || !!state?.dictating || !!state?.settings?.pinMessage;
    if (blocked) {
      pending = undefined;
      keyUntil = 0;
      dismiss();
    }
    if (changed) {
      if (state?.composition || state?.candidates?.length || kb?.lang !== state?.lang) keyUntil = 0;
      const choice = pending;
      pending = undefined;
      if (choice?.query && kb && state && assist?.state?.learning && clock() - choice.at < 1500 &&
          choice.query.revision === assist.state.revision && confirmed(kb, state, choice.word)) {
        try { assist.confirm({ ...choice.query, word: choice.word }); }
        catch { /* 扩展已卸载时仍继续处理本次上屏。 */ }
      }
      const inserted = !!state && !!kb && sameMode(kb, state) && state.text.length > kb.text.length &&
        state.text.startsWith(kb.text);
      // 宿主可能迟一帧才返回拼音，先收起字母盘，让扳机和摇杆继续处理原候选。
      if (english && (state?.composition || state?.candidates?.length)) {
        cancel();
        english = false;
        letters = '';
        mode = 't9';
      }
      resetChoices(state);
      kb = state;
      if (state && !blocked) propose(state, inserted);
    } else kb = state;
    if (composing() || predicting()) {
      auxPage = 'symbols';
      // 拼音输入期间仍区分短按 ABC 与长按切换，避免误追加一个 2。
      if (layerHold?.target !== 'english' && layerHold?.target !== 'chinese' && layerHold?.target !== 'digits') layerHold = null;
    }
    if (quick || menuHold) paint();
    else if (voicePhase && kb?.status === 'ready' && !kb?.settings?.pinMessage) paint();
    else if (!ready()) suspend();
    else paint();
  }

  function action(a: InputAction, choice?: Choice, replace = false) {
    if (!ready() || stopped || !editing()) return;
    if (a.kind === 'text' || a.kind === 'send') letters = '';
    const service = assist?.state;
    const entering = service && a.kind === 'key' && /^Key[ADGJMPTW]$/.test(a.code);
    if (!entering) {
      pending = service && choice && kb ? {
        word: choice.text, at: clock(), query: service.learning ? requestFor(kb, service) : null,
      } : undefined;
    }
    keyUntil = entering ? clock() + 1500 : 0;
    dismiss();
    blockRight();
    version++;
    loading = false;
    message = '';
    if (act(a, service && choice && kb ? kb : undefined, replace) === false) {
      pending = undefined;
      keyUntil = 0;
    }
  }

  function confirmCandidate() {
    const item = current()[cursor];
    if (!item) return;
    confirmedWhileHeld = rightHeld;
    if ('extra' in item) {
      if (!assist?.state) return;
      action({ kind: 'text', text: item.text }, item, !predicting());
    } else action({ kind: 'select', index: item.index }, item);
    pulse('right');
  }
  // target 是候选列表的位置。上屏时才换成输入引擎的索引，索引可能不连续。
  async function moveTo(target: number, hand: Hand) {
    dismiss();
    blockRight();
    if (loading) return;
    const end = candidateBar ? '已是最后一个候选词' : '已是最后一页';
    if (target < 0) return notice(candidateBar ? '已是第一个候选词' : '已是第一页');
    if (target >= choices.length && next == null) return notice(end);
    const fetchPage = target >= choices.length;
    if (fetchPage) {
      const token = version;
      loading = true;
      try {
        // 输入引擎会过滤候选，一次返回的数量可能不足一页。
        while (target >= choices.length && next != null) {
          const result: unknown = await slice?.(next, 32);
          if (token !== version || stopped) return;
          if (!isSlice(result)) throw new Error('候选页内容无效');
          const extra = choices.filter(item => 'extra' in item);
          choices.push(...(extra.length ? result.items.filter(item => !extra.some(e => e.text === item.text)) : result.items));
          next = result.next !== null && result.next > next ? result.next : null;
          if (!result.items.length) break;
        }
      } catch {
        if (token !== version || stopped) return;
        notice('候选词加载失败，请重试');
      } finally {
        if (token === version) loading = false;
      }
    }
    if (!stopped && target < choices.length) {
      blockRight();
      page = Math.floor(target/8);
      cursor = target%8;
      pulse(hand);
    } else if (!message) notice(end);
    // 按键处理末尾统一绘制。只有跨异步加载的结果需要再刷新一次。
    if (fetchPage) paint();
  }
  function commit(i: number, hand: Hand = entryHand) {
    dismiss();
    if (letters) {
      if (i === 8) letters = '';
      else {
        const letter = letterWheels.get(letters)?.[i];
        if (!letter) return;
        action({kind:'text',text:letter});
      }
      pulse(hand);
      return;
    }
    const label = wheels[mode][i];
    if (i === 8 && mode !== 't9') mode = 't9';
    else if (mode !== 't9') {
      if (label === undefined) return;
      if (symbolPage(mode)) mode = 't9';
      action({kind:'text',text:label});
    } else if (i === 7) {
      if (spellingBusy()) notice(finishSpelling);
      else if (dual) auxPage = auxPage === 'digits' ? 'symbols' : 'digits';
      else mode = 'symbols';
    } else {
      const key = Number(i === 8 ? '5' : label)-2;
      if (english) letters = groups[key] ?? '';
      else {
        const code = codes[key];
        if (!code) return;
        action(keyAction(code));
      }
    }
    pulse(hand);
  }
  function mark(index: number) {
    if (index === leftIndex) return;
    dismiss();
    leftIndex = index;
    blockRight();
    beginLayerHold('entry', index, mode);
    message = '';
    paint();
  }
  function centerEntry() {
    const picked = leftIndex;
    leftIndex = null;
    centerAt = null;
    if (picked != null && !sendHold) {
      const target = releaseLayer('entry');
      if (target) applyLayer(target);
      else commit(picked);
      paint();
    }
  }
  // 左杆选词沿用宿主的离散倾斜阈值。
  function candidateAxis(x: number, y: number, mag: number) {
    candidateCentered = mag < .35;
    if (candidateCentered && !entryHeld) primed = true;
    const slot = mag < (candidateSlot == null ? .6 : .35) ? null :
      (Math.round(Math.atan2(x,y)*4/Math.PI)+8)%8;
    if (slot === candidateSlot) return;
    candidateSlot = slot;
    tilt(slot);
    paint();
  }
  function left(x: number | undefined, y: number | undefined, time = clock()) {
    if (stopped || !bound || x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) return;
    now = time;
    const mag = Math.hypot(x,y);
    leftRest = mag < .30;
    if (quick) {
      if (leftRest) navLeft = true;
      else if (navLeft && Math.abs(y) >= .58 && Math.abs(y) > Math.abs(x)) {
        navLeft = false;
        navigate(y > 0 ? -1 : 1,'left');
      }
      return;
    }
    if (rightOnly || !editing() || !ready()) return;
    leftNeutral = mag < (swapSticks ? .35 : .18);
    if (swapSticks) return candidateAxis(x,y,mag);
    entryAxis(x,y,mag);
  }
  // 重连或切换信号源时取消未完成的输入，忽略上一信号源的残留动作。
  function rightBinding(value: boolean, declared = true) {
    if (!swapSticks || stopped) return;
    // 离散偏转没有初始回中事件，单轮盘也没有左杆采样。
    const tiltReady = rightOnly && !value && bound && editing() && ready() && physicalTilt == null;
    if (rightAnalog === value) {
      if (tiltReady && !entryHeld) primed = true;
      if (rightDeclared !== declared) {
        rightDeclared = declared;
        paint();
      }
      return;
    }
    rightDeclared = declared;
    rightAnalog = value;
    rightPrimed = false;
    cancel();
    primed = tiltReady;
    entryHeld = false;
    paint();
  }
  function right(x: number | undefined, y: number | undefined, time = clock()) {
    if (!swapSticks || stopped || !bound || !editing() || !ready() || x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) return;
    now = time;
    rightBinding(true);
    const mag = Math.hypot(x,y);
    entryHeld = mag >= .18;
    if (!entryHeld) rightPrimed = true;
    if (rightPrimed) entryAxis(x,y,mag);
  }
  function entryAxis(x: number, y: number, mag: number) {
    if (mag < .18) {
      if (!swapSticks || rightOnly || candidateCentered) primed = true;
      const pending = centerAt != null && leftIndex == null;
      centerEntry();
      if (pending) paint();
      return;
    }
    if (!primed || sendHold || triggerHold || mag < inner) {
      const pending = centerAt != null && leftIndex == null;
      centerAt = null;
      if (pending) paint();
      return;
    }
    // 轻推选择中心键。从外圈回中时，即使在内圈停留也不输入 5。
    if (mag < outer) {
      if (leftIndex == null) {
        if (centerAt == null) {
          centerAt = now;
          if (dual) blockRight();
          paint();
        }
        if (now-centerAt >= 110) mark(8);
      }
      return;
    }
    centerAt = null;
    mark(entrySlot(x,y,letters,leftIndex));
  }
  function entryTilt(slot: number | null) {
    if (slot !== null && (!Number.isInteger(slot) || slot < 0 || slot > 7)) return;
    entryHeld = slot !== null;
    if (slot === null) {
      if (rightOnly || candidateCentered) primed = true;
      centerEntry();
      return;
    }
    if (bound && primed && !sendHold && !triggerHold) {
      const angle = entryAngle(slot);
      mark(entrySlot(Math.sin(angle),Math.cos(angle),letters));
    }
  }
  function tilt(slot: number | null) {
    const auxMode = auxiliary();
    if (slot === null) {
      const i = auxIndex;
      rightHeld = rightBlocked = confirmedWhileHeld = false;
      auxIndex = null;
      // 候选只移动光标。仅标点和数字在松杆时直接写入。
      const target = releaseLayer('choices');
      if (target) applyLayer(target);
      else if (auxMode !== 'candidates' && i != null && !sendHold) {
        const text = wheels[auxMode][i];
        if (text === undefined) return;
        action({kind:'text',text});
        pulse(candidateHand);
      }
    } else if (Number.isInteger(slot) && slot >= 0 && slot < 8) {
      requestId++;
      predictionUntil = 0;
      rightHeld = true;
      if (leftIndex != null || (dual && centerAt != null) || sendHold || triggerHold || !primed || mode !== 't9') rightBlocked = true;
      if (rightBlocked || loading) return;
      if (auxMode !== 'candidates') {
        if (auxIndex !== slot) beginLayerHold('choices', slot, auxMode);
        auxIndex = slot;
      } else if (current()[slot] && cursor !== slot) {
        cursor = slot;
        pulse(candidateHand);
      }
      message = '';
    }
  }
  function endVoice(reason: 'stop' | 'cancel') {
    voicePhase = 'processing';
    if (voice?.(reason) !== 'pending') voicePhase = '';
  }
  function startVoice() {
    if (!voice || kb?.canDictate === false) return notice('请在 FoxPanel 启用语音输入和识别服务');
    if (composing() || !primed || !bound || !leftReady() || entryHeld || rightHeld ||
        leftIndex != null || centerAt != null || sendHold || held.has('right/grip')) {
      if (composing()) return notice('请先确认候选词或取消拼音');
      return notice(candidateBar ? '请松开打字摇杆和右握把' : '请松开两个摇杆和右握把');
    }
    cancel();
    message = '';
    voicePhase = 'listening';
    if (!voice('start')) {
      voicePhase = '';
      notice('语音输入不可用，请检查 FoxPanel 语音设置');
    } else pulse('left');
  }
  function grip(hand: Hand, down: boolean) {
    if (down) dismiss();
    // 自动送出只更新实时预览。手动发送仍由握把触发，交给 FoxPanel 完成并清空正文。
    if (down && triggerHold) {
      triggerHold = null;
      return;
    }
    if (splitGrips && hand === 'left') {
      if (down && sendHold) {
        sendHold = null;
        return notice('已取消发送');
      }
      if (!down && !gripping()) gripLatched = false;
      if (!down && voicePhase === 'listening') endVoice('stop');
      else if (down && ready()) startVoice();
      return;
    }
    if (!down) {
      if (!gripping()) gripLatched = false;
      const sent = sendHold;
      sendHold = null;
      if (!sent) return;
      if (sent.armed && now-sent.start >= sendMs && sent.text === kb?.text && !composing() &&
          bound && primed && leftReady() && !entryHeld && !rightHeld) {
        action({kind:'send'});
      } else notice('已取消发送');
      return;
    }
    if (!kb || !ready() || !held.has('right/grip')) return;
    const leftDown = held.has('left/grip');
    if (splitGrips ? leftDown : !leftDown) return;
    if (instantSend === true) {
      if (gripLatched) return;
      gripLatched = true;
    }
    if (!kb.text?.trim() && !composing()) return notice('没有可发送的文字');
    if (!bound || !primed || !leftReady() || entryHeld ||
        composing() || leftIndex != null || rightHeld || mode !== 't9') {
      if (composing()) notice('请先确认候选词或取消拼音');
      else if (mode !== 't9') notice('短按左扳机返回主盘后再发送');
      else notice(candidateBar ? '请让打字摇杆回中后再发送' : '请让两个摇杆回中后再发送');
      return;
    }
    if (instantSend === true) {
      action({kind:'send'});
      pulse('right');
      return;
    }
    sendHold = {start:now,text:kb.text,armed:false};
  }
  function press(id: string) {
    if (id === 'right/trigger' && assist?.state && mode === 't9' &&
        (keyUntil > clock() || predictionUntil > clock() || leftIndex != null || centerAt != null || entryHeld || triggerHold)) return;
    const moving = leftIndex != null || centerAt != null || entryHeld || rightHeld || sendHold || triggerHold;
    if (instantSend === true && gripping()) gripLatched = true;
    cancel();
    message = '';
    if (id === editHand+'/high') {
      cursor = 0;
      if (predicting()) dismiss();
      else if (moving) notice('已取消本次操作');
      else if (letters) letters = '';
      else if (mode !== 't9') mode = 't9';
      else if (auxiliary() === 'digits' || auxiliary() === 'symbols2') auxPage = 'symbols';
      else if ((kb?.composition || keyUntil > clock()) && kb?.pack?.schema === 't9_pinyin') action(keyAction('Delete'));
      else notice('当前没有可取消的操作');
    } else if (id === editHand+'/low') {
      // 第一次退格只收起联想。按住不会继续删除，松开再按才交给宿主。
      if (predicting()) dismiss();
      else action(keyAction('Backspace'));
    }
    else if (id === 'left/trigger') triggerHold = {start:now,copied:false};
    else if (id === 'right/trigger') {
      if (loading || confirmedWhileHeld || (pending && clock() - pending.at < 1500)) return;
      if (composing() || predicting()) confirmCandidate();
      else if (symbolPage(mode)) mode = 'digits';
      else action({kind:'text',text:' '});
    } else if (id === pageHand+'/low' || id === pageHand+'/high') {
      const forward = id === pageHand+'/high';
      if (mode === 'digits' || auxiliary() === 'digits') action({kind:'text',text:forward ? '0' : '9'});
      else if (predicting()) {
        const target = cursor + (forward ? 1 : -1);
        if (predictions[target]) { cursor = target; pulse(pageHand); }
      }
      else if (composing()) {
        const step = forward ? 1 : -1;
        void moveTo(candidateBar ? page*8+cursor+step : (page+step)*8, pageHand);
      }
      else action(keyAction(forward ? 'ArrowRight' : 'ArrowLeft'));
    }
  }
  function signal(event: unknown, time = clock()) {
    if (stopped || !isPadInput(event)) return;
    now = time;
    if (event.kind === 'tilt') {
      if (candidateBar && !swapSticks) return;
      physicalTilt = event.slot;
    }
    if (event.kind === 'key') {
      const id = event.hand+'/'+event.key;
      if (id === menuKey || !editing()) return menuButton(id,event.down);
    }
    if (!editing()) return;
    // 语音输入时键盘暂停编辑，但仍须把松开握把的事件送到识别服务。
    if (!ready() && !(splitGrips && event.kind === 'key' && event.down === false)) return;
    if (event.kind === 'tilt' && swapSticks) {
      if (!rightAnalog) entryTilt(event.slot);
      return;
    }
    if (event.kind === 'tilt') tilt(event.slot);
    else if (event.kind === 'key') {
      const id = event.hand+'/'+event.key;
      if (held.has(id) === event.down) return;
      if (event.down) held.add(id); else held.delete(id);
      if (event.key === 'grip') grip(event.hand,event.down);
      else if (!event.down && id === 'left/trigger') releaseTrigger();
      else if (event.down && ['low','high','trigger'].includes(event.key)) press(id);
    }
    paint();
  }
  function tick(time = clock()) {
    if (stopped) return;
    now = time;
    if (menuHold && now-menuHold.start >= 600) return openQuick();
    if (quick || draining) return;
    const expired = message && now >= until;
    if (expired) message = '';
    const copied = triggerHold && !triggerHold.copied && now - triggerHold.start >= copyMs;
    if (copied && ready() && bound) copyDraft();
    const p = progress();
    if (p >= 1 && sendHold && !sendHold.armed) {
      sendHold.armed = true;
      pulse('right');
    } else if (p >= 1 && layerHold && !layerHold.armed) {
      layerHold.armed = true;
      pulse(layerHold.wheel === 'entry' ? entryHand : candidateHand);
      paint();
      return;
    }
    // 仅合并进度动画，长按达标、取消和真实输入仍在本帧处理。
    const progressChanged = now-lastPaintAt >= interval() && Math.abs(p-lastProgress) >= .035;
    if (copied || expired || progressChanged || (p === 1 && lastProgress !== 1)) paint();
  }
  function binding(value: boolean) {
    if (bound === value) return;
    suspend({isBound:value});
    if (value && kb?.composition && !page) propose(kb, false);
  }
  function dispose() {
    stopped = true;
    if (voicePhase === 'listening') endVoice('cancel');
    version++;
    held.clear();
  }
  return {update,refreshAssist,left,right,rightBinding,signal,tick,binding,suspend,dispose,point,nextLayer,openMenu,toggleLanguage,openDigits,setKeyGuide,setCandidateBar,setPerformanceMode};
}
