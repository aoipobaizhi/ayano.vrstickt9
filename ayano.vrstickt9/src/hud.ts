import type { Hand, HudModel, QuickModel, AuxMode, InputMode } from './input.ts';
import type { Hands, Layout } from './layout.ts';
import { BUBBLE_NAMES, BUBBLE_SIZE, BUBBLE_TARGETS } from './bubbles.ts';

export interface HudOptions {
  layout?: Layout;
  opacity?: number;
  highlight?: string | undefined;
  showKeyGuide?: boolean | undefined;
  showCandidateList?: boolean | undefined;
  overlayOnly?: boolean;
}

// 悬浮菜单画布只接收开关和主题，不接收草稿与候选词。
export interface MenuModel {
  quick: QuickModel;
  dark: boolean;
  swapButtons: boolean;
  spatialMenu?: boolean;
}

export type Hud = ReturnType<typeof mountHud>;
type ById = ReturnType<typeof bindIds>;

function find<T extends SVGElement = SVGElement>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error('输入面板缺少元素 ' + selector);
  return node;
}

// 模板在挂载后固定，按 id 区分需要测量的文字和其他图形。
function bindIds(scope: ShadowRoot) {
  function byId(id: 'draft' | 'composition' | 'dictation' | 'hint' | 'quick-note'): SVGTextElement;
  function byId(id: string): SVGElement;
  function byId(id: string): SVGElement {
    const node = scope.getElementById(id);
    if (!(node instanceof SVGElement)) throw new Error('输入面板缺少元素 #' + id);
    return node;
  }
  return byId;
}

function attribute(node: Element, key: string, value: number | string) {
  node.setAttribute(key, String(value));
}

// 头显与双手共用一张纹理。只渲染视图模型，不订阅输入，也不创建动画循环。
const FONT = '"Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", sans-serif';
const LABEL_SIZE = 28;
const CANDIDATE_SIZE = 32;
const DIGIT_SIZE = 49;
const OUTER = 199, HUB = 62;
// 字距固定，光标叠在两个字之间，不挤开左右的文字。
const DRAFT_GAP = 6;
const DRAFT_ORIGIN = 42;
// 全角标点的字面偏在字框一侧，轮盘中按可见笔画对齐。单位为 em。
const MARK_OFFSETS: Record<string, readonly [number, number]> = {
  '，': [.27, -.32], '。': [.29, -.30], '、': [.28, -.29],
  '：': [.24, 0], '？': [.12, 0], '！': [.11, 0], '；': [.24, 0],
  '“': [-.20, .28], '”': [.20, .28], '（': [-.22, 0], '）': [.22, 0],
  '《': [-.17, 0], '》': [.17, 0]
};
const GROUPS = { 2: 'ABC', 3: 'DEF', 4: 'GHI', 5: 'JKL', 6: 'MNO', 7: 'PQRS', 8: 'TUV', 9: 'WXYZ' };
const LETTERS = new Map(Object.entries(GROUPS));
const MODES = { t9: '九宫格', digits: '数字', symbols: '符号', symbols2: '符号 2' };
const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });
const chars = (value: string) => Array.from(segmenter.segment(value), part => part.segment);
const polar = (r: number, i: number): [number, number] => {
  const a = Math.PI * i / 4;
  return [+(r * Math.sin(a)).toFixed(2), +(-r * Math.cos(a)).toFixed(2)];
};

// 方向以八分之一圈为单位。内缘始终与轮心相接。
function wedge(a: number, b: number) {
  return `M${polar(OUTER,a)} A${OUTER} ${OUTER} 0 0 1 ${polar(OUTER,b)}
    L${polar(HUB,b)} A${HUB} ${HUB} 0 0 0 ${polar(HUB,a)} Z`;
}

// 仅切换字母盘时重算几何，复用全部节点，避免在拖动中替换命中目标。
function arrangeWheel(group: SVGGElement, letterCount: number) {
  const count = letterCount ? letterCount * 2 : 8;
  const key = letterCount ? 'letters-' + count : 'radial';
  if (group.dataset['geometry'] === key) return;
  group.dataset['geometry'] = key;
  const step = 8 / count;
  group.querySelectorAll<SVGGElement>('.sector').forEach((sector, i) => {
    sector.style.display = i < count ? '' : 'none';
    if (i >= count) return;
    // 主盘以正上方为首格中心，字母盘以正上方为大小写分界。
    const start = letterCount ? i * step : i - .5;
    const end = start + step;
    attribute(find(sector, '.wedge'), 'd', wedge(start, end));
    attribute(find(sector, '.tick'), 'd', `M${polar(187,end)} L${polar(letterCount ? 74 : 177,end)}`);
  });
}

function wheel(x: number, kind: 'entry' | 'choices') {
  const cells = Array.from({ length: 8 }, () => `<g class="sector">
      <path class="tick" stroke-opacity=".3" stroke-width="2"/>
      <path class="wedge"/>
      <g>
        <text class="value"></text><text class="sub" y="24"></text>
        <circle class="dot" r="4.5"/>
      </g>
    </g>`);
  return `<g class="wheel ${kind}" transform="translate(${x} 438) scale(.9)">
    <circle r="${OUTER}" class="frost"/>
    ${cells.join('')}
    <g class="hub">
      <circle r="${HUB}" class="core"/>
      <circle class="layer-timer" r="${HUB}" transform="rotate(-90)" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/>
      <text class="value"></text><text class="sub" y="24"></text>
    </g>
  </g>`;
}

// 圆形面键和动作图标只用黑白。扳机和侧握在同一个手柄轮廓上标出按压部位。
const FACES = {
  L:'M-5-9V9H6',
  A:'M-8 9 0-10 8 9 M-5 3H5',
  B:'M-6 10V-10H1C10-10 10 0 1 0H-6M1 0C11 0 10 10 1 10H-6',
  X:'M-7-9 7 9M-7 9 7-9',
  Y:'M-8-9 0 1 8-9M0 1V10'
};
// 左手提示和输入框共用同一个麦克风轮廓。底部灰底表示按下，输入框的蓝底表示正在语音输入。
const MIC = 'M-5.8-8.2a5.8 5.8 0 0 1 11.6 0v5.4a5.8 5.8 0 0 1-11.6 0Z M-11-3v1a11 11 0 0 0 22 0v-1 M0 9v5 M-5 14h10';
const ACTIONS = {
  '语音':MIC,
  '左移':'M12 0H-11M-2-9-11 0-2 9',
  '右移':'M-12 0H11M2-9 11 0 2 9',
  '上一词':'M5-10-5 0 5 10',
  '下一词':'M-5-10 5 0-5 10',
  '上页':'M-11-10V10M8-10-2 0 8 10',
  '下页':'M11-10V10M-8-10 2 0-8 10',
  '退格':'M-14 0-5-10H11Q14-10 14-7V7Q14 10 11 10H-5ZM-2-4 6 4M6-4-2 4',
  '取消':'M-9-9 9 9M9-9-9 9',
  '返回':'M-3-10-13-1-3 8M-13-1H4Q13-1 13 9',
  '确认':'M-12-1-4 7 12-9',
  '空格':'M-13-5V6H13V-5',
  '数字':'M-3-12-7 12M7-12 3 12M-11-5H12M-12 5H11',
  '复制':'M-4-5H11V12H-4ZM-11 5V-12H4',
  '双握':'M-14-6-8 0-14 6M14-6 8 0 14 6M-3-10V10M3-10V10',
  '发送':'M-13-1 13-12 3 13-2 4-13-1ZM-2 4 13-12',
  '长按':'M-13-3 10-12 2 10-3 2-13-3ZM-3 2 10-12M14 2A15 15 0 0 1-12 8',
  '5':'M7-10H-6L-7 0C-4-2 6-5 7 3S-3 13-8 8',
  '9':'M7-4A7 7 0 1 1-7-4 7 7 0 1 1 7-4L-1 11',
  '0':'M0-11C-10-11-10 11 0 11S10-11 0-11Z'
};
type Cap = keyof typeof FACES | 'trigger' | 'grip';

function capIcon(key: Cap, hand?: Hand) {
  if (key !== 'trigger' && key !== 'grip') {
    return `<circle class="face" r="15.5"/><path class="glyph" transform="scale(.7)" d="${FACES[key]}"/>`;
  }
  const grip = key === 'grip';
  return `<g transform="scale(${hand==='left'?-.86:.86} .86)">
    <path d="M-5-14Q4-19 10-11L9-5 6-1 5 12Q4 16 0 16H-4Q-8 16-8 12L-7-2-12-7Q-14-12-5-14Z"
      class="device-shell" stroke-linejoin="round"/>
    <path fill="currentColor" d="${grip?'M-9 0Q-1-2-2 5L-3 11Q-3 14-8 13L-10 11Z':'M-12-7Q-11-14 3-13L1-7Q0-2-7-3Z'}"/>
  </g>`;
}
// 固定和跟手布局都以轮心为基准。每组按键和动作用同一个中心排版。
const GUIDE_DROP = 227;
const SINGLE_Y = 427, SINGLE_SCALE = .85;
const ROW_STEP = 56;
const rowDrop = (i: number) => 205 + i * ROW_STEP;
function keyGuide() {
  const side = (hand: Hand, x: number, labels: readonly [Cap, Cap]) => {
    const cap = (key: string, name: Cap, center: number) => `<g data-key="${hand}-${key}" transform="translate(${center-17} 0)">
      <rect class="press-mark" x="-21" y="-21" width="76" height="42" rx="21"/>
      ${capIcon(name,hand)}
      <g class="action" transform="translate(34 0) scale(.85)"><title></title><path/></g>
    </g>`;
    return `<g data-hand="${hand}" transform="translate(${x} ${438+GUIDE_DROP})">
      <rect class="frost" x="-178" y="-28" width="356" height="56" rx="28"/>
      ${hand === 'left' ? `<path class="guide-divider" d="M-155 ${ROW_STEP/2}H155" aria-hidden="true"/>` : ''}
      ${cap('low',labels[0],-129)}
      ${cap('high',labels[1],-43)}
      ${cap('trigger','trigger',43)}
      ${cap('grip','grip',129)}
    </g>`;
  };
  return `<g class="key-guide">
    ${side('left',204,['X', 'Y'])}
    ${side('right',596,['A', 'B'])}
    <g id="voice-key" aria-label="语音输入" transform="translate(736 60)">
      <rect class="cap" x="-31" width="62" y="-31" height="62" rx="31"/>
      <path class="mic" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" d="${MIC}"/>
      <text y="-1" font-size="21">识别中</text>
    </g>
  </g>`;
}

// 摇杆聚焦与开关状态分开表示，选中时也能看清开关位置。
function quickSettings() {
  const rows = [
    ['显示输入状态', 'M-11 -12h22a4 4 0 0 1 4 4V6a4 4 0 0 1-4 4H-2l-8 6v-6h-1a4 4 0 0 1-4-4V-8a4 4 0 0 1 4-4Z M-7-1h.5 M0-1h.5 M7-1h.5'],
    ['自动送出', 'M-14-1 14-14 3 15-2 4-14-1Z M-2 4 14-14'],
    ['深色模式', 'M14 4A15 15 0 0 1-5-14 15 15 0 1 0 14 4Z'],
    ['按键提示', 'M-13-10H13Q17-10 17-6V6Q17 10 13 10H-13Q-17 10-17 6V-6Q-17-10-13-10Z M-10-3h.6M-3-3h.6M4-3h.6M10-3h.6M-6 4H6'],
    ['单轮盘模式', 'M0-16a16 16 0 1 1 0 32 16 16 0 1 1 0-32 M0-5a5 5 0 1 1 0 10 5 5 0 1 1 0-10 M0-16v5 M16 0h-5 M0 16v-5 M-16 0h5'],
    ['性能模式', 'M-14 10a17 17 0 1 1 28 0H-14Z M-10 1l-2-1 M0-8v-3 M10 1l2-1 M-1 4l8-10 M2 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z']
  ];
  return `<g id="quick" aria-label="快捷设置" style="display:none">
    <rect class="frost" x="-304" y="-292" width="608" height="584" rx="36"/>
    <text class="quick-title" y="-246">快捷设置</text>
    <g id="quick-close" role="button" aria-label="关闭快捷设置" transform="translate(257 -246)">
      <rect x="-35" y="-35" width="70" height="70" fill="none"/>
      <path d="M-10 -10L10 10M-10 10L10 -10"/>
    </g>
    ${rows.map(([title,icon], i) => `<g class="quick-row" data-quick-index="${i}" transform="translate(0 ${i*70-174})"
        role="switch" aria-label="${title}">
      <rect class="quick-focus" x="-276" y="-32" width="552" height="64" rx="19"/>
      <path class="quick-icon" transform="translate(-235 0) scale(.87)" d="${icon}"/>
      <text x="-196" y="-1">${title}</text>
      <rect class="switch-track" x="178" y="-19" width="74" height="38" rx="19"/>
      <g class="switch-knob"><circle cx="197" r="14" fill="#fff"/></g>
    </g>`).join('')}
    <g id="quick-confirm" transform="translate(0 237)">
      <rect x="-276" y="-24" width="552" height="48" rx="15"/>
      <g transform="translate(-231 0)" class="quick-icon">
        <path d="M-2-12Q0-16 2-12L15 9Q17 13 12 13H-12Q-17 13-15 9Z M0-4v6 M0 7v.5"/>
      </g>
      <text x="13" y="-1">对方可预览输入框内容。再按一次开启</text>
    </g>
    <text id="quick-note"></text>
    <g id="quick-guide"><title></title>
      <g transform="translate(-135 0)">${capIcon('L')}
        <path class="action" transform="translate(34 0) scale(.85)" d="M-7-5 0-12 7-5M0-12V12M-7 5 0 12 7 5"/>
      </g>
      <g transform="translate(-17 0)">${capIcon('A')}
        <path class="action" transform="translate(34 0) scale(.85)" d="${ACTIONS['确认']}"/>
      </g>
      <g transform="translate(101 0)">
        <g class="normal-exit">${capIcon('B')}</g>
        <g class="swapped-exit">${capIcon('Y')}</g>
        <path class="action" transform="translate(34 0) scale(.85)" d="${ACTIONS['取消']}"/>
      </g>
    </g>
  </g>`;
}

function renderQuick(byId: ById, dark: boolean, quick: QuickModel, swapButtons: boolean) {
  const menu = byId('quick');
  byId('quick-close').classList.toggle('aimed',!!quick.close);
  const states = [quick.showTyping, quick.autoSend, dark, quick.showKeyGuide !== false, quick.candidateBar, quick.performanceMode];
  menu.querySelectorAll('.quick-row').forEach((row,i) => {
    row.classList.toggle('selected', !quick.close && quick.index === i);
    row.classList.toggle('on', !!states[i]);
    row.setAttribute('aria-checked', String(!!states[i]));
  });
  // 菜单中心始终位于纹理中心。提示出现时向上下等量扩展，不移动已聚焦的行。
  const note = !quick.confirm && typeof quick.note === 'string' ? quick.note.trim() : '';
  const expanded = !!(quick.confirm || note);
  const footer = expanded ? 282 : 250;
  const back = find(menu, '.frost');
  menu.setAttribute('transform','translate(400 358)');
  attribute(back, 'y', expanded ? -320 : -292);
  attribute(back, 'height', expanded ? 640 : 584);
  byId('quick-confirm').style.display = quick.confirm ? '' : 'none';
  const message = byId('quick-note');
  attribute(message, 'y', 237);
  fit(message, note, 536, 23);
  const guide = byId('quick-guide');
  guide.setAttribute('transform', `translate(0 ${footer})`);
  guide.classList.toggle('swapped',!!swapButtons);
  setText(find(guide, 'title'), quick.guide ?? `L摇杆  ↑↓      A 确定      ${swapButtons ? 'Y' : 'B'}退出`);
}

const isSymbols = (mode: InputMode | AuxMode) => mode === 'symbols' || mode === 'symbols2';
const isAux = (vm: HudModel) => vm.auxMode === 'digits' || isSymbols(vm.auxMode);
// 左上角显示回中后要切换到的模式，辅助盘轮心仍显示当前模式。
const modeKey = (vm: HudModel) => isSymbols(vm.auxMode) || (vm.prediction && !vm.candidateBar) ? MODES.digits : MODES.symbols;
const composing = (vm: HudModel) => !!vm.composition || (!isAux(vm) && vm.right.length > 0);

type ActionLabel = keyof typeof ACTIONS;
type ActionPair = readonly [ActionLabel, ActionLabel];

function guideLabels(scope: ShadowRoot, vm: HudModel) {
  const hasCode = composing(vm);
  const select: ActionPair = vm.candidateBar || vm.prediction ? ['上一词','下一词'] : ['上页','下页'];
  const nav: ActionPair = vm.mode === 'digits' || vm.auxMode === 'digits' ? ['9','0'] :
    hasCode ? select : ['左移','右移'];
  const edit: ActionPair = ['退格','取消'];
  const left = vm.swapButtons ? edit : nav;
  const right = vm.swapButtons ? nav : edit;
  const labels: Record<string, ActionLabel> = {
    'left-low':left[0], 'left-high':left[1], 'right-low':right[0], 'right-high':right[1],
    'left-trigger':vm.copyNote ? '复制' : vm.mode === 't9' && !vm.letters ? '5' : '返回',
    'right-trigger':hasCode ? '确认' : isSymbols(vm.mode) ? '数字' : '空格',
    'left-grip':vm.splitGrips ? '语音' : '双握',
    'right-grip':vm.instantSend ? '发送' : '长按'
  };
  scope.querySelectorAll<SVGGElement>('.key-guide [data-hand] [data-key]').forEach(node => {
    const action = find(node, '.action');
    const label = labels[node.dataset['key'] ?? ''];
    if (!label) return;
    setText(find(action, 'title'),label);
    find(action, 'path').setAttribute('d',ACTIONS[label]);
  });
  find(scope, '.key-guide').classList.toggle('split', !!vm.splitGrips);
}

// 正文始终不透明，用户文字只经 textContent 写入。
// 平面降级与空间层共用同一份图形和排版。
const bubbleContent = (title = '') => `
    <circle r="52"/>
    <text class="layer-action" y="-15">松开进入</text>
    <text class="layer-name" y="13">${title}</text>`;
const BUBBLE_STYLE = `
  .symbol-bubble { fill:var(--pick); stroke:var(--pick-edge); stroke-width:1.5; }
  .symbol-bubble text { fill:var(--pick-text); stroke:none; font-size:19px; }
  .symbol-bubble .layer-action { opacity:.88; }
  .symbol-bubble .layer-name { font-size:25px; font-weight:600; }`;

const TEMPLATE = `
<style>
  svg {
    display:block; width:100%; height:100%; overflow:hidden; pointer-events:none; fill:currentColor;
    color:#000; --muted:#505050; --number:#707070;
    --panel:#e0e1e2; --keys:#f7f7f8; --core:#c5c8cb; --menu:#e0e1e2;
    --field-top:#fff; --field-bottom:#ededed; --field-edge:.88; --field-glow:rgba(255,255,255,.52);
    --mark:#79b4ff; --marked-text:#183e76; --caret:#4579b3; --control-ink:#333;
    --switch-on:#444; --switch-off:#aaa;
  }
  svg.dark {
    color:#f6f6f6; --muted:#d4d4d4; --number:#d4d4d4;
    --panel:#333; --keys:#606060; --core:#3d3d3d; --menu:#222;
    --field-top:#414141; --field-bottom:#2c2c2c; --field-edge:.28; --field-glow:rgba(255,255,255,.24);
    --mark:#70b0ff; --marked-text:#ecf5ff; --caret:#a6cbed; --control-ink:#f6f6f6;
    --switch-on:#808080; --switch-off:#444;
  }
  text { font-family:${FONT}; font-weight:500; dominant-baseline:central; text-anchor:middle; white-space:pre; }
  .key-guide [data-hand], #quick-guide { --ink:#252525; --paper:#fff; color:var(--ink); }
  .dark .key-guide [data-hand], .dark #quick-guide { --ink:#f3f3f3; --paper:#191919; }
  .guide-divider { stroke:currentColor; stroke-width:1.35; stroke-opacity:.16; stroke-linecap:round; }
  .key-guide:not(.stacked) .guide-divider, .key-guide.stacked [data-hand="right"] > .frost { display:none; }
  .face { fill:currentColor; }
  .action, .glyph { fill:none; stroke:currentColor; stroke-width:3.2; stroke-linecap:round; stroke-linejoin:round; }
  .glyph { stroke:var(--paper); stroke-width:3.6; }
  .device-shell { fill:none; stroke:currentColor; stroke-width:2.65; }
  .press-mark { fill:#909090; fill-opacity:.42; opacity:0; }
  svg:not(.vr) .press-mark { transition:opacity .12s ease-out; }
  svg .pressed .press-mark { opacity:1; transition:none; }
  #quick-guide:not(.swapped) .swapped-exit, #quick-guide.swapped .normal-exit { display:none; }
  .minimal .key-guide [data-hand],
  .key-guide:not(.split) #voice-key, #voice-key text, #voice-key[data-phase="processing"] .mic { display:none; }
  #voice-key .cap { fill:transparent; transition:none; }
  #voice-key[data-phase="processing"] text { display:inline; }
  .frost { fill:var(--panel); fill-opacity:var(--opacity); }
  /* 柔光仅作用于两个底面，避开文字、光标和候选词的高亮。 */
  #field, #strip > .frost {
    fill:url(#field-tone); stroke:#fff; stroke-opacity:var(--field-edge); stroke-width:2;
    filter:drop-shadow(0 0 3px var(--field-glow));
  }
  .wheel > .frost { fill:var(--keys); }
  .core { fill:var(--core); }
  .wheel .tick { stroke:var(--muted); }
  .entry[data-mode="letters"] .tick { stroke-opacity:.17; stroke-width:1.25; }
  .wheel .dot { fill:var(--number); opacity:.72; }
  .layer-timer { fill:none; stroke:var(--pending); stroke-width:4; }
  .changing-layer .hub { visibility:hidden; }
  .entry .pending .core { stroke:var(--pending); stroke-width:5; }
  .wheel .value { font-weight:500; font-synthesis:none; }
  .wheel .punctuation, .entry .hub .return { font-family:"Microsoft YaHei UI",sans-serif; font-weight:400; }
  .sub { fill:var(--muted); font-size:23px; font-weight:500; letter-spacing:.7px; }
  .dot, .wedge { display:none; }
  .empty .dot, .active .wedge { display:inline; }
  .wedge, .active .core { fill:var(--pick); }
  .wedge, .active .core, #strip .current .hit { stroke:var(--pick-edge); stroke-width:2; }
  .entry .sub { font-size:20px; font-weight:500; }
  .entry .sector .sub { fill:var(--number); }
  .wheel .active .value, .wheel .active .sub { fill:var(--pick-text); }
  #strip .hit { fill:transparent; }
  #strip .current .hit { fill:var(--candidate); }
  #strip .current text { fill:var(--candidate-text); }
  #word-mark, #voice-key[data-phase="listening"] .cap { fill:var(--mark); fill-opacity:.27; }
  #preedit, #voice-key[data-phase="listening"] .mic { color:var(--marked-text); }
  #strip path { fill:none; stroke:var(--muted); stroke-width:4; stroke-linecap:round; stroke-linejoin:round; }
  #draft { text-anchor:start; font-size:49px; letter-spacing:${DRAFT_GAP}px; }
  #language { fill:var(--muted); font-weight:500; font-size:29px; }
  #preedit text { fill:currentColor; }
  #hint { fill:currentColor; }
  ${BUBBLE_STYLE}
  #caret { fill:var(--caret); }
  #hold { fill:var(--control-ink); }
  #typing.dimmed { opacity:.26; pointer-events:none; }
  #typing.dimmed > :not(#editor), #typing.dimmed #hold, #typing.dimmed #caret,
  .hand-lost { visibility:hidden; }
  #quick > .frost { fill:var(--menu); fill-opacity:.98; }
  #quick-close path { fill:none; stroke:currentColor; stroke-width:3.6; stroke-linecap:round; }
  #quick-close.aimed path { color:var(--control-ink); transform:scale(1.15); }
  .quick-title { font-size:33px; font-weight:600; }
  .quick-row text { font-size:29px; text-anchor:start; fill:currentColor; }
  .quick-icon { fill:none; stroke:currentColor; stroke-width:2.7; stroke-linecap:round; stroke-linejoin:round; }
  .quick-focus { fill:transparent; }
  .quick-row.selected { color:var(--pick-text); }
  .quick-row.selected .quick-focus { fill:var(--pick); stroke:var(--pick-edge); stroke-width:2; }
  .switch-track { fill:var(--switch-off); }
  .quick-row.selected .switch-track { stroke:var(--pick-text); stroke-opacity:.4; stroke-width:1.5; }
  .quick-row.on .switch-track { fill:var(--switch-on); }
  .quick-row.on .switch-knob { transform:translateX(36px); }

  #quick-note { fill:var(--muted); font-size:22px; }
  #quick-guide { fill:var(--muted); font-size:24px; }
  #quick-confirm { color:#774614; }
  #quick-confirm rect { fill:#fff0d7; }
  #quick-confirm text { fill:currentColor; font-size:24px; font-weight:600; }
  .dark #quick-confirm { color:#ffe1b4; }
  .dark #quick-confirm rect { fill:#503b29; }
</style>
<svg viewBox="0 0 800 716" role="img" aria-label="Ayanoo九键输入法">
  <defs>
    <linearGradient id="field-tone" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="var(--field-top)"/><stop offset="1" stop-color="var(--field-bottom)"/>
    </linearGradient>
  </defs>
  <g id="page">
  <g id="typing">
  ${wheel(204,'entry')}${wheel(596,'choices')}
  <g id="editor">
    <rect id="field" x="8" width="784" y="10" height="100" rx="28" class="frost"/>
    <text id="draft" x="${DRAFT_ORIGIN + DRAFT_GAP / 2}" y="59"></text>
    <text id="language" y="59" style="display:none">En</text>
    <rect id="caret" x="${DRAFT_ORIGIN}" y="38" width="3.5" height="44" rx="1.75" transform="translate(-1.75 0)"/>
    <rect id="hold" x="40" y="100" height="5" rx="2.5" width="0"/>
  </g>
  <g id="strip" transform="translate(0 52)" aria-label="候选词">
    <rect class="frost" x="8" y="116" width="784" height="84" rx="23"/>
    <path id="prev" d="M45 145l-12 12 12 12"/>
    <path id="next" d="M755 145l12 12-12 12"/>
    ${Array.from({length:8}, () => `<g class="option"><rect class="hit"/><text></text></g>`).join('')}
  </g>
  <g id="preedit">
    <rect id="preedit-bg" class="frost" y="120" height="55" rx="19"/>
    <rect id="word-mark" y="128" height="40" rx="12"/>
    <text id="composition" x="400" y="146"></text>
    <text id="dictation" x="400" y="146"></text>
  </g>
  <g id="status">
    <rect class="frost" y="129" height="56" rx="21"/>
    <text id="hint" x="400" y="156"></text>
  </g>
  ${keyGuide()}
  <g id="layer-bubble" class="symbol-bubble" style="display:none">
    ${bubbleContent()}
  </g>
  </g>
  <g id="menu-plane">${quickSettings()}</g>
  </g>
</svg>`;

function setText(node: Node, text: string) {
  if (node.textContent !== text) node.textContent = text;
}

function fit(node: SVGTextContentElement, text: string, width: number, size: number, minimum = 18) {
  setText(node, text);
  node.removeAttribute('textLength');
  node.style.fontSize = size + 'px';
  if (!text) return;
  const length = node.getComputedTextLength();
  if (length <= width) return;
  // 轮盘和候选栏通常固定字号，只有真正缩小字号时才需要重新测量。
  const smaller = Math.max(minimum, Math.floor(size * width / length));
  if (smaller < size) {
    node.style.fontSize = smaller + 'px';
    if (node.getComputedTextLength() <= width) return;
  }
  node.setAttribute('lengthAdjust', 'spacingAndGlyphs');
  attribute(node, 'textLength', width);
}

// 不省略候选内容。按完整字素均分成行，避免拆开组合字或表情。
function lines(node: SVGTextElement, text: string, y: number, width: number, size: number, count: number, minimum = 18, step = size + 2) {
  if (count === 1) {
    node.replaceChildren();
    attribute(node, 'y', y);
    fit(node, text, width, size, minimum);
    return;
  }
  const letters = chars(text);
  node.removeAttribute('textLength');
  node.style.fontSize = size + 'px';
  const parts = Array.from({length:count}, (_, i) => {
    const span = node.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'tspan');
    attribute(span, 'x', node.getAttribute('x') ?? 0);
    attribute(span, 'y', y + (i-(count-1)/2) * step);
    span.textContent = letters.slice(Math.round(letters.length*i/count), Math.round(letters.length*(i+1)/count)).join('');
    return span;
  });
  node.replaceChildren(...parts);
  parts.forEach(span => fit(span, span.textContent ?? '', width, size, minimum));
}

function updateWheel(group: SVGGElement, vm: HudModel, entry: boolean) {
  const slots = entry ? vm.left : vm.right;
  const mode = entry ? vm.mode : vm.auxMode || 'candidates';
  const letterCount = entry && mode === 't9' ? vm.letters.length : 0;
  group.dataset['mode'] = letterCount ? 'letters' : mode;
  arrangeWheel(group, letterCount);
  const t9 = entry && mode === 't9' && !letterCount;
  const keys = mode !== 'candidates';
  group.querySelectorAll('.sector').forEach((sector, i) => {
    const label = slots[i] || '';
    const n = chars(label).length;
    const word = find<SVGTextElement>(sector, '.value');
    // 长词稍向外排，给内侧较窄的扇区留白。固定字号，避免切换高亮时文字跳动。
    const rows = keys || n <= 3 ? 1 : n <= 6 ? 2 : 3;
    const radius = rows === 3 ? 141 : rows === 2 ? 137 : 133;
    const direction = letterCount ? (i + .5) * 4 / letterCount : i;
    word.parentElement?.setAttribute('transform', `translate(${polar(radius, direction)})`);
    sector.classList.toggle('empty', !label);
    if (keys) {
      word.replaceChildren();
      const toggle = t9 && label === '1';
      const punctuation = isSymbols(mode);
      word.classList.toggle('punctuation', punctuation || toggle);
      const size = mode === 'digits' || letterCount ? DIGIT_SIZE : punctuation ? (n > 2 ? 28 : 38) : LABEL_SIZE;
      const [dx,dy] = (Object.hasOwn(MARK_OFFSETS, label) ? MARK_OFFSETS[label] : undefined) ?? [0, 0];
      attribute(word, 'x', dx * size);
      attribute(word, 'y', t9 ? -10 : -1 + dy * size);
      const display = toggle ? modeKey(vm) : t9 ? LETTERS.get(label) ?? label : label.trim() ? label : '␣';
      if (punctuation && n > 3) lines(word, display, -1, 80, size, n > 6 ? 3 : 2, 20, 27);
      else fit(word, display, 86, size, size);
    } else {
      word.classList.remove('punctuation');
      attribute(word, 'x', 0);
      const width = rows === 3 ? (i % 4 === 0 ? 76 : 68) : rows === 2 ? 79 : 85;
      lines(word, label, -1, width, LABEL_SIZE, rows, LABEL_SIZE, rows === 3 ? LABEL_SIZE : LABEL_SIZE+2);
    }
    const note = t9 && label === '2' ? '2 · ' + (vm.english ? '中' : '英') : label;
    fit(find<SVGTextElement>(sector, '.sub'), t9 ? note : '', 77, 20);
  });
  if (entry) {
    updateHub(group, letterCount ? '返回' : t9 ? GROUPS[5] : vm.center, t9 ? '5' : mode === 'symbols2' ? '符号 2' : '');
  } else {
    const title = keys ? '空格' : vm.prediction ? '联想' : '选词';
    const note = keys ? MODES[mode] : (vm.more || vm.page > 1) ? `第 ${vm.page} 页` : '';
    updateHub(group, title, note);
  }
}

function updateHub(group: SVGGElement, title: string, note: string) {
  const t9 = group.dataset['mode'] === 't9';
  const hub = find(group, '.hub');
  const value = find<SVGTextElement>(hub, '.value');
  attribute(value, 'y', t9 ? -10 : note ? -11 : -1);
  value.classList.toggle('return', title === '返回');
  fit(value, title, 104, LABEL_SIZE, LABEL_SIZE);
  fit(find<SVGTextElement>(hub, '.sub'), note, 94, t9 ? 20 : 23);
}

interface CandidateCell {
  cell: SVGGElement;
  label: SVGTextElement;
  word: string;
  n: number;
  width: number;
}

function updateStrip(byId: ById, vm: HudModel, showCandidateList: boolean, layoutChanged: boolean) {
  const strip = byId('strip');
  strip.setAttribute('aria-label', vm.prediction ? '联想词' : '候选词');
  const bar = !!vm.candidateBar;
  const visible = (bar || showCandidateList) && !isAux(vm) && vm.right.length && !vm.voicePhase && !vm.dictation;
  strip.style.display = visible ? '' : 'none';
  if (!visible) return;
  const cursor = vm.rightIndex ?? 0;
  const cells = strip.querySelectorAll<SVGGElement>('.option');
  const prev = byId('prev'), next = byId('next');
  prev.style.display = next.style.display = bar ? '' : 'none';
  prev.style.opacity = cursor || vm.page > 1 ? '1' : '.22';
  next.style.opacity = cursor + 1 < vm.right.length || vm.more ? '1' : '.22';

  // 单轮盘只有这一处可以选词，始终显示整页。双轮盘的显示偏好独立保留。
  if (layoutChanged) {
    const count = Math.min(cells.length,vm.right.length);
    const width = bar ? 680 : 764;
    const items: CandidateCell[] = [];
    cells.forEach((cell, i) => {
      cell.style.display = i < count ? '' : 'none';
      if (i >= count) {
        cell.removeAttribute('data-index');
        return;
      }
      cell.dataset['index'] = String(i);
      const word = vm.right[i] ?? '';
      const label = find<SVGTextElement>(cell, 'text');
      const n = chars(word).length;
      // 单轮盘两侧留给翻页箭头，680 的可用宽度仍可放下 8 个双字词。
      items.push({cell, label, word, n, width:Math.max(62, n * CANDIDATE_SIZE + 20)});
    });
    const total = (row: CandidateCell[]) => row.reduce((sum, item) => sum + item.width, 0);
    const wrap = count > 3 && total(items) > width;
    const split = Math.ceil(count / 2);
    const rows = wrap ? [items.slice(0, split), items.slice(split)] : [items];
    rows.forEach((row, r) => {
      const span = total(row);
      const extra = Math.min(56, Math.max(0, (width - span) / row.length));
      const scale = Math.min(1, width / span);
      // 两排候选各占一行。超长词单独换行时，高亮覆盖两行文字。
      const h = wrap ? 39 : span > width ? 76 : 62;
      const y = wrap ? 138 + r * 40 : 158;
      let x = 400 - (span * scale + extra * row.length) / 2;
      for (const item of row) {
        const w = item.width * scale + extra;
        const hit = find(item.cell, '.hit');
        item.cell.setAttribute('transform', `translate(${x + w / 2} ${y})`);
        attribute(hit, 'x', 3 - w / 2);
        attribute(hit, 'y', -h / 2);
        attribute(hit, 'width', w - 6);
        attribute(hit, 'height', h);
        attribute(hit, 'rx', wrap ? 10 : 16);
        const two = !wrap && item.n * CANDIDATE_SIZE > w - 16;
        lines(item.label, item.word, -1, w - 16, CANDIDATE_SIZE, two ? 2 : 1, CANDIDATE_SIZE, 37);
        x += w;
      }
    });
  }
  cells.forEach(cell => cell.classList.toggle('current', Number(cell.dataset['index']) === cursor));
}

function highlight(group: SVGGElement, index: number | null) {
  group.querySelectorAll('.sector, .hub').forEach((cell, i) => {
    cell.classList.toggle('active', i === index && !cell.classList.contains('empty'));
  });
}

function showDraft(draft: SVGTextElement, vm: HudModel, width: number) {
  const text = vm.text.replace(/[\r\n\t]/g, ' ');
  const caret = Math.min(text.length, Math.max(0, vm.caret));
  // 宿主给出 UTF-16 偏移。仅裁掉远离光标的整字。
  const before = chars(text.slice(0, caret)).slice(-36);
  const after = chars(text.slice(caret)).slice(0, 36);
  // 同样保留 count 个字时，优先从较长一侧裁掉，等长时左边多留一个。
  function place(count: number) {
    const left = Math.min(before.length, Math.max(count - after.length, Math.ceil(count / 2)));
    let prefix = before.slice(before.length - left).join('');
    let suffix = after.slice(0, count - left).join('');
    if (prefix.length < caret) prefix = '…' + prefix;
    if (suffix.length < text.length - caret) suffix += '…';
    setText(draft, prefix + suffix);
    return prefix.length;
  }
  let low = 0, high = before.length + after.length;
  let offsetChars = place(high);
  if (high && draft.getComputedTextLength() > width) {
    // 短侧刚好完整时会少一个省略号，宽度可能变小。先测这个分界，再二分。
    const edge = Math.min(before.length * 2 - 1, after.length * 2);
    while (high - low > 1) {
      const count = low < edge && edge < high ? edge : Math.floor((low + high) / 2);
      place(count);
      if (draft.getComputedTextLength() <= width) low = count;
      else high = count;
    }
    offsetChars = place(low);
  }
  const offset = offsetChars ? draft.getSubStringLength(0, offsetChars) : 0;
  // SVG 测得的字宽已经包含完整字距。正文起点右移半个字距，光标仍以原点为基准。
  return DRAFT_ORIGIN + offset;
}

function renderEditor(byId: ById, vm: HudModel) {
  const width = vm.splitGrips ? 636 : 716;
  const language = byId('language');
  language.style.display = vm.english ? '' : 'none';
  attribute(language, 'x', DRAFT_ORIGIN + width - 23);
  const x = showDraft(byId('draft'), vm, width - (vm.english ? 70 : 0));
  const caret = byId('caret');
  caret.style.display = vm.ready ? '' : 'none';
  attribute(caret, 'x', x);
}

// 拼音归输入过程所有。切换整页候选、选词、翻页都不会把候选文字写进正文。
function renderPreedit(byId: ById, vm: HudModel) {
  const transcript = vm.dictation || '';
  const spelling = transcript ? '' : vm.prediction ? '联想' : vm.composition || '';
  const group = byId('preedit'), code = byId('composition'), speech = byId('dictation');
  const strip = byId('strip'), frame = find(strip, '.frost');
  const joined = !!spelling && strip.style.display !== 'none';
  attribute(frame, 'y', joined ? 68 : 116);
  attribute(frame, 'height', joined ? 132 : 84);
  const visible = !!(transcript || spelling);
  group.style.display = visible ? '' : 'none';
  const mark = byId('word-mark');
  mark.style.display = visible ? '' : 'none';
  fit(code, spelling, 708, 31);
  fit(speech, transcript, 708, 31);
  if (!visible) return;
  const width = Math.ceil((transcript ? speech : code).getComputedTextLength()) + 30;
  const background = byId('preedit-bg');
  background.style.display = joined ? 'none' : '';
  attribute(background, 'width', width + 20);
  attribute(background, 'x', 400 - width / 2 - 10);
  attribute(mark, 'width', width);
  attribute(mark, 'x', 400 - width / 2);
}

// 换层提示占用原轮心，和选中扇区之间留出一圈空隙。
function renderLayerHint(bubble: SVGElement, vm: HudModel, hands: Hands | null | undefined) {
  const hint = vm.layerHint;
  bubble.style.display = hint && !vm.spatialHint ? '' : 'none';
  if (!hint) return;
  const left = (hint.wheel === 'entry') !== !!vm.swapSticks;
  const x = vm.candidateBar ? 400 : left ? 204 : 596;
  const hand = hands?.[left ? 'left' : 'right'];
  bubble.setAttribute('transform', hand
    ? `translate(${hand.x} ${hand.y}) scale(${hand.scale * (vm.candidateBar ? SINGLE_SCALE/.9 : 1)})`
    : vm.candidateBar ? `translate(400 ${SINGLE_Y}) scale(${SINGLE_SCALE/.9})` : `translate(${x} 438)`);
  setText(find(bubble, '.layer-name'), BUBBLE_NAMES[hint.target]);
}

function renderStatus(byId: ById, vm: HudModel, hands: Hands | null | undefined) {
  const status = byId('status');
  const hint = byId('hint');
  const idle = !vm.text && !composing(vm);
  let message = vm.layerWheel || vm.voicePhase || vm.composition || byId('strip').style.display !== 'none' ? '' : vm.feedback || '';
  if (!message && idle && vm.swapSticks && !vm.voicePhase) {
    if (vm.rightDeclared === false) message = '未加载右摇杆推幅，请从托盘退出并重开 FoxPanel';
    else if (vm.rightDeclared && !vm.rightAnalog) message = '右摇杆推幅未绑定，可短按左扳机输入 5';
  }
  // 单轮时左下角空出，复制反馈不遮挡拼音和两排提示。
  if (vm.copyNote) message = vm.copyNote;
  const sideNote = vm.copyNote && composing(vm) && !hands && vm.candidateBar;
  status.setAttribute('transform', vm.copyNote && composing(vm)
    ? hands ? 'translate(0 130)' : sideNote ? 'translate(-290 475)' : 'translate(-196 516)' : '');
  status.style.display = message ? '' : 'none';
  fit(hint, message.replace(/\s+/g, ' '), sideNote ? 152 : 708, 26);
  if (!message) return;
  const width = hint.getComputedTextLength() + 48;
  const bg = find(status, 'rect');
  attribute(bg, 'x', 400 - width / 2);
  attribute(bg, 'width', width);
}

// 自动配色只在未选色或色值无效时生效，显式选择的预设色始终保留。
function palette(style: CSSStyleDeclaration, value: unknown, dark: boolean) {
  const input = typeof value === 'string' ? value.trim() : '';
  const fallback = dark ? '#bdd3e4' : '#383838';
  const auto = !/^#[\da-f]{6}$/i.test(input);
  const hex = auto ? fallback : input.toLowerCase();
  const channel = (offset: number) => {
    const v = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  };
  const light = .2126 * channel(1) + .7152 * channel(3) + .0722 * channel(5);
  style.setProperty('--pick', hex);
  style.setProperty('--pick-text', auto && dark ? '#222' : light > .179 ? '#000' : '#fff');
  // 跟随主题时，候选栏有独立的蓝色高亮。手选高亮仍同步到轮盘和候选栏。
  style.setProperty('--candidate', auto ? (dark ? '#9bccff' : '#0d7aff') : hex);
  style.setProperty('--candidate-text', auto && dark ? '#102641' : 'var(--pick-text)');
  // 深色轮盘改用中灰后，手选深色与盘面接近时才添加细分界线。
  const lowContrast = dark ? light < .32 : light > .65;
  style.setProperty('--pick-edge', lowContrast ? (dark ? 'rgba(255,255,255,.65)' : 'rgba(0,0,0,.48)') : 'none');
  style.setProperty('--pending', lowContrast ? fallback : hex);
}

// SteamVR 通过 UV 选择目标层，按住时只改变空间位置。
export function mountBubbleSheet(root: HTMLElement, color?: string) {
  const node = root.ownerDocument.createElement('div');
  node.style.cssText = `position:fixed;left:0;top:0;width:${BUBBLE_SIZE}px;height:${BUBBLE_SIZE * BUBBLE_TARGETS.length}px;overflow:hidden;pointer-events:none`;
  const scope = node.attachShadow({mode:'open'});
  scope.innerHTML = `<style>
    svg { display:block; width:100%; height:100%; }
    text { font-family:${FONT}; font-weight:500; dominant-baseline:central; text-anchor:middle; }
    ${BUBBLE_STYLE}
  </style>
  <svg viewBox="-56 -56 112 ${112 * BUBBLE_TARGETS.length}" xmlns="http://www.w3.org/2000/svg">
    ${BUBBLE_TARGETS.map((target, i) =>
      `<g class="symbol-bubble" transform="translate(0 ${112 * i})">${bubbleContent(BUBBLE_NAMES[target])}</g>`).join('')}
  </svg>`;
  root.append(node);
  let current: boolean | undefined;
  function theme(dark: boolean) {
    if (current === dark) return;
    current = dark;
    palette(node.style,color,dark);
  }
  theme(false);
  return {theme, dispose() { node.remove(); }};
}

export function mountHud(root: HTMLElement, { layout, opacity = .94, highlight: initialColor, showKeyGuide = true, showCandidateList = true, overlayOnly = false }: HudOptions = {}) {
  const container = root.ownerDocument.createElement('div');
  container.style.cssText = 'width:100%;height:100%;min-width:0;min-height:0;pointer-events:none';
  container.style.setProperty('--opacity', String(opacity));
  let dark = false, color: string | undefined;
  function setHighlight(value: string | undefined) {
    color = value;
    palette(container.style, color, dark);
  }
  setHighlight(initialColor);
  const scope = container.attachShadow({ mode: 'open' });
  scope.innerHTML = TEMPLATE;
  root.append(container);
  const byId = bindIds(scope);
  const svg = find(scope, 'svg');
  if (overlayOnly) byId('typing').style.display = 'none';
  const mic = byId('voice-key');
  function setKeyGuide(visible: boolean) {
    svg.classList.toggle('minimal', !visible);
  }
  setKeyGuide(showKeyGuide);
  const left = find<SVGGElement>(scope, '.wheel.entry');
  const right = find<SVGGElement>(scope, '.wheel.choices');
  const guides = [...scope.querySelectorAll<SVGGElement>('.key-guide [data-hand]')];
  if (layout) {
    // VR 按键松开时直接撤掉灰底，避免淡出动画反复提交整张纹理。
    svg.classList.add('vr');
    svg.setAttribute('viewBox', `0 0 ${layout.pageWidth} ${layout.pageHeight}`);
    byId('page').setAttribute('transform',`translate(${layout.left} ${layout.top}) scale(${layout.scale})`);
    byId('menu-plane').setAttribute('transform',`translate(${((layout.menuLeft ?? layout.left)-layout.left)/layout.scale} ${(layout.menuTop-layout.top)/layout.scale})`);
  }
  const leftTimer = find(left, '.layer-timer');
  const rightTimer = find(right, '.layer-timer');
  const cache = new Map<string, unknown[]>();
  function changed(key: string, ...values: unknown[]) {
    const previous = cache.get(key);
    if (previous && previous.length === values.length && values.every((v, i) => v === previous[i])) return false;
    cache.set(key, values);
    return true;
  }
  let current: HudModel | MenuModel | undefined;
  function setCandidateList(show: boolean) {
    if (showCandidateList === show) return;
    showCandidateList = show;
    if (current) render(current);
  }
  function render(vm: HudModel | MenuModel) {
    current = vm;
    if (dark !== !!vm.dark) {
      dark = !!vm.dark;
      svg.classList.toggle('dark', dark);
      palette(container.style, color, dark);
    }
    const quick = vm.quick;
    if (changed('menu', quick != null, vm.spatialMenu)) {
      byId('typing').classList.toggle('dimmed', quick != null);
      byId('quick').style.display = quick != null && !vm.spatialMenu ? '' : 'none';
    }
    if (quick != null && !vm.spatialMenu) {
      if (changed('quick', quick.index, quick.close, quick.showTyping, quick.autoSend, dark, quick.showKeyGuide, quick.candidateBar, quick.performanceMode, quick.confirm, quick.note, vm.swapButtons)) {
        renderQuick(byId, dark, quick, vm.swapButtons);
      }
    }
    if (overlayOnly || !('mode' in vm)) return;
    const hands = vm.candidateBar ? layout?.singleHands : layout?.hands;
    if (changed('voice', vm.voicePhase)) mic.dataset['phase'] = vm.voicePhase || '';
    if (changed('bubble', vm.spatialHint, vm.layerHint?.wheel, vm.layerHint?.slot, vm.layerHint?.target, vm.swapSticks, vm.candidateBar)) {
      left.classList.toggle('changing-layer', vm.layerHint?.wheel === 'entry');
      right.classList.toggle('changing-layer', vm.layerHint?.wheel === 'choices');
      renderLayerHint(byId('layer-bubble'), vm, hands);
    }
    if (changed('guide', vm.copyNote, vm.swapButtons, vm.mode, vm.letters, vm.candidateBar, vm.instantSend, vm.splitGrips,
      vm.auxMode, composing(vm), vm.prediction)) guideLabels(scope,vm);
    const held = quick ? [] : vm.heldKeys ?? [];
    if (changed('held', ...held)) {
      scope.querySelectorAll<SVGGElement>('.key-guide [data-key]').forEach(node => {
        node.classList.toggle('pressed', held.includes(node.dataset['key'] ?? ''));
      });
    }
    const entryChanged = changed('entry', vm.mode, vm.center, vm.english, vm.letters, modeKey(vm), ...vm.left);
    const choicesChanged = changed('choices', vm.auxMode, vm.page, vm.more, vm.candidateBar, vm.splitGrips, vm.prediction, ...vm.right);
    if (changed('swap', vm.swapSticks, vm.candidateBar)) {
      const single = !!vm.candidateBar;
      const entry = vm.swapSticks ? 'right' : 'left';
      const origin = (side: Hand) => {
        const hand = hands?.[side];
        if (hand) return `translate(${hand.x} ${hand.y}) scale(${hand.scale})`;
        return single ? `translate(400 ${SINGLE_Y})` : `translate(${side === 'left' ? 204 : 596} 438)`;
      };
      left.setAttribute('transform',origin(entry)+` scale(${single ? SINGLE_SCALE : .9})`);
      right.setAttribute('transform',origin(vm.swapSticks ? 'left' : 'right')+' scale(.9)');
      right.style.display = single ? 'none' : '';
      // 两排各自处理按键反馈。合并时第一排的底板延伸到第二排，只绘制一次磨砂和描边。
      find(scope, '.key-guide').classList.toggle('stacked',single);
      guides.forEach((guide,i) => {
        const anchor = origin(single ? entry : guide.dataset['hand'] === 'left' ? 'left' : 'right');
        guide.setAttribute('transform',anchor+` translate(0 ${single ? rowDrop(i) : GUIDE_DROP})`);
        if (i === 0) {
          const back = find(guide, '.frost');
          attribute(back, 'y', single ? -26 : -28);
          attribute(back, 'height', single ? ROW_STEP+52 : 56);
        }
      });
    }
    if (hands && changed('tracking', vm.handMask, vm.swapSticks, vm.candidateBar, vm.layerHint?.wheel)) {
      const mask = vm.handMask ?? 3;
      const lost = (slot: number) => !(mask & (1 << slot));
      const entry = vm.swapSticks ? 1 : 0;
      left.classList.toggle('hand-lost', lost(entry));
      right.classList.toggle('hand-lost', lost(1-entry));
      guides.forEach((node,i) => node.classList.toggle('hand-lost', lost(vm.candidateBar ? entry : i)));
      byId('layer-bubble').classList.toggle('hand-lost', lost(vm.layerHint?.wheel === 'entry' ? entry : 1-entry));
    }
    if (entryChanged) updateWheel(left, vm, true);
    if (changed('innerPending', vm.innerPending)) {
      find(left, '.hub').classList.toggle('pending', !!vm.innerPending);
    }
    const t9 = vm.mode === 't9';
    const index = vm.leftIndex ?? (t9 && !vm.copyNote && held.includes('left-trigger') ? 8 : null);
    if (changed('leftIndex', index) || entryChanged) highlight(left, index);
    if (choicesChanged && !vm.candidateBar) updateWheel(right, vm, false);
    const listChanged = changed('strip', showCandidateList, vm.voicePhase, !!vm.dictation);
    if (changed('rightIndex', vm.rightIndex) || choicesChanged || listChanged) {
      if (!vm.candidateBar) highlight(right, vm.rightIndex);
      updateStrip(byId, vm, showCandidateList, choicesChanged || listChanged);
    }
    if (changed('editor', vm.text, vm.caret, vm.ready, vm.splitGrips, vm.english)) renderEditor(byId, vm);
    if (changed('preedit', vm.composition, vm.dictation, vm.prediction, byId('strip').style.display)) renderPreedit(byId, vm);
    if (changed('status', vm.layerWheel, vm.copyNote, vm.feedback, vm.voicePhase, !!vm.text, composing(vm), vm.swapSticks,
      vm.rightDeclared, vm.rightAnalog) || choicesChanged || listChanged) renderStatus(byId, vm, hands);
    if (changed('progress', vm.progress, vm.layerWheel)) {
      const p = Math.max(0, Math.min(1,vm.progress));
      attribute(byId('hold'), 'width', vm.layerWheel ? 0 : p * 720);
      attribute(leftTimer, 'stroke-dashoffset', vm.layerWheel === 'entry' ? 100*(1-p) : 100);
      attribute(rightTimer, 'stroke-dashoffset', vm.layerWheel === 'choices' ? 100*(1-p) : 100);
    }
  }
  return { render, setHighlight, setKeyGuide, setCandidateList, dispose() { container.remove(); cache.clear(); } };
}
