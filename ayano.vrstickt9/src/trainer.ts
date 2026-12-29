import { mountHud } from './hud.ts';
import { createInput, entryAngle, entrySlot } from './input.ts';
import type { AssistClient } from './adapter.ts';
import type { AuxMode, Hand, HudModel, InputAction, InputFlow, InputMode, SettingKey, VoiceCommand } from './input.ts';
import { systemClock } from './clock.ts';

export interface TrainerOptions {
  assist?: AssistClient | undefined;
  quickButton?: HTMLButtonElement | null;
  onLanguage?(english: boolean): void;
  onQuick?(open: boolean): void;
  onTheme?(dark: boolean): void;
  onKeyGuide?(show: boolean): void;
  onCandidateBar?(single: boolean): void;
}

export type Trainer = ReturnType<typeof mountTrainer>;

interface Wheel {
  hand: Hand;
  area: HTMLSpanElement;
  guide: SVGElement;
  role: 'entry' | 'choices';
  home: number;
  cx: number;
  cy: number;
  dx: number;
  dy: number;
  shift: string;
}

type QuickTarget = 'close' | number;
type BarTarget = { index: number; word: string; step?: never } | { step: 1 | -1; index?: never; word?: never };
type Gesture =
  | { hand: Hand; cx: number; cy: number; slot: number | null }
  | { hand: Hand; moving: Wheel; anchorX: number; anchorY: number }
  | { key: string }
  | { quick: QuickTarget }
  | { target: BarTarget };

function required<T>(node: T | null | undefined, selector: string): T {
  if (!node) throw new Error('练习页缺少元素 ' + selector);
  return node;
}

function element<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  return required(root.querySelector<T>(selector), selector);
}


// 独立预览只使用示例词，所有输入都留在页面内。
const EXAMPLES: Record<string, string> = {
  2: '啊 吧 按 帮 白 把 本 别 才 从', 3: '的 额 得 对 等 多 发 分 打 非',
  4: '和 好 给 还 高 过 个 会 很 改', 5: '了 来 就 看 啦 可 快 见 了结 蓝',
  6: '你 那 吗 呢 能 没 哪 年 每 拿 明', 7: '是 人 去 说 让 上 谁 请 起',
  8: '我 他 她 听 玩 太 头 同 图', 9: '在 有 这 也 要 谢 再 怎么 找 已',
  64: '你 米 迷 拟 密 泥 逆 妮 你们 你好', 426: '好 号 浩 毫 豪 好的',
  64426: '你好 妳好 米高 你敢 你搞', 6442652: '你好啦', 64636: '你们', 96636: '我们',
  943: '写 些 谢 鞋 解 协 斜 歇', 943943: '这些 谢谢 写着 写写 歇歇',
  924: '在 再 载 仔', 9245426: '再见 外交 在建 外教 再叫', 92462: '在哪 在那 在马 再拿 在吗',
  634482694: '没关系 美观 内环 没关 内观', 624: '买 卖 麦', 96: '我 喔 窝',
  744: '是 时 事 十 试 诗 市 师 石 使 识 室', 744543: '世界',
  746854: '手机', 5468426: '今天', 64648426: '明天', 526: '看 蓝 懒',
  9474: '一起', 9664: '用', 234: '北', 8664: '通', 42633: '好的',
  5265426: '看见', 24: '爱 哎 矮', 88: '图 吐', 42: '哈',
  9426: '小 笑 校 站 线', 52: '啦 拉', 884: '推', 8843664: '推动',
  336496: '等我', 3364: '等 登 邓 灯 凳', 32524: '打开', 34843: '地铁', 3754: '耳机'
};

// 完整示例展示可读拼音。退格和拼接仍按原始数字编码处理。
const PINYIN: Record<string, string> = {
  64:'ni', 426:'hao', 64426:'ni hao', 6442652:'ni hao la', 64636:'ni men', 96636:'wo men',
  943:'xie', 943943:'xie xie', 924:'zai', 9245426:'zai jian', 92462:'zai ma',
  634482694:'mei guan xi', 744543:'shi jie', 746854:'shou ji', 5468426:'jin tian',
  64648426:'ming tian', 8843664:'tui dong',
  336496:'deng wo', 3364:'deng', 32524:'da kai', 34843:'di tie', 3754:'er ji'
};

function sampleCandidates(digits: string) {
  if (!digits) return [];
  const words = new Set((EXAMPLES[digits] || '').split(' ').filter(Boolean));
  for (const [code, list] of Object.entries(EXAMPLES)) {
    if (!code.startsWith(digits)) continue;
    const first = list.split(' ', 1)[0];
    if (first) words.add(first);
  }
  return [...words].map((text, index) => ({ index, text }));
}

const DEFAULT_SYMBOLS = [
  ['，','。','？','！','、','…','~','：'],
  ['"','_','(',')','>_<','^_^','.','——']
];
const DIRECTIONS = ['↑','↗','→','↘','↓','↙','←','↖'];
const SYMBOL_FIELDS = DEFAULT_SYMBOLS.map((row,i) => `
  <fieldset>
    <legend>第${i ? '二' : '一'}层</legend>
    <div class="symbol-grid">${row.map((_,j) => `
      <label>${DIRECTIONS[j]}<input type="text" data-layer="${i+1}" data-slot="${j}"
        aria-label="第${i ? '二' : '一'}层 ${DIRECTIONS[j]}" autocomplete="off" spellcheck="false"></label>`).join('')}
    </div>
  </fieldset>`).join('');

const VIEW = `
<style>
  :host { display:block; min-height:0; height:100%; }
  * { box-sizing:border-box }
  main {
    height:100%; min-height:0; overflow:auto; color:var(--ink); outline:none;
    font:14px/1.55 "Segoe UI Variable Text","Microsoft YaHei UI",sans-serif;
    scrollbar-width:thin; scrollbar-color:#888 transparent;
  }
  .wrap {max-width:1280px;margin:auto;padding:0 4vw 16px;display:grid;grid-template-columns:minmax(0,1fr) 348px;gap:clamp(18px,2.8vw,42px)}
  .stage,.practice {border:0;border-top:1px solid var(--line)}
  .stage {background:var(--stage);align-self:start}
  .line,.meta,.lesson,.legend { display:flex;align-items:center;gap:12px }
  .line,.lesson { justify-content:space-between;padding:13px 22px }
  .meta,.legend {font-size:16px; font-weight:650}
  .meta span,.legend span,.note {color:var(--muted);font-weight:450;font-size:13px}
  .lesson {border-top:1px solid var(--line);min-height:47px}
  .lesson code { color:var(--ink);font:650 1em "Cascadia Mono",Consolas,monospace }
  .hud {width:min(96%,74vh);aspect-ratio:800/716;margin:0 auto 1%;position:relative;touch-action:none;user-select:none}
  .wheel-hit {position:absolute;width:44.75%;aspect-ratio:1;border-radius:50%;transform:translate(-50%,-50%);cursor:pointer}
  .scene.follow .wheel-hit {cursor:grab}
  .scene.follow .wheel-hit::after {content:"";position:absolute;inset:8%;border-radius:50%;cursor:pointer}
  .scene .hud.moving,.scene .hud.moving .wheel-hit,.scene .hud.moving .wheel-hit::after {cursor:grabbing}
  .quick .wheel-hit,.quick .note,.move-help {display:none}
  .quick .hand button:disabled,.quick .practice > :is(.simulation,#symbol-guide,.send-option,#symbol-editor,#copy-result) {display:none}
  .quick .hand {align-content:start}
  .practice {padding:16px 0 20px}
  .legend {flex-wrap:wrap;gap:4px}
  .keys,.hand {display:grid;gap:8px}
  .keys {grid-template-columns:repeat(2,minmax(0,1fr));margin-top:16px}
  .keys [data-key="mode"] {grid-column:1/-1}
  .simulation,.help {color:var(--muted);font-size:13px;margin:10px 0 0}
  #copy-result {display:block;max-height:7em;overflow:auto;margin:10px 0 0;padding:8px 10px;
    border-left:3px solid var(--accent);background:var(--tint);color:var(--ink);white-space:pre-wrap;overflow-wrap:anywhere}
  #copy-result[hidden],.keys button[hidden] {display:none}
  #symbol-editor {margin-top:14px;padding-top:10px;border-top:1px solid var(--line)}
  #symbol-editor summary {font-weight:600;cursor:pointer}
  #symbol-editor summary span {float:right;color:var(--muted);font-size:13px;font-weight:400}
  #symbol-editor fieldset {margin:10px 0 0;padding:0;min-width:0;border:0}
  #symbol-editor legend {margin-bottom:4px;font-size:13px;font-weight:600}
  .symbol-grid {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
  .symbol-grid label {display:flex;align-items:center;gap:3px;color:var(--muted)}
  .symbol-grid input {width:100%;min-width:0;border:1px solid var(--line);border-radius:7px;
    padding:5px 3px;background:var(--key);text-align:center;color:var(--ink);font:inherit;font-size:16px}
  .symbol-grid input:focus-visible {outline:2px solid var(--accent);outline-offset:1px}
  #restore-symbols {margin-top:9px;padding:4px 10px;font-size:13px}
  .send-option {display:flex;align-items:center;gap:8px;margin-top:15px;font-size:14px;cursor:pointer}
  .send-option input {margin:0;width:16px;height:16px;accent-color:var(--accent)}
  .hand {padding-bottom:8px;border-bottom:1px solid var(--line)}
  .hand h3 {display:flex;align-items:center;justify-content:space-between;margin:0 1px;font-size:14px}
  .hand h3 span {font-size:13px;font-weight:450;color:var(--muted)}
  button {color:inherit;font:inherit;cursor:pointer;background:var(--key);border:1px solid var(--line);border-radius:10px}
  button:focus-visible {outline:2px solid var(--accent);outline-offset:2px}
  button:not(:disabled):hover {border-color:var(--accent);background:var(--hover)}
  .reset {padding:6px 13px;font-size:13px;border-radius:8px}
  .keys button {display:flex;align-items:center;gap:10px;padding:10px 12px;text-align:left;user-select:none;touch-action:none}
  .keys button:disabled {cursor:default;opacity:.55}
  .keys button.held {background:var(--tint);border-color:var(--accent)}
  kbd {display:inline-grid;place-items:center;min-width:30px;min-height:28px;padding:2px 8px;font:inherit;font-size:13px;font-weight:650;color:var(--keytext);border-radius:5px;background:var(--keycap)}

  .scene {overflow:hidden;position:relative;container-type:size}
  .scene .practice,.scene .line,.scene .note {display:none}
  .scene .stage {background:none;border:none;box-shadow:none;backdrop-filter:none}
  .scene:not(.quick) .move-help {
    display:flex;gap:8px;align-items:center;position:absolute;top:1.5%;left:50%;transform:translateX(-50%);
    font-size:13px;color:var(--ink);white-space:nowrap;user-select:none
  }
  .move-help label {display:flex;align-items:center;gap:6px;cursor:pointer;padding:3px 0}
  .move-help input {appearance:none;width:31px;height:18px;padding:3px;background:var(--switch);
    margin:0;cursor:pointer;border:0;border-radius:10px;display:grid;align-items:center}
  .move-help input::before {content:"";display:block;width:12px;height:12px;border-radius:50%;background:white}
  .move-help input:checked {background:var(--on)}
  .move-help input:checked::before {transform:translateX(13px)}
  .move-help span {border-left:1px solid var(--line);padding-left:8px}
  :not(.follow) > .wrap .move-help :is(span,button) {display:none}
  .move-help button {border:none;padding:3px 6px;border-radius:5px;background:transparent;color:var(--ink)}
  .move-help button:disabled {cursor:default;opacity:.42}
  .move-help button:not(:disabled):hover {background:var(--key)}
  .scene .hud {
    position:absolute;top:52%;left:50%;transform:translate(-50%,-50%);
    width:min(95vw,78vh,98cqh);margin:0;
    transition:width .25s ease;
  }
  .scene.follow .hud {top:56%;width:min(95vw,74vh,95cqh)}
  .scene.small .hud {width:min(74vw,61vh,92cqh)}
  .scene .lesson {display:none}
  @container (max-height: 370px) { .scene .hud {top:56%;max-width:94cqh} .move-help span {display:none} }
  @media(max-width:980px) {
    .wrap {padding-inline:2vw;grid-template-columns:minmax(0,1fr) 300px} .keys {gap:6px}
    .keys button {padding:7px;gap:6px;font-size:13px}
    .line,.lesson {padding:10px 13px;gap:7px;font-size:13px}
    .lesson {flex-wrap:wrap}
    .practice {padding:10px 0 13px}
  }
  @media(max-width:850px) {
    .wrap {display:block}
    .practice {margin-top:14px}
    .legend {gap:10px}
    .hud {width:min(99%,72vh)}
  }
  @media(max-width:720px) {
    .lesson,.meta,.legend {flex-wrap:wrap;gap:5px}
    .meta {display:block} .meta span {display:block;font-size:12px}
  }
  @media(prefers-reduced-motion:reduce) { .scene .hud {transition:none} }
  .key-pop{position:fixed;z-index:9;pointer-events:none;transform:translate(-50%,-100%);padding:6px 12px;border-radius:10px;white-space:nowrap;font-size:13px;background:#192937;color:white;box-shadow:0 4px 14px #00173024}
  .key-pop[hidden]{display:none}
</style>
<main tabindex="-1" aria-label="Ayanoo九键输入法离线练习">
  <div class="wrap">
    <section class="stage">
      <div class="line">
        <div class="meta">按键练习<span>示例词库，内容不会发送</span></div>
        <button class="reset" type="button">重新练习</button>
      </div>
      <div class="hud" aria-label="双轮盘模式"></div>
      <div class="move-help">
        <label><input id="follow-hands" type="checkbox">轮盘跟随手柄</label>
        <span>拖动外圈模拟移动</span>
        <button type="button" disabled>复位</button>
      </div>
      <div class="lesson" aria-live="polite">
        <span id="tip">用摇杆选词，按右扳机或空格确认</span>
        <span class="note" id="chinese-note">试试 <code>64426</code> + <code>空格</code> 输入「你好」</span>
        <span class="note" id="english-note" hidden>试试 <code>2</code> + <code>6</code> 输入「A」</span>
      </div>
    </section>
    <section class="practice">
      <div class="legend">Quest 手柄<span>键盘 A / B / X / Y 对应手柄同名键</span></div>
      <div class="keys">
        <section class="hand" data-hand="left">
          <h3>左手<span id="left-stick"></span></h3>
          <button data-key="quick-up" hidden><kbd>↑</kbd><span>上一项</span></button>
          <button data-key="quick-down" hidden><kbd>↓</kbd><span>下一项</span></button>
          <button data-key="left-trigger"><kbd>扳机</kbd><span>5 · 长按复制</span></button>
          <button data-key="left-low"><kbd>X</kbd><span>左移</span></button>
          <button data-key="left-high"><kbd>Y</kbd><span>右移</span></button>
          <button data-key="left-grip"><kbd>握把</kbd><span>按住说话</span></button>
        </section>
        <section class="hand" data-hand="right">
          <h3>右手<span id="right-stick"></span></h3>
          <button data-key="right-trigger"><kbd>扳机</kbd><span>空格</span></button>
          <button data-key="right-low"><kbd>A</kbd><span>退格</span></button>
          <button data-key="right-high"><kbd>B</kbd><span>取消</span></button>
          <button data-key="right-grip"><kbd>握把</kbd><span>模拟发送</span></button>
        </section>
        <button data-key="mode"><kbd>↖ 1</kbd><span>短按切换符号或数字 · 长按打开数字盘</span></button>
      </div>
      <output id="copy-result" aria-live="polite" hidden></output>
      <p class="help" id="quick-help"></p>
      <p class="help simulation">按住左扳机 0.65 秒可模拟复制全文，不会改动剪贴板。</p>
      <p class="help" id="symbol-guide">长按 ABC 切换中英文，长按 1 打开数字盘。按住任一标点，看到气泡后松开即可换层。轮盘下方的按键图标也支持点击和长按。</p>
      <details id="symbol-editor">
        <summary>编辑两层符号<span>仅本次练习</span></summary>
        <p class="help">从正上方起顺时针排列。可输入表情或多个字符，留空使用默认符号。</p>
        ${SYMBOL_FIELDS}
        <button type="button" id="restore-symbols">恢复默认符号</button>
      </details>
      <label class="send-option"><input id="right-hold" type="checkbox" checked>握把长按发送（0.5 秒）</label>
      <p class="simulation">松开左握把插入示例文字，右握把模拟发送并清空草稿。练习不会录音或发消息。</p>
    </section>
  </div>
</main>`;

export function mountTrainer(root: HTMLElement, { assist, quickButton, onLanguage, onQuick, onTheme, onKeyGuide, onCandidateBar }: TrainerOptions = {}) {
  const frame = document.createElement('div');
  frame.style.cssText = 'height:100%;min-height:0';
  root.append(frame);
  const scope = frame.attachShadow({ mode: 'open' });
  scope.innerHTML = VIEW;
  const el = <T extends HTMLElement = HTMLElement>(selector: string) => element<T>(scope, selector);
  const main = el('main'), stage = el('.hud');
  const holdSend = el<HTMLInputElement>('#right-hold');
  const editor = el<HTMLDetailsElement>('#symbol-editor'), copyResult = el('#copy-result');
  const fields = [...editor.querySelectorAll('input')];
  fields.forEach((field,i) => {
    field.defaultValue = field.placeholder = DEFAULT_SYMBOLS[Math.floor(i/8)]?.[i%8] ?? '';
  });
  let symbolRows = DEFAULT_SYMBOLS.map(row=>[...row]);
  const segmenter = new Intl.Segmenter('zh', {granularity:'grapheme'});
  const hud = mountHud(stage);
  const display = required(stage.firstElementChild?.shadowRoot, '.hud');
  const hoverStyle = document.createElement('style');
  hoverStyle.textContent = `
    .wheel .sector.peek:not(.active) .wedge,.wheel .hub.peek:not(.active) .core {display:inline;fill:var(--pick);fill-opacity:.12;stroke:none}
    .key-guide .peek:not(.pressed) .press-mark{opacity:.65}
    #voice-key.peek .cap{fill:#899fb4;fill-opacity:.25}
    #quick-guide .peek{opacity:.58}
    .key-guide [data-key] .press-mark, #voice-key .cap {pointer-events:all;cursor:pointer}
    .key-guide [data-key] *:not(.press-mark),#voice-key .mic {pointer-events:none}
    #caret{animation:blink 1.55s ease-in-out infinite}
    @keyframes blink{0%,30%,100%{opacity:1}65%{opacity:.56}}
    @media (prefers-reduced-motion:reduce){ #caret{animation:none} }
  `;
  display.append(hoverStyle);
  const pop = document.createElement('div');
  pop.className = 'key-pop';
  pop.hidden = true;
  main.append(pop);
  const abort = new AbortController();
  function listen<K extends keyof HTMLElementEventMap>(
    node: HTMLElement, event: K, fn: (event: HTMLElementEventMap[K]) => void
  ) {
    node.addEventListener(event, fn, {signal: abort.signal});
  }
  const buttons = new Map<string, HTMLButtonElement>();
  for (const button of scope.querySelectorAll<HTMLButtonElement>('[data-key]')) {
    const key = button.dataset['key'];
    if (key) buttons.set(key, button);
  }
  const buttonOf = (key: string) => required(buttons.get(key), key);
  const held = new Map<string, string>();
  const pointers = new Map<number, Gesture>();
  const arrows = new Set<string>();
  let arrowHand: Hand = 'left';
  let flow: InputFlow, raf = 0, swapSticks = true, swapButtons = false, disposed = false;
  let candidateBar = false, current: HudModel, resumeAfterMenu = false;
  let mode: InputMode | null = null, digits = '', text = '', caret = 0;
  let candidates: ReturnType<typeof sampleCandidates> = [];
  let dark = false, showKeyGuide = true, performanceMode = false;
  const settings = { showTyping:true, autoSend:false };

  // 预览中的位移跟随实体手别。只移动盘、提示和换层气泡，正文与菜单保持原位。
  const resetHands = el<HTMLButtonElement>('.move-help button');
  const followHands = el<HTMLInputElement>('#follow-hands');
  const wheels = (['left', 'right'] as const).map((hand, i): Wheel => {
    const area = document.createElement('span');
    area.className = 'wheel-hit';
    area.setAttribute('aria-hidden','true');
    stage.append(area);
    const home = i ? 596 : 204;
    return {hand, area, home, cx: home, cy: 438, dx: 0, dy: 0, shift: '', role: i ? 'entry' : 'choices',
      guide:element<SVGElement>(display, '.key-guide [data-hand="'+hand+'"]')};
  });
  const bubble = element<SVGElement>(display, '#layer-bubble');
  const wheelY = () => candidateBar ? 427 : 438;
  const wheelRadius = () => candidateBar ? 169 : 179.1;
  function followBubble() {
    const owner = wheels.find(w => w.role === current?.layerHint?.wheel);
    bubble.style.translate = owner?.shift || '';
  }
  function positionHands() {
    const scene = main.classList.contains('scene') && followHands.checked;
    const viewport = main.getBoundingClientRect(), rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const unit = rect.width / 800;
    element<SVGElement>(display, 'svg').style.overflow = scene ? 'visible' : '';
    const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v,max));
    const halfWidth = showKeyGuide ? 181 : wheelRadius()+2;
    const bottom = showKeyGuide ? (candidateBar ? 716 : 696) : wheelY()+wheelRadius()+2;
    for (const w of wheels) {
      w.role = (w.hand === 'right') === swapSticks ? 'entry' : 'choices';
      const hidden = candidateBar && w.role === 'choices';
      const base = candidateBar && !scene ? 400 : w.home;
      // 仅限制预览中的可拖动范围，缩放、切到按键练习时保留上次手的位置。
      const dx = !scene || hidden ? 0 : clamp(w.dx,
        (viewport.left-rect.left)/unit - base + halfWidth,
        (viewport.right-rect.left)/unit - base - halfWidth);
      const dy = !scene || hidden ? 0 : clamp(w.dy,
        (viewport.top+32-rect.top)/unit-wheelY()+wheelRadius()+1,
        (viewport.bottom-rect.top)/unit-bottom);
      w.cx = base + dx;
      w.cy = wheelY() + dy;
      w.area.hidden = hidden;
      w.area.style.width = wheelRadius()/4+'%';
      w.area.style.left = w.cx/8+'%';
      w.area.style.top = w.cy/7.16+'%';
      const offset = w.cx - (candidateBar ? 400 : w.home);
      w.shift = offset || dy ? offset+'px '+dy+'px' : '';
      element<SVGElement>(display, '.'+w.role).style.translate = w.shift;
    }
    // 单轮盘模式下，两排按键提示都跟随打字的手。
    const entry = wheels.find(w => w.role === 'entry');
    for (const w of wheels) w.guide.style.translate = candidateBar && entry ? entry.shift : w.shift;
    resetHands.disabled = wheels.every(w => !w.dx && !w.dy);
    followBubble();
  }
  const resize = new ResizeObserver(positionHands);
  resize.observe(stage);
  resize.observe(main);
  listen(followHands,'change',() => {
    cancelControls();
    main.classList.toggle('follow',followHands.checked);
    positionHands();
    main.focus({preventScroll:true});
  });
  listen(resetHands,'click',() => {
    if (current?.quick) return;
    for (const w of wheels) w.dx = w.dy = 0;
    positionHands();
    main.focus({preventScroll:true});
  });

  function displayKeyGuide(show: boolean) {
    showKeyGuide = show;
    stage.style.cursor = '';
    hud.setKeyGuide(show);
    positionHands();
    onKeyGuide?.(show);
  }
  function setSetting(key: SettingKey, value: boolean) {
    if (disposed || typeof value !== 'boolean') return false;
    // 轮盘切换由当前输入会话完成，等它发布新状态后再同步网页。
    if (key === 'candidateBar') return true;
    if (key === 'performanceMode') { performanceMode = value; return true; }
    if (key === 'dark') {
      dark = value;
      onTheme?.(dark);
    }
    else if (key === 'showKeyGuide') displayKeyGuide(value);
    else if (key === 'showTyping' || key === 'autoSend') settings[key] = value;
    else return false;
    // 练习页仅回传模拟状态，自动送出开关不会启动任何定时发送。
    update();
    return true;
  }

  function update() {
    candidates = sampleCandidates(digits);
    flow.update({
      status:'ready', lang:'trainer', pack:{layoutName:'t9-keys',schema:'t9_pinyin'},
      text, caret, composition:PINYIN[digits] ?? digits, candidates, candidatesNext:null, settings:{...settings}
    }, undefined, dark);
  }
  function insert(value: string) {
    text = text.slice(0, caret) + value + text.slice(caret);
    caret += value.length;
    digits = '';
  }
  // 光标按字素移动，避免退格只删除半个表情。
  function moveCaret(direction: 1 | -1) {
    const parts = segmenter.segment(text);
    if (direction < 0) return parts.containing(caret-1)?.index ?? 0;
    const next = parts.containing(caret);
    return next ? next.index + next.segment.length : text.length;
  }
  function copy(value: string) {
    if (disposed) return false;
    const result = '模拟复制完成';
    copyResult.textContent = result + ' · ' + value;
    copyResult.hidden = false;
    el('#tip').textContent = result + '，完整正文见按键下方';
    return result;
  }
  function voice(phase: VoiceCommand) {
    if (disposed) return false;
    if (phase === 'stop') {
      insert('语音示例');
      update();
    }
    return true;
  }
  function act(action: InputAction) {
    if (disposed) return;
    if (action.kind === 'select') {
      const word = candidates[action.index];
      if (word) insert(word.text);
    } else if (action.kind === 'text') insert(action.text);
    else if (action.kind === 'key') {
      const digit = ['KeyA','KeyD','KeyG','KeyJ','KeyM','KeyP','KeyT','KeyW'].indexOf(action.code);
      if (digit >= 0 && digits.length < 20) digits += String(digit + 2);
      if (action.code === 'Backspace') {
        if (digits) digits = digits.slice(0, -1);
        else if (caret > 0) {
          const previous = moveCaret(-1);
          text = text.slice(0, previous) + text.slice(caret);
          caret = previous;
        }
      }
      if (action.code === 'Delete') digits = '';
      if (action.code === 'ArrowLeft') caret = moveCaret(-1);
      if (action.code === 'ArrowRight') caret = moveCaret(1);
    } else if (action.kind === 'send' && text.trim()) {
      text = '';
      caret = 0;
      update();
      el('#tip').textContent = '练习完成，未发送任何消息';
      return;
    }
    update();
  }
  // A/B/X/Y 始终对应实体面键。图例与退格、Esc 则跟随功能映射。
  const opposite: Record<string, string> = {
    'left-low':'right-low', 'left-high':'right-high',
    'right-low':'left-low', 'right-high':'left-high'
  };
  const physical = (key: string) => swapButtons ? opposite[key] ?? key : key;
  const quickControl = (key: string) => key === physical('right-high') || key === 'right-low' ||
    key === 'right-trigger' || key.startsWith('quick-');
  function describeQuick(open: boolean) {
    const letter = swapButtons ? 'Y' : 'B';
    el('#quick-help').textContent = '按住 ' + letter + ' 0.6 秒打开快捷设置，再按一次关闭。用鼠标或 ↑ ↓ 选择，按 A 或空格确认。设置仅在本页生效。';
    if (!quickButton) return;
    quickButton.setAttribute('aria-expanded',String(open));
    element(quickButton, 'kbd').textContent = letter;
    element(quickButton, 'span').textContent = open ? '关闭设置' : '长按打开设置';
    quickButton.title = open ? '按 ' + letter + ' 关闭快捷设置' : '按住 ' + letter + ' 0.6 秒打开快捷设置';
    quickButton.setAttribute('aria-label',quickButton.title);
  }
  function showQuick(open: boolean) {
    main.classList.toggle('quick', open);
    el<HTMLButtonElement>('.reset').disabled = followHands.disabled = holdSend.disabled = editor.inert = open;
    stage.style.cursor = '';
    for (const [key, button] of buttons) {
      button.disabled = open && !quickControl(key);
      if (key.startsWith('quick-')) button.hidden = !open;
    }
    // 进入菜单时放弃尚未抬起的轮盘拖动和候选词点击，按键仍正常上报松开。
    arrows.clear();
    for (const [id,p] of pointers) if (!('key' in p)) pointers.delete(id);
    stage.classList.remove('moving');
    resumeAfterMenu = !open;
    if (open) centerSticks();
    describeQuick(open);
    onQuick?.(open);
  }
  function draw(vm: HudModel) {
    if (disposed) return;
    if (vm.copyNote && vm.copyNote !== current?.copyNote && vm.copyNote !== '模拟复制完成') {
      copyResult.textContent = vm.copyNote;
      copyResult.hidden = false;
      el('#tip').textContent = vm.copyNote;
    }
    const menuChanged = !!current?.quick !== !!vm.quick;
    const layoutChanged = candidateBar !== vm.candidateBar;
    if (current?.english !== vm.english) {
      el('#chinese-note').hidden = vm.english;
      el('#english-note').hidden = !vm.english;
      onLanguage?.(vm.english);
    }
    const unchanged = current?.english === vm.english && current?.letters === vm.letters && current?.feedback === vm.feedback &&
      !menuChanged && !layoutChanged && mode === vm.mode && current?.auxMode === vm.auxMode &&
      current?.composition === vm.composition && current?.text === vm.text &&
      current?.voicePhase === vm.voicePhase && current?.quick?.confirm === vm.quick?.confirm;
    const bubbleChanged = vm.layerHint?.wheel !== current?.layerHint?.wheel;
    current = vm;
    hud.render(vm);
    if (layoutChanged) {
      candidateBar = vm.candidateBar;
      stage.setAttribute('aria-label',candidateBar ? '单轮盘模式' : '双轮盘模式');
      stage.style.cursor = '';
      positionHands();
      onCandidateBar?.(candidateBar);
    } else if (bubbleChanged) followBubble();
    if (menuChanged) { peek(null); showQuick(!!vm.quick); }
    if (unchanged) return;
    mode = vm.mode;
    const tip = el('#tip');
    if (vm.quick) {
      buttonOf('mode').hidden = true;
      for (const key of ['right-low','right-trigger']) {
        element(buttonOf(key), 'span').textContent = vm.quick.confirm ? '确认开启' : '确认';
      }
      element(buttonOf(physical('right-high')), 'span').textContent = '关闭设置';
      el('#left-stick').textContent = '上下选择';
      el('#right-stick').textContent = 'A / 右扳机确认';
      tip.textContent = vm.quick.guide;
      return;
    }
    const numbers = mode === 'digits' || vm.auxMode === 'digits';
    const singleSymbols = candidateBar && (mode === 'symbols' || mode === 'symbols2');
    const names = { t9:'拼音', candidates:'选词', digits:'数字', symbols:'一层符号', symbols2:'二层符号' };
    const entry = vm.letters || (vm.english && mode === 't9' ? '英文' : names[mode]), aux = candidateBar ? '摇杆空闲' : names[vm.auxMode] + '摇杆';
    const [prev, next] = swapButtons ? ['A','B'] : ['X','Y'];
    const keys = prev + ' / ' + next;
    el('#left-stick').textContent = swapSticks ? aux : entry + '摇杆';
    el('#right-stick').textContent = swapSticks ? entry + '摇杆' : aux;
    const label = (key: string, value: string) => { element(buttonOf(physical(key)), 'span').textContent = value; };
    label('left-low', numbers ? '输入 9' : digits ? (candidateBar ? '上一个词' : '上一页') : '左移');
    label('left-high', numbers ? '输入 0' : digits ? (candidateBar ? '下一个词' : '下一页') : '右移');
    label('right-low', '退格');
    label('right-high', '取消');
    label('left-trigger', mode === 't9' && !vm.letters ? '5 · 长按复制' : '返回 · 长按复制');
    label('right-trigger', digits ? '确认选词' : singleSymbols ? '切换数字' : '空格');
    label('right-grip', vm.instantSend ? '模拟发送' : '长按发送');
    const shortMode = candidateBar || numbers ? '符号' : '数字';
    label('mode', shortMode === '数字' ? '打开数字盘' : '短按符号 · 长按数字');
    buttonOf('mode').hidden = mode !== 't9' || !!vm.letters;
    buttonOf('mode').disabled = mode !== 't9' || !!digits || !!vm.letters;
    if (vm.voicePhase === 'listening') tip.textContent = '模拟语音 · 松开左握把将示例文字插入草稿';
    else if (vm.voicePhase === 'processing') tip.textContent = '正在模拟语音识别';
    else if (vm.feedback && mode !== 'digits') tip.textContent = vm.feedback;
    else if (vm.letters) tip.textContent = '左侧大写，右侧小写。点轮心返回，也可按数字键从正上方顺时针选字母。';
    else if (digits) {
      tip.textContent = candidates.length
        ? (candidateBar ? '用 ' + keys + ' 或 ← → 逐词选择'
          : '用' + (swapSticks ? '左摇杆' : '右摇杆') + '或方向键选词，' + keys + ' 翻页') + '，按右扳机或空格确认'
        : '示例词库中没有匹配项，按 ' + (swapButtons ? 'Y' : 'B') + ' 取消';
    } else if (numbers) {
      tip.textContent = candidateBar
        ? '数字盘 · ' + prev + ' 输入 9，' + next + ' 输入 0，按左扳机返回主盘'
        : '用小键盘输入数字，按主键盘的 1 切回符号盘';
    } else if (singleSymbols) tip.textContent = '第' + entry + ' · 按右扳机打开数字盘，按左扳机返回主盘';
    else if (vm.auxMode === 'symbols2') tip.textContent = '二层符号 · 方向键输入符号，短按 1 切换数字';
    else if (vm.english) tip.textContent = '先选字母组，再选字母。长按 ABC 切回中文。';
    else if (text) tip.textContent = vm.instantSend ? '按右握把模拟发送' : '按住右握把，进度条走满后松开';
    else tip.textContent = candidateBar ? '用数字键输入拼音。短按 1 打开符号盘，长按 1 打开数字盘。'
      : '数字键输入拼音 · 方向键输入符号，按 1 切换数字';
  }
  function animate(now: number) {
    if (disposed) return;
    flow.tick(now);
    raf = requestAnimationFrame(animate);
  }
  function reset() {
    text = digits = '';
    caret = 0;
    copyResult.hidden = true;
    copyResult.textContent = '';
    start();
  }
  function start(initialMode: InputMode | null = 't9', initialAuxMode: AuxMode = 'symbols', initialEnglish = current?.english ?? false) {
    if (disposed) return;
    clearControls();
    flow?.dispose();
    cancelAnimationFrame(raf);
    mode = null; // 重新应用面键图例，即便当前轮盘没有切换。
    describeQuick(false);
    stage.style.cursor = '';
    flow = createInput({ draw, act, assist, voice, copy, setSetting, dark, symbolRows, splitGrips:true, initialMode: initialMode ?? 't9', swapSticks, swapButtons, candidateBar,
      auxiliaryPad:true, initialAuxMode: initialAuxMode === 'candidates' ? 'symbols' : initialAuxMode, showKeyGuide, performanceMode,
      initialEnglish, leftInnerPct:20, leftOuterPct:47, rightInnerPct:20, rightOuterPct:65, sendMs:500,
      instantSend:!holdSend.checked, slice:async () => ({items:[],next:null}) });
    update();
    positionHands();
    centerSticks();
    raf = requestAnimationFrame(animate);
  }

  // 模拟手柄时按住方向，松开才回中，与真机共用同一个输入流程。
  function centerSticks() {
    const now = systemClock.now();
    flow.left(0,0,now);
    if (swapSticks) flow.right(0,0,now);
    else flow.signal({kind:'tilt',slot:null});
  }
  function resumeSticks() {
    if (!resumeAfterMenu || held.size || pointers.size) return;
    resumeAfterMenu = false;
    centerSticks();
  }
  function stick(hand: Hand, slot: number | null) {
    if (hand === 'right' && !swapSticks) return flow.signal({kind:'tilt',slot});
    const axis = hand === 'right' ? flow.right : flow.left;
    if (slot === null) return axis(0,0,systemClock.now());
    const angle = !current?.quick && hand === (swapSticks ? 'right' : 'left')
      ? entryAngle(slot,current?.letters) : slot*Math.PI/4;
    axis(Math.sin(angle), Math.cos(angle), systemClock.now());
  }
  function press(key: string, down: boolean) {
    if (disposed) return;
    if (down && current?.quick && !quickControl(key)) return;
    buttons.get(key)?.classList.toggle('held', down);
    if (key === physical('right-high')) quickButton?.classList.toggle('held', down);
    if (key.startsWith('quick-')) {
      if (current?.quick) stick('left', down ? (key === 'quick-up' ? 0 : 4) : null);
      return;
    }
    if (key.startsWith('aux:')) {
      stick(swapSticks ? 'left' : 'right', down ? Number(key.slice(4)) : null);
      return;
    }
    if (key.startsWith('wheel:') || key === 'mode') {
      const slot = key === 'mode' ? 7 : Number(key.slice(6));
      stick(swapSticks ? 'right' : 'left', down ? slot : null);
      return;
    }
    const [hand, control] = key.split('-');
    flow.signal({kind:'key', hand, key:control, down});
    if (!down) resumeSticks();
  }
  function clearControls() {
    quickButton?.classList.remove('held');
    for (const b of buttons.values()) b.classList.remove('held');
    held.clear();
    pointers.clear();
    stage.classList.remove('moving');
    arrows.clear();
    resumeAfterMenu = false;
  }
  function cancelControls() {
    if (disposed || (!held.size && !pointers.size && !arrows.size)) return;
    flow.suspend();
    // 中断先取消语音输入，再释放模拟握把，避免下次按下时被当成重复事件。
    for (const pointer of pointers.values()) {
      if ('key' in pointer && pointer.key.endsWith('-grip')) press(pointer.key, false);
    }
    clearControls();
    centerSticks();
  }

  const keyboard: Record<string, string> = {
    KeyX:'left-low', KeyY:'left-high', KeyA:'right-low', KeyB:'right-high',
    Backspace:'right-low', Escape:'right-high', Space:'right-trigger'
  };
  function arrowVector() {
    const x = Number(arrows.has('ArrowRight')) - Number(arrows.has('ArrowLeft'));
    const y = Number(arrows.has('ArrowUp')) - Number(arrows.has('ArrowDown'));
    stick(arrowHand, x || y ? wheelSlot(x,y,arrowHand) : null);
  }
  function controlOf(code: string) {
    if (current?.quick) {
      if (code === 'ArrowUp' || code === 'ArrowDown') return code === 'ArrowUp' ? 'quick-up' : 'quick-down';
      if (code === 'Escape' || keyboard[code] === physical('right-high')) return physical('right-high');
      if (code === 'KeyA' || code === 'Enter' || code === 'NumpadEnter') return 'right-low';
      if (code === 'Space') return 'right-trigger';
      return null;
    }
    if (code === 'Backspace' || code === 'Escape') return physical(code === 'Backspace' ? 'right-low' : 'right-high');
    if (candidateBar && mode === 't9' && (code === 'ArrowLeft' || code === 'ArrowRight')) {
      return physical(code === 'ArrowLeft' ? 'left-low' : 'left-high');
    }
    if (keyboard[code]) return keyboard[code];
    if (!/^(Digit|Numpad)\d$/.test(code)) return null;
    const digit = code.slice(-1);
    if (current.letters) {
      const index = Number(digit) - 1;
      return index >= 0 && index < current.left.length ? 'wheel:' + index : null;
    }
    if (code.startsWith('Numpad') && current.auxMode === 'digits') {
      if (digit === '9') return physical('left-low');
      if (digit === '0') return physical('left-high');
      return 'aux:' + (Number(digit)-1);
    }
    if (mode === 'digits' && digit === '9') return physical('left-low');
    if (mode === 'digits' && digit === '0') return physical('left-high');
    if (mode === 't9' && digit === '5') return 'left-trigger';
    if (mode === 't9' && digit === '1') return buttonOf('mode').disabled ? null : 'mode';
    const slot = (mode === 't9' ? '23698741' : '12345678').indexOf(digit);
    return slot < 0 ? null : 'wheel:' + slot;
  }
  function keyEvent(ev: KeyboardEvent) {
    if (disposed || ev.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const down = ev.type === 'keydown', code = ev.code;
    if ((ev.target instanceof HTMLButtonElement || ev.target instanceof HTMLInputElement || (ev.target instanceof Element && ev.target.closest('summary'))) &&
        (code === 'Space' || code === 'Enter')) return;
    if (code.startsWith('Arrow') && !current?.quick && !held.has(code) &&
        (!candidateBar || mode !== 't9' || arrows.has(code))) {
      ev.preventDefault();
      if (ev.repeat || (!down && !arrows.has(code))) return;
      // 单轮非拼音模式下，方向键直接操控可见的符号或数字盘。
      if (down && !arrows.size) {
        const onEntry = candidateBar && mode !== 't9';
        arrowHand = onEntry === swapSticks ? 'right' : 'left';
      }
      if (down) arrows.add(code); else arrows.delete(code);
      // 斜向由两键组合。全部松开才回中，选中的候选词仍需右扳机确认。
      if (down || !arrows.size) arrowVector();
      return;
    }
    const control = down ? controlOf(code) : held.get(code);
    if (!control) return;
    ev.preventDefault();
    if (ev.repeat || (down && held.has(code))) return;
    if (down) held.set(code, control); else held.delete(code);
    press(control,down);
    if (!down) resumeSticks();
  }
  // 编辑时保留文本框的原生按键、中文输入和粘贴，不触发练习动作。
  listen(editor,'focusin',cancelControls);
  for (const type of ['keydown','keyup'] as const) listen(editor,type,event=>{
    if (event.target instanceof HTMLInputElement) event.stopPropagation();
  });
  function refreshSymbols() {
    const next = DEFAULT_SYMBOLS.map((row,i) => row.map((fallback,j) =>
      fields[i*8+j]?.value || fallback));
    if (next.every((row,i)=>row.every((symbol,j)=>symbolRows[i]?.[j] === symbol))) return;
    symbolRows = next;
    start(mode,current.auxMode);
  }
  listen(editor,'input',event=>{ if (!(event instanceof InputEvent && event.isComposing)) refreshSymbols(); });
  listen(editor,'compositionend',refreshSymbols);
  listen(el('#restore-symbols'),'click',()=>{
    for (const field of fields) field.value = field.defaultValue;
    refreshSymbols();
    main.focus({preventScroll:true});
  });
  listen(editor,'toggle',()=>{
    if (!editor.open && editor.contains(scope.activeElement)) main.focus({preventScroll:true});
  });
  listen(main,'keydown',keyEvent);
  listen(main,'keyup',keyEvent);
  window.addEventListener('blur', cancelControls, {signal: abort.signal});
  listen(main,'focusout',event => {
    if (!(event.relatedTarget instanceof Node) || !main.contains(event.relatedTarget)) cancelControls();
  });

  function xy(ev: PointerEvent): [number, number] {
    const bounds = stage.getBoundingClientRect();
    const scale = Math.min(bounds.width/800, bounds.height/716);
    return [400+(ev.clientX - bounds.left - bounds.width/2)/scale, 358+(ev.clientY - bounds.top - bounds.height/2)/scale];
  }
  function hit(ev: PointerEvent, node: Element | null, arrow = false) {
    const rect = node?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return false;
    const pad = arrow ? rect.height * .55 : 0;
    return ev.clientX >= rect.left-pad && ev.clientX <= rect.right+pad &&
      ev.clientY >= rect.top-pad && ev.clientY <= rect.bottom+pad;
  }
  const guideKeys = [...display.querySelectorAll<SVGGElement>('.key-guide [data-hand] [data-key]')].map(node => ({
    key: required(node.dataset['key'], 'data-key'), node,
    mark: element<SVGRectElement>(node, '.press-mark'),
  }));
  const voiceCap = element<SVGRectElement>(display, '#voice-key .cap');
  const quickKeys = [...display.querySelectorAll<SVGGElement>('#quick-guide > g')];
  function guideTarget(ev: PointerEvent) {
    if (current.quick) {
      for (const [i,node] of quickKeys.entries()) {
        const rect = node.getBoundingClientRect();
        if (!rect.width || Math.abs(ev.clientX-rect.left-rect.width/2) > rect.width*.77 ||
            Math.abs(ev.clientY-rect.top-rect.height/2) > rect.height*.93) continue;
        const key = i === 0 ? (ev.clientY < rect.top+rect.height/2 ? 'quick-up' : 'quick-down')
          : i === 1 ? 'right-low' : physical('right-high');
        return {node,key,mark:node};
      }
      return;
    }
    if (current.splitGrips && hit(ev,voiceCap)) {
      return {node:required(voiceCap.parentElement,'voice'),key:'left-grip',mark:voiceCap};
    }
    if (!showKeyGuide) return;
    for (const key of guideKeys) {
      const r = key.mark.getBoundingClientRect();
      if (r.width && Math.abs(ev.clientX-r.left-r.width/2)<=r.width*.565 &&
          Math.abs(ev.clientY-r.top-r.height/2)<=r.height*.64) return key;
    }
    return;
  }
  function voiceTarget(ev: PointerEvent) {
    return current.splitGrips && hit(ev, voiceCap);
  }
  let hovered: Element | null = null;
  function peek(node: Element | null, message = '') {
    if (hovered !== node) {
      hovered?.classList.remove('peek');
      hovered = node;
      node?.classList.add('peek');
    }
    pop.hidden = !message;
    if (message && node) {
      pop.textContent = message;
      const r = node.getBoundingClientRect();
      const half = pop.offsetWidth/2+8;
      pop.style.left = Math.max(half,Math.min(innerWidth-half,r.x+r.width/2))+'px';
      pop.style.top = (r.top-8)+'px';
    }
  }
  function describeKey(key: string) {
    if (current.quick) return key === 'quick-up' ? '上一项' : key === 'quick-down' ? '下一项' :
      key === 'right-low' ? '确定' : '退出';
    if (key === physical('right-high')) return '取消 · 长按打开快捷设置';
    if (key === 'left-grip') return '按住模拟语音输入';
    if (key === 'right-grip') return current.instantSend ? '模拟发送' : '长按 0.5 秒模拟发送';
    return element(buttonOf(key),'span').textContent ?? '';
  }
  function wheelSlot(dx: number, dy: number, hand: Hand, previous: number | null = null) {
    return entrySlot(dx,dy,hand === (swapSticks ? 'right' : 'left') ? current.letters : '',previous);
  }
  function hoverWheel(ev: PointerEvent) {
    const [x,y] = xy(ev);
    for (const w of wheels) {
      if (w.area.hidden) continue;
      const dx = x-w.cx, dy = w.cy-y, radius = Math.hypot(dx,dy);
      if (radius>wheelRadius()) continue;
      const slot = wheelSlot(dx,dy,w.hand);
      const cell = radius < wheelRadius()*62/199 ? '.hub' : '.sector:nth-of-type('+(slot+1)+')';
      return display.querySelector('.'+w.role+' '+cell);
    }
    return null;
  }
  function quickTarget(ev: PointerEvent): QuickTarget | null {
    if (hit(ev,display.querySelector('#quick-close rect'))) return 'close';
    for (const row of display.querySelectorAll<SVGElement>('[data-quick-index]')) {
      if (hit(ev,row.querySelector('.quick-focus') ?? row)) return Number(row.dataset['quickIndex']);
    }
    return null;
  }
  function pickQuick(index: QuickTarget) {
    // 直接点击模拟选中并按实体 A。开启自动送出仍需二次确认。
    flow.point(index);
    if (index === 'close' ? !current.quick?.close : current.quick?.index !== index) return;
    press('right-low', true);
    press('right-low', false);
  }
  // 箭头的扩展区域只在候选栏内生效。
  function barTarget(ev: PointerEvent): BarTarget | undefined {
    if (current.auxMode !== 'candidates' || !current.right.length || voiceTarget(ev)) return;
    for (const item of display.querySelectorAll('#strip [data-index] .hit')) {
      if (!hit(ev,item)) continue;
      const index = Number(item.closest('[data-index]')?.getAttribute('data-index'));
      if (current.right[index]) return {index,word:current.right[index]};
    }
    if (!candidateBar || !hit(ev,display.querySelector('#strip .frost'))) return;
    if (hit(ev,display.getElementById('prev'),true)) return {step:-1};
    if (hit(ev,display.getElementById('next'),true)) return {step:1};
    return undefined;
  }
  function pick(target: BarTarget) {
    const hand = swapSticks ? 'left' : 'right';
    if (!candidateBar) {
      if (target.index === undefined) return;
      stick(hand,target.index);
      stick(hand,null);
      return;
    }
    const delta = target.step ?? target.index - (current.rightIndex ?? 0);
    const key = physical(delta < 0 ? 'left-low' : 'left-high');
    for (let i=0; i<Math.abs(delta); i++) {
      press(key,true);
      press(key,false);
    }
  }
  function drag(ev: PointerEvent) {
    const p = pointers.get(ev.pointerId);
    if (!p || !('hand' in p)) {
      if (p && 'key' in p) return;
      const guide = guideTarget(ev);
      if (guide) {
        stage.style.cursor = 'pointer';
        peek(guide.node,describeKey(guide.key));
      } else if (current.quick) {
        peek(null);
        const index = quickTarget(ev);
        stage.style.cursor = index != null ? 'pointer' : '';
        flow.point(index);
      } else {
        stage.style.cursor = barTarget(ev) ? 'pointer' : '';
        peek(hoverWheel(ev));
      }
      return;
    }
    const [x,y] = xy(ev);
    if ('moving' in p) {
      const w = p.moving;
      w.dx = x - p.anchorX;
      w.dy = y - p.anchorY;
      positionHands();
      return;
    }
    const dx = x - p.cx, dy = p.cy - y;
    if (Math.hypot(dx,dy) < wheelRadius()*62/199) return;
    const slot = wheelSlot(dx,dy,p.hand,p.slot);
    if (slot === p.slot) return;
    p.slot = slot;
    stick(p.hand,slot);
  }
  listen(stage,'contextmenu',ev=>ev.preventDefault());
  listen(stage,'pointerdown',ev => {
    if (ev.button !== 0) return;
    peek(null);
    const guide = guideTarget(ev);
    if (guide) {
      ev.preventDefault();
      main.focus({preventScroll:true});
      if (ev.isTrusted) stage.setPointerCapture(ev.pointerId);
      pointers.set(ev.pointerId,{key:guide.key});
      press(guide.key,true);
      return;
    }
    if (current.quick) {
      ev.preventDefault();
      main.focus({preventScroll:true});
      const index = quickTarget(ev);
      if (index == null) return;
      if (ev.isTrusted) stage.setPointerCapture(ev.pointerId);
      pointers.set(ev.pointerId,{quick:index});
      return;
    }
    const [x,y] = xy(ev);
    const target = barTarget(ev);
    const distance = (w: Wheel) => Math.hypot(x-w.cx,y-w.cy);
    const wheel = wheels.filter(w => !w.area.hidden && distance(w)<=wheelRadius())
      .sort((a,b) => distance(a)-distance(b))[0];
    if (!target && (!wheel || [...pointers.values()].some(p => 'hand' in p && p.hand === wheel.hand))) return;
    ev.preventDefault();
    main.focus({preventScroll:true});
    if (ev.isTrusted) stage.setPointerCapture(ev.pointerId);
    if (target) {
      pointers.set(ev.pointerId,{target});
      return;
    }
    if (!wheel) return;
    const {hand,cx,cy} = wheel;
    if (followHands.checked && main.classList.contains('scene') && distance(wheel) >= wheelRadius()*.84) {
      stage.classList.add('moving');
      pointers.set(ev.pointerId,{hand,moving:wheel,anchorX:x-cx+wheel.home,anchorY:y-cy+wheelY()});
      return;
    }
    const p: Gesture = {cx,cy,hand,slot:null};
    pointers.set(ev.pointerId,p);
    drag(ev);
    // 按住拼音轮心时预览 5，拖到外圈则以最终方向为准，抬手才提交。
    if (p.slot === null && hand === (swapSticks ? 'right' : 'left') && mode === 't9') {
      hud.render({...current,leftIndex:8});
    }
  });
  listen(stage,'pointermove',drag);
  listen(stage,'pointerleave',() => { peek(null); if (current.quick) flow.point(null); });
  function releasePointer(ev: PointerEvent) {
    const p = pointers.get(ev.pointerId);
    if (!p) return;
    pointers.delete(ev.pointerId);
    peek(null);
    if ('moving' in p) {
      stage.classList.toggle('moving',[...pointers.values()].some(other => 'moving' in other));
    } else if ('quick' in p) {
      if (current.quick && quickTarget(ev) === p.quick) pickQuick(p.quick);
    } else if ('target' in p) {
      const target = barTarget(ev);
      if (target && target.step === p.target.step && target.index === p.target.index && target.word === p.target.word) pick(target);
    } else if ('key' in p) press(p.key,false);
    else if (p.slot === null) {
      // 点击轮心模拟当前显示的动作。练习区的独立扳机键保持物理手别。
      const trigger = (p.hand === 'left') !== swapSticks ? 'left-trigger' : 'right-trigger';
      if (trigger === 'right-trigger' && current.auxMode === 'candidates') return;
      press(trigger,true);
      press(trigger,false);
    } else stick(p.hand,null);
    resumeSticks();
  }
  listen(main,'pointerup',releasePointer);
  listen(main,'pointercancel',cancelControls);
  function connectButton(key: string, button: HTMLButtonElement) {
    const control = () => button === quickButton ? physical('right-high') : key;
    listen(button,'pointerdown',ev => {
      if (ev.button !== 0 || button.disabled) return;
      ev.preventDefault();
      main.focus({preventScroll:true});
      if (ev.isTrusted) button.setPointerCapture(ev.pointerId);
      const active = control();
      pointers.set(ev.pointerId,{key:active});
      press(active,true);
    });
    listen(button,'click',ev => {
      if (!ev.detail) { press(control(),true); press(control(),false); }
    });
  }
  for (const [key, button] of buttons) connectButton(key,button);
  if (quickButton) {
    connectButton('right-high',quickButton);
    listen(quickButton,'pointerup',releasePointer);
    listen(quickButton,'pointercancel',cancelControls);
    // 以 Tab 聚焦顶栏按钮时，保留按住和松开的时间差。
    for (const type of ['keydown','keyup'] as const) listen(quickButton,type,event => {
      if (!['Space','Enter'].includes(event.code)) return;
      event.preventDefault();
      if (event.repeat) return;
      const down = type === 'keydown';
      if (down) held.set(event.code,physical('right-high'));
      else if (!held.delete(event.code)) return;
      press(physical('right-high'),down);
      if (!down) main.focus({preventScroll:true});
    });
    listen(quickButton,'blur',cancelControls);
  }
  listen(el('.reset'),'click',() => {
    reset();
    main.focus({preventScroll:true});
  });

  listen(holdSend,'change',() => {
    start(mode,current.auxMode);
    main.focus({preventScroll:true});
  });

  function swap() {
    swapSticks = !swapSticks;
    start(mode,current.auxMode);
    main.focus({preventScroll:true});
    return swapSticks;
  }
  function swapFaces() {
    swapButtons = !swapButtons;
    start(mode,current.auxMode);
    main.focus({preventScroll:true});
    return swapButtons;
  }
  function toggleBar() {
    if (current?.quick) return candidateBar;
    cancelControls();
    flow.setCandidateBar(!candidateBar);
    centerSticks();
    main.focus({preventScroll:true});
    return candidateBar;
  }

  reset();
  main.focus({preventScroll:true});
  return {
    setScene(scene: boolean) {
      main.classList.toggle('scene',scene);
      positionHands();
    },
    swap,
    toggleBar,
    toggleLanguage() {
      if (current.quick) return;
      cancelControls();
      flow.toggleLanguage();
      main.focus({preventScroll:true});
    },
    refreshAssist() { flow.refreshAssist(); },
    focus() { main.focus({ preventScroll: true }); },
    setHighlight: hud.setHighlight,
    setCandidateList(show: boolean) {
      stage.style.cursor = '';
      hud.setCandidateList(show);
    },
    setKeyGuide(show: boolean) {
      displayKeyGuide(show);
      flow.setKeyGuide(show);
    },
    swapButtons:swapFaces,
    dispose() {
      disposed = true;
      resize.disconnect();
      abort.abort();
      cancelAnimationFrame(raf);
      flow.dispose();
      hud.dispose();
      frame.remove();
    }
  };
}
