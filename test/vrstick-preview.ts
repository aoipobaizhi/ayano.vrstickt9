import { previewDom, required, find, menuState, hudState } from './browser-fixture.ts';
import { mountHud, mountBubbleSheet } from '../ayano.vrstickt9/src/hud.ts';
import type { HudModel } from '../ayano.vrstickt9/src/input.ts';

const graphic = (scope: ParentNode, selector: string) => find<SVGGraphicsElement>(scope, selector);
const test = async () => {
  const output = document.createElement('output');
  document.body.prepend(output);
  output.style.display = 'none';
  try {
    const check = (test: unknown, what: string) => {
      if (!test) throw Error(what);
    };
    const { scope, hud, stage, main, byId, reset } = previewDom();
    const text = (id: string) => graphic(hud, '#' + id).textContent;
    const label = (key: string) => find<HTMLElement>(scope, '[data-key="' + key + '"] span').textContent;
    const guideA = () => graphic(hud, '.key-guide [data-key="right-low"]');
    const aux = () => graphic(hud, '.choices');
    const auxMode = () => aux().dataset['mode'];
    const auxValues = () => [...aux().querySelectorAll('.sector .value')];
    const entryX = (x: number) =>
      graphic(hud, '.entry')
        .getAttribute('transform')
        ?.startsWith('translate(' + x + ' ' + (x === 400 ? 427 : 438) + ')');
    const highlighted = () => hud.querySelector('[data-index].current text')?.textContent;
    function pointer(type: string, clientX: number, clientY: number) {
      stage.dispatchEvent(
        new PointerEvent(type, { clientX, clientY, pointerId: 3, button: 0, bubbles: true })
      );
    }
    function tap(clientX: number, clientY: number) {
      pointer('pointerdown', clientX, clientY);
      pointer('pointerup', clientX, clientY);
    }
    function tapHud(x: number, y: number) {
      const rect = stage.getBoundingClientRect();
      tap(rect.left + (rect.width * x) / 800, rect.top + (rect.height * y) / 716);
    }
    check(entryX(596) && byId('bar').getAttribute('aria-pressed') === 'false', 'default dual wheels');
    check(
      byId('bar').textContent.trim() === '单轮盘模式' &&
        byId('bar').title.includes('单轮盘模式') &&
        stage.getAttribute('aria-label') === '双轮盘模式',
      'wheel mode labels'
    );
    check(
      byId('swap').textContent.trim() === '右手打字' && byId('swap').title.includes('右摇杆打字'),
      'right-hand entry label'
    );
    check(
      byId('swap').getAttribute('aria-pressed') === 'true' &&
        byId('swap-buttons').getAttribute('aria-pressed') === 'false',
      'initial swap controls'
    );
    check(
      auxMode() === 'symbols' &&
        auxValues()
          .map((n) => n.textContent)
          .join('') === '，。？！、…~：',
      'idle punctuation'
    );
    check(
      graphic(aux(), '.hub .value').textContent === '空格' &&
        graphic(aux(), '.hub .sub').textContent === '符号',
      'symbol wheel center'
    );
    for (const hand of ['left', 'right']) {
      for (const key of ['trigger', 'low', 'high', 'grip']) {
        const selector = '[data-hand="' + hand + '"] [data-key="' + hand + '-' + key + '"]';
        check(
          graphic(hud, '.key-guide ' + selector) && find<HTMLElement>(scope, '.keys ' + selector),
          'hand group ' + hand + '/' + key
        );
      }
    }
    const mode = () => graphic(hud, '.entry').dataset['mode'];
    const field = graphic(hud, '#field');
    const editor = graphic(hud, '#editor');
    const englishOn = () => graphic(hud, '#language').getBoundingClientRect().width > 0;
    const strip = graphic(hud, '#strip');
    const toggleList = byId('show-candidates');
    const forcedList = () =>
      toggleList.disabled &&
      toggleList.getAttribute('aria-pressed') === 'true' &&
      toggleList.title === '单轮盘模式，此设置项无效' &&
      +getComputedStyle(toggleList).opacity === 1;
    const listOn = () => strip.getBoundingClientRect().height > 0;
    const showAll = () => [...strip.querySelectorAll('[data-index] text')].map((t) => t.textContent);
    const caret = graphic(hud, '#caret');
    function checkSurfaces(dark: boolean) {
      check(getComputedStyle(stage).filter === 'none', 'no glow on whole HUD');
      const fields: Element[] = [field, graphic(strip, ':scope > .frost')];
      for (const node of hud.querySelectorAll('svg, svg *')) {
        const style = getComputedStyle(node);
        if (fields.includes(node)) {
          check(
            style.fill.includes('#field-tone') &&
              style.filter.includes('drop-shadow(') &&
              style.stroke !== 'none',
            'soft edge on editor and candidate backgrounds'
          );
        } else
          check(
            style.filter === 'none' && !style.fill.includes('#field-tone'),
            'unexpected glow on ' + node.tagName
          );
      }
      const panel = dark ? 'rgb(51, 51, 51)' : 'rgb(224, 225, 226)';
      const keys = dark ? 'rgb(96, 96, 96)' : 'rgb(247, 247, 248)';
      const core = dark ? 'rgb(61, 61, 61)' : 'rgb(197, 200, 203)';
      for (const [selector, tone] of [
        ['.key-guide .frost', panel],
        ['.entry > .frost', keys],
        ['.choices > .frost', keys],
        ['.entry .core', core],
        ['.choices .core', core],
        ['#quick > .frost', dark ? 'rgb(34, 34, 34)' : panel],
      ] as const) {
        const style = getComputedStyle(graphic(hud, selector));
        check(
          style.fill === tone && style.stroke === 'none',
          'neutral background without outline ' + selector + ' dark=' + dark
        );
      }
      check(
        getComputedStyle(graphic(hud, '.entry .sector .value')).fill ===
          (dark ? 'rgb(246, 246, 246)' : 'rgb(0, 0, 0)'),
        'wheel lettering follows theme'
      );
    }
    checkSurfaces(false);
    check(
      +required(field.getAttribute('height')) === 100 && +required(caret.getAttribute('x')) < 55,
      'short field, caret on left'
    );
    check(!text('draft') && !englishOn() && !editor.querySelector('#mapping,#hint,#mode'), 'empty editable line');
    check(!listOn() && toggleList.getAttribute('aria-pressed') === 'true', 'no candidates while idle');
    const top = () => graphic(hud, '.entry .sector .value');
    const sub = graphic(hud, '.entry .sector .sub');
    const fontPx = (node: Element) => parseFloat(getComputedStyle(node).fontSize);
    function size(node: Element, expected: number, name: string) {
      for (const item of [node, ...node.querySelectorAll('tspan')]) {
        const px = fontPx(item);
        check(px === expected, name + ' ' + item.textContent + ' font-size ' + px);
      }
    }
    function regular(node: Element, name: string) {
      const weight = getComputedStyle(node).fontWeight;
      check(weight === '400', name + ' ' + node.textContent + ' font-weight ' + weight);
    }
    const entryLabels = () => [...hud.querySelectorAll('.entry .sector .value')];
    const t9 = ['ABC', 'DEF', 'MNO', 'WXYZ', 'TUV', 'PQRS', 'GHI', '数字', 'JKL'];
    const t9Labels = [...entryLabels(), graphic(hud, '.entry .hub .value')];
    check(t9Labels.length === t9.length, 'all T9 labels');
    t9Labels.forEach((node, i) => {
      check(node.textContent === t9[i], 'T9 ' + i + ' ' + node.textContent);
      size(node, 28, 'T9');
    });
    regular(required(t9Labels[7]), 'T9 mode key');
    const nextMode = (label: string, where: string) => {
      check(
        required(t9Labels[7]).textContent === label &&
          required(t9Labels[7]).closest('.sector')?.querySelector('.sub')?.textContent === '1',
        where + ' mode key'
      );
      regular(required(t9Labels[7]), where);
      size(required(t9Labels[7]), 28, where);
    };
    nextMode('数字', 'symbols at opening');
    check(
      top().textContent === 'ABC' && sub.textContent === '2 · 英' && fontPx(top()) > fontPx(sub),
      'letter-first input'
    );
    const key = (code: string, type: string) =>
      main.dispatchEvent(new KeyboardEvent(type, { bubbles: true, code }));
    const press = (code: string) => {
      key(code, 'keydown');
      key(code, 'keyup');
    };
    // The real keyboard shortcuts and the hit boxes use the physical controls.
    const openQuick = async (code: string) => {
      key(code, 'keydown');
      await new Promise((resolve) => setTimeout(resolve, 685));
      key(code, 'keyup');
      check(byId('quick-key').getAttribute('aria-expanded') === 'true', code + ' opens menu');
      const background = graphic(hud, '#typing');
      const alpha = +getComputedStyle(background).opacity;
      check(
        background.getBoundingClientRect().width > 0 && alpha > 0 && alpha < 0.45,
        'keyboard dimmed behind menu'
      );
      const close = graphic(hud, '#quick-close');
      check(
        getComputedStyle(graphic(close, 'rect')).fill === 'none' &&
          getComputedStyle(graphic(close, 'path')).stroke !== 'none',
        'bare close icon'
      );
      check(byId('swap').disabled && byId('clear').disabled && byId('language').disabled, 'ordinary actions locked');
    };
    const item = (i: number) => graphic(hud, '[data-quick-index="' + i + '"]');
    const on = (i: number) => item(i).classList.contains('on');
    const chosen = (i: number) => item(i).classList.contains('selected');
    const tapRow = (i: number, x = 400) => tapHud(x, 184 + 70 * i);
    function checkMenuFrame(expanded: boolean) {
      const frame = graphic(hud, '#quick > .frost').getBoundingClientRect();
      const rect = stage.getBoundingClientRect();
      check(
        Math.abs(frame.height - ((expanded ? 640 : 584) * rect.height) / 716) < 0.2 &&
          Math.abs(frame.top + frame.height / 2 - rect.top - rect.height / 2) < 0.2,
        'centered menu frame'
      );
      const last = graphic(item(5), '.quick-focus').getBoundingClientRect();
      const guide = graphic(hud, '#quick-guide').getBoundingClientRect();
      const notice = graphic(hud, '#quick-confirm').getBoundingClientRect();
      check(last.bottom < guide.top && guide.bottom < frame.bottom, 'sixth row fits above footer');
      check(
        expanded ? notice.top > last.bottom && notice.bottom < guide.top : !notice.height,
        'confirmation and footer spacing'
      );
    }
    const quickGuide = () => graphic(hud, '#quick-guide title').textContent;
    const guideToggle = byId('key-guide-toggle');
    press('Digit6');
    press('Digit4');
    await openQuick('KeyB');
    check(
      item(4).getAttribute('aria-label') === '单轮盘模式' && !on(4),
      'fifth quick action defaults to dual wheels'
    );
    check(
      hud.querySelectorAll('.quick-row').length === 6 &&
        item(5).getAttribute('aria-label') === '性能模式' &&
        graphic(item(5), 'text').textContent === '性能模式' &&
        !on(5),
      'performance mode defaults off'
    );
    checkMenuFrame(false);
    check(
      graphic(item(1), 'text').textContent === '自动送出' &&
        item(1).getAttribute('aria-label') === '自动送出',
      'auto-send label'
    );
    check(quickGuide() === 'L摇杆  ↑↓      A 确定      B退出' && chosen(0) && on(0), 'normal quick start');
    const knob = graphic(item(0), '.switch-knob');
    const onX = knob.getBoundingClientRect().left;
    check(
      !knob.querySelector('path') && getComputedStyle(graphic(knob, 'circle')).fill === 'rgb(255, 255, 255)',
      'plain white switch'
    );
    press('KeyA');
    check(knob.getBoundingClientRect().left < onX, 'knob slides on toggle');
    check(!on(0), 'A toggles input state');
    press('ArrowDown');
    press('Space');
    check(
      chosen(1) && !on(1) && graphic(hud, '#quick-confirm').style.display !== 'none',
      'trigger asks to confirm'
    );
    checkMenuFrame(true);
    press('KeyA');
    check(on(1), 'A confirms automatic send in simulation');
    checkMenuFrame(false);
    tapRow(1, 388);
    check(!on(1), 'click off');
    tapRow(2, 477);
    check(chosen(2) && on(2) && graphic(hud, 'svg.dark'), 'click dark mode');
    check(
      byId('highlight').value === '#bdd3e4' && byId('highlight-reset').disabled,
      'default picker follows dark mode'
    );
    check(
      getComputedStyle(graphic(item(2), '.quick-focus')).fill === 'rgb(189, 211, 228)',
      'dark selection sky blue'
    );
    check(
      document.body.classList.contains('dark') && getComputedStyle(caret).fill === 'rgb(166, 203, 237)',
      'preview and caret follow dark mode'
    );
    checkSurfaces(true);
    check(on(3), 'key guide defaults on');
    tapRow(3);
    check(
      chosen(3) && !on(3) && guideToggle.getAttribute('aria-pressed') === 'false',
      'guide follows quick setting'
    );
    tapRow(5, 615);
    check(
      chosen(5) && on(5) && item(5).getAttribute('aria-checked') === 'true' && !on(4),
      'click performance switch without changing wheel mode'
    );
    press('Digit6');
    press('Backspace');
    press('KeyX');
    tapHud(657, 112);
    check(+getComputedStyle(graphic(hud, '#typing')).opacity === 1, 'close icon restores keyboard');
    check(
      !byId('clear').disabled &&
        graphic(hud, '#quick').style.display === 'none' &&
        text('composition') === 'ni',
      'menu does not edit Pinyin'
    );
    check(!guideA().getBoundingClientRect().width, 'guide hidden after menu closes');
    await openQuick('KeyB');
    check(on(5) && chosen(0), 'performance setting retained on reopen');
    press('ArrowUp');
    check(chosen(5), 'up wraps to performance mode');
    press('KeyA');
    check(!on(5) && item(5).getAttribute('aria-checked') === 'false', 'A disables performance mode');
    press('KeyB');
    check(text('composition') === 'ni', 'performance changes preserve composition');
    guideToggle.click();
    check(guideA().getBoundingClientRect().width > 0, 'external button restores guide');
    press('Space');
    check(text('draft') === '你', 'editing resumes on close');
    reset.click();
    byId('swap-buttons').click();
    await openQuick('KeyY');
    check(
      quickGuide() === 'L摇杆  ↑↓      A 确定      Y退出' && on(2) && !on(0),
      'swapped menu and persisted theme'
    );
    press('KeyA');
    check(on(0), 'A stays A');
    press('ArrowUp');
    check(chosen(5) && !on(5), 'performance mode remains off after reopening with Y');
    press('ArrowUp');
    check(chosen(4) && !on(4), 'up from performance selects single wheel setting');
    press('ArrowUp');
    check(chosen(3) && on(3), 'up from single wheel selects guide and external setting persists');
    press('ArrowUp');
    press('Space');
    check(!on(2) && !hud.querySelector('svg.dark'), 'up from guide selects theme');
    check(byId('highlight').value === '#383838', 'default picker returns to dark gray');
    check(
      !document.body.classList.contains('dark') && getComputedStyle(caret).fill === 'rgb(69, 121, 179)',
      'preview and caret return to light mode'
    );
    checkSurfaces(false);
    press('KeyY');
    check(byId('quick-key').getAttribute('aria-expanded') === 'false', 'single Y closes');
    byId('swap-buttons').click();
    reset.click();
    const visible = (node: Element) => {
      const s = getComputedStyle(node);
      return (
        s.display !== 'none' &&
        s.visibility === 'visible' &&
        +s.opacity > 0 &&
        +s.fillOpacity > 0 &&
        s.fill !== 'none'
      );
    };
    const luminance = (node: Element) => {
      const rgb = required(getComputedStyle(node).fill.match(/[\d.]+/g))
        .slice(0, 3)
        .map((v) => Number(v) / 255);
      const [r = 0, g = 0, b = 0] = rgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const wedges = [...hud.querySelectorAll('.wheel .sector path.wedge')];
    check(wedges.length === 16 && !hud.querySelector('.rim,.arc,.spot'), 'only filled sectors');
    for (const side of ['entry', 'choices']) {
      const wheel = graphic(hud, '.' + side);
      check(wheel.querySelectorAll(':scope > circle').length === 1, side + ' extra rim');
      const sectors = wheel.querySelectorAll('.sector');
      for (let i = 0; i < 8; i++) {
        const where = side + ' sector ' + i;
        const polar = (r: number, deg = 0) => {
          const a = ((45 * i + deg) * Math.PI) / 180;
          return new DOMPoint(r * Math.sin(a), -r * Math.cos(a));
        };
        const { x, y } = polar(133).matrixTransform(required(wheel.getScreenCTM()));
        pointer('pointerdown', x, y);
        const sector = required(sectors[i]),
          wedge = find<SVGPathElement>(sector, 'path.wedge');
        check(
          sector.classList.contains('active') && visible(wedge) && wedges.filter(visible).length === 1,
          where + ' active'
        );
        const local = required(wedge.getScreenCTM()).inverse().multiply(required(wheel.getScreenCTM()));
        const inside = (r: number, deg = 0) => wedge.isPointInFill(polar(r, deg).matrixTransform(local));
        check(inside(70) && inside(193) && inside(133, -20) && inside(133, 20), where + ' underfilled');
        check(!inside(55) && !inside(205) && !inside(133, -25) && !inside(133, 25), where + ' overflow');
        for (const node of sector.querySelectorAll('text')) {
          if (!node.textContent) continue;
          const a = luminance(node),
            b = luminance(wedge);
          check(
            visible(node) && (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 3,
            where + ' poor contrast ' + node.textContent
          );
        }
        pointer('pointerup', x, y);
        check(
          !wheel.querySelector('.sector.active') && ![...wheel.querySelectorAll('.wedge')].some(visible),
          where + ' release'
        );
        reset.click();
      }
    }
    const picker = byId('highlight');
    const paint = (hex: string) => {
      picker.value = hex;
      picker.dispatchEvent(new Event('input'));
    };
    const ink = (node: Element) => getComputedStyle(node).fill;
    const paintOf = (node: Element) => {
      const s = getComputedStyle(node);
      return s.fill + ' / ' + s.fillOpacity;
    };
    const transparent = (node: Element) => {
      const s = getComputedStyle(node);
      return (
        s.fill === 'none' ||
        +s.fillOpacity === 0 ||
        +s.opacity === 0 ||
        (s.fill.startsWith('rgba(') && s.fill.endsWith(', 0)'))
      );
    };
    const voiceKey = graphic(hud, '#voice-key');
    const micRect = graphic(voiceKey, '.cap');
    const micPos = () =>
      required(find<SVGSVGElement>(hud, 'svg').getCTM()).inverse().multiply(required(voiceKey.getCTM()));
    const inCorner = () => Math.abs(micPos().e - 736) < 1 && Math.abs(micPos().f - 60) < 1;
    const keysVisible = () =>
      [...hud.querySelectorAll('.key-guide [data-hand]')].every((n) => n.getBoundingClientRect().width > 0);
    check(
      keysVisible() && voiceKey.getBoundingClientRect().width > 0 && inCorner(),
      'normal guide and mic in lower right'
    );
    const voiceGrip = graphic(hud, '.key-guide [data-hand="left"] [data-key="left-grip"]');
    const micIcon = graphic(voiceGrip, '.action path');
    const micBox = micIcon.getBoundingClientRect();
    check(
      graphic(voiceGrip, '.action title').textContent === '语音' && micBox.width > 0 && micBox.height > 0,
      'left grip microphone'
    );
    const gripPoint: [number, number] = [micBox.left + micBox.width / 2, micBox.top + micBox.height / 2];
    pointer('pointerdown', ...gripPoint);
    check(
      voiceKey.dataset['phase'] === 'listening' && voiceGrip.classList.contains('pressed'),
      'voice guide press'
    );
    pointer('pointerup', ...gripPoint);
    check(!voiceGrip.classList.contains('pressed') && text('draft') === '语音示例', 'voice guide release');
    reset.click();
    guideToggle.click();
    check(
      !keysVisible() && voiceKey.getBoundingClientRect().width > 0 && inCorner(),
      'compact mic in same place'
    );
    check(!micIcon.getBoundingClientRect().width, 'hidden voice guide');
    tap(...gripPoint);
    check(!text('draft') && voiceKey.dataset['phase'] !== 'listening', 'hidden voice guide is inactive');
    const micPoint = required(voiceKey.getScreenCTM());
    check(transparent(micRect), 'idle microphone shows editor background');
    const blueMark = paintOf(graphic(hud, '#word-mark'));
    pointer('pointerdown', micPoint.e, micPoint.f);
    check(
      voiceKey.dataset['phase'] === 'listening' && visible(micRect) && paintOf(micRect) === blueMark,
      'recording matches candidate blue and opacity'
    );
    paint('#ff995c');
    check(paintOf(micRect) === blueMark, 'custom wheel highlight leaves recording blue');
    check(!visible(graphic(voiceKey, 'text')) && !text('hint'), 'no instructions while recording');
    pointer('pointerup', micPoint.e, micPoint.f);
    check(transparent(micRect) && text('draft') === '语音示例', 'microphone release in compact mode');
    pointer('pointerdown', micPoint.e, micPoint.f);
    pointer('pointercancel', micPoint.e, micPoint.f);
    check(transparent(micRect) && text('draft') === '语音示例', 'cancel microphone');
    byId('highlight-reset').click();
    guideToggle.click();
    check(keysVisible() && text('draft') === '语音示例', 'restore key guide keeps draft');
    reset.click();
    const hub = graphic(hud, '.entry .hub');
    function checkFive(root: ShadowRoot, state: string, color?: string) {
      const cell = graphic(root, '.entry .hub');
      check(cell.classList.contains('active') === !!color, state + ' active');
      for (const [selector, content] of [
        ['.value', 'JKL'],
        ['.sub', '5'],
      ] as const) {
        const node = graphic(cell, selector);
        const peer = graphic(root, '.entry .sector ' + selector);
        check(visible(node) && node.textContent === content, state + ' ' + content);
        size(node, fontPx(peer), state + ' ' + content);
        for (const axis of ['x', 'y']) {
          // SVG 文本省略坐标时，起点默认为零。
          check(
            Number(node.getAttribute(axis) ?? 0) === Number(peer.getAttribute(axis) ?? 0),
            state + ' ' + content + ' ' + axis
          );
        }
        const idleTone =
          selector === '.sub' && !root.querySelector('svg.dark') ? 'rgb(80, 80, 80)' : ink(peer);
        check(ink(node) === (color ?? idleTone), state + ' ' + content + ' color');
      }
    }
    const white = 'rgb(255, 255, 255)',
      black = 'rgb(0, 0, 0)';
    checkFive(hud, 'idle 5');
    const point = required(hub.getScreenCTM());
    pointer('pointerdown', point.e, point.f);
    checkFive(hud, 'selected 5', white);
    check(text('composition') === '', 'preview 5 before release');
    paint('#ff995c');
    check(ink(graphic(hub, '.core')) === 'rgb(255, 153, 92)', 'light highlight');
    checkFive(hud, 'light highlight 5', black);
    pointer('pointerup', point.e, point.f);
    checkFive(hud, 'center release');
    check(text('composition') === '5', 'commit 5 on release');
    reset.click();
    key('Digit6', 'keydown');
    const picked = graphic(hud, '.entry .sector.active');
    check(
      ink(graphic(picked, '.wedge')) === 'rgb(255, 153, 92)' &&
        ink(graphic(picked, '.sub')) === 'rgb(0, 0, 0)',
      'color stays after reset'
    );
    byId('highlight-reset').click();
    check(
      ink(graphic(picked, '.wedge')) === 'rgb(56, 56, 56)' &&
        ink(graphic(picked, '.value')) === 'rgb(255, 255, 255)',
      'restore default'
    );
    key('Digit6', 'keyup');
    reset.click();
    key('Digit5', 'keydown');
    checkFive(hud, 'left trigger pressed', white);
    check(graphic(hud, '.key-guide [data-key="left-trigger"].pressed'), 'physical left trigger');
    key('Digit5', 'keyup');
    checkFive(hud, 'left trigger released');
    check(text('composition') === '5', 'trigger commits 5 once');
    reset.click();
    check(guideA()?.textContent.includes('退格') && !guideA().classList.contains('pressed'), 'idle A guide');
    key('KeyA', 'keydown');
    check(guideA().classList.contains('pressed'), 'physical A highlighted while held');
    key('KeyA', 'keyup');
    check(!guideA().classList.contains('pressed'), 'physical A released');
    byId('demo').click();
    await new Promise((resolve) => setTimeout(resolve, 4070));
    check(text('draft') === '你好', 'demo ' + text('draft'));
    byId('practice').click();
    press('Backspace');
    check(text('draft') === '你', 'backspace');
    const dwell = () => new Promise((resolve) => setTimeout(resolve, 740));
    key('Digit5', 'keydown');
    await dwell();
    check(
      find<HTMLElement>(scope, '#copy-result').textContent.includes('模拟复制完成 · 你'),
      'hold left trigger copies whole draft in simulation'
    );
    key('Digit5', 'keyup');
    check(text('draft') === '你' && !text('composition'), 'long copy does not enter 5');
    reset.click();
    const fields = scope.querySelectorAll<HTMLInputElement>('#symbol-editor input');
    check(fields.length === 16, 'all sixteen symbol slots');
    check(
      [...fields]
        .slice(8)
        .map((node) => node.value)
        .join('') === '"_()>_<^_^.——',
      'second layer preserves literal punctuation'
    );
    const edit = (index: number, value: string) => {
      required(fields[index]).value = value;
      required(fields[index]).dispatchEvent(new Event('input', { bubbles: true }));
    };
    edit(0, '👨‍👩‍👦');
    edit(8, '——');
    check(required(auxValues()[0]).textContent === '👨‍👩‍👦', 'grapheme sequence stays together');
    const bubble = graphic(hud, '#layer-bubble');
    const bubbleOn = () => bubble.getBoundingClientRect().width > 0;
    key('ArrowUp', 'keydown');
    check(!bubbleOn(), 'short punctuation no bubble');
    await new Promise((resolve) => setTimeout(resolve, 320));
    const timer = graphic(aux(), '.layer-timer');
    check(
      !bubbleOn() &&
        +required(timer.getAttribute('stroke-dashoffset')) > 0 &&
        +required(timer.getAttribute('stroke-dashoffset')) < 100 &&
        +required(graphic(hud, '#hold').getAttribute('width')) === 0,
      'dwell progress around the wheel hub only'
    );
    await new Promise((resolve) => setTimeout(resolve, 420));
    check(
      bubbleOn() && bubble.textContent.includes('第二层') && auxMode() === 'symbols',
      'hold while on punctuation shows second layer bubble'
    );
    const centeredBubble = (wheel: Element) => {
      const shape = graphic(bubble, 'circle');
      check(shape && !bubble.querySelector('path,rect'), 'round hint without a box or pointer');
      const b = shape.getBoundingClientRect(),
        w = graphic(wheel, '.core').getBoundingClientRect();
      check(
        Math.abs(b.width - b.height) < 0.1 &&
          b.width < w.width &&
          Math.abs(b.left + b.right - w.left - w.right) < 1 &&
          Math.abs(b.top + b.bottom - w.top - w.bottom) < 1,
        'round hint stays inside the wheel hub'
      );
      check(getComputedStyle(graphic(wheel, '.hub')).visibility === 'hidden', 'original hub content hidden');
    };
    centeredBubble(aux());
    key('ArrowRight', 'keydown');
    check(
      !bubbleOn() && getComputedStyle(graphic(aux(), '.hub')).visibility !== 'hidden',
      'moving to adjacent symbol dismisses bubble'
    );
    key('ArrowUp', 'keyup');
    key('ArrowRight', 'keyup');
    check(text('draft') === '。' && auxMode() === 'symbols', 'cancel bubble inputs new direction once');
    key('ArrowUp', 'keydown');
    await dwell();
    key('ArrowUp', 'keyup');
    check(
      !bubbleOn() &&
        text('draft') === '。' &&
        auxMode() === 'symbols2' &&
        required(auxValues()[0]).textContent === '——',
      'switch layer without inserting previous symbol'
    );
    press('ArrowUp');
    check(text('draft') === '。——', 'custom second layer writes complete symbol');
    key('ArrowUp', 'keydown');
    await dwell();
    check(bubbleOn() && bubble.textContent.includes('第一层'), 'punctuation hold offers first layer');
    centeredBubble(aux());
    key('ArrowUp', 'keyup');
    check(auxMode() === 'symbols', 'punctuation returns to first layer');
    key('Digit1', 'keydown');
    await dwell();
    check(bubbleOn() && bubble.textContent.includes('数字'), 'mode hold announces digits');
    centeredBubble(graphic(hud, '.entry'));
    key('Digit1', 'keyup');
    check(auxMode() === 'digits' && mode() === 't9', 'mode hold opens auxiliary digits');
    press('Digit1');
    press('ArrowUp');
    check(text('draft') === '。——👨‍👩‍👦', 'custom emoji inserts in full');
    edit(0, '');
    check(required(auxValues()[0]).textContent === '，', 'empty first slot restores default');
    find<HTMLElement>(scope, '#restore-symbols').click();
    reset.click();
    const language = byId('language');
    const iconRect = (id: string) => {
      const cap = graphic(hud, '.key-guide [data-key="' + id + '"] .press-mark').getBoundingClientRect();
      check(cap.width && cap.height, 'button is visible ' + id);
      return cap;
    };
    const tapGuide = (id: string) => {
      const cap = iconRect(id);
      tap(cap.left + cap.width / 2, cap.top + cap.height / 2);
    };
    const openLetters = (digit: string, letters: string) => {
      press('Digit' + digit);
      const shown = entryLabels().filter((node) => node.getBoundingClientRect().width);
      check(
        mode() === 'letters' && shown.map((node) => node.textContent).join('') === letters,
        digit + ' displays ' + letters
      );
    };
    const tapLetter = (centerX: number, count: number, index: number) => {
      const angle = (index + 0.5) * Math.PI * 2 / count;
      tapHud(centerX + 118 * Math.sin(angle), (centerX === 400 ? 427 : 438) - 118 * Math.cos(angle));
    };
    key('Digit2', 'keydown');
    await dwell();
    check(bubbleOn() && bubble.textContent.includes('英文') && !englishOn(), 'hold ABC previews English');
    key('Digit2', 'keyup');
    check(
      englishOn() && sub.textContent === '2 · 中' && language.getAttribute('aria-pressed') === 'true' &&
        !text('composition') && byId('demo').textContent.includes('VRChat'),
      'switch on release, without inserting 2'
    );
    openLetters('2', 'abcCBA');
    tapLetter(596, 6, 5);
    openLetters('7', 'pqrsSRQP');
    tapLetter(596, 8, 1);
    check(text('draft') === 'Aq' && !text('composition'), 'dual right-hand uppercase and lowercase');
    const line = find<SVGTextElement>(hud, '#draft');
    const glyphStarts = () => [0, 1].map((i) => line.getStartPositionOfChar(i).x).join(',');
    const original = glyphStarts();
    check(getComputedStyle(line).letterSpacing === '6px', 'fixed 6 px letter spacing');
    tapGuide('left-low');
    check(
      glyphStarts() === original &&
        Math.abs(+required(caret.getAttribute('x')) - 42 - line.getSubStringLength(0, 1)) < 1,
      'X moves the caret without shifting glyphs'
    );
    tapGuide('left-high');
    check(glyphStarts() === original, 'Y restores caret position without moving text');
    tapGuide('right-trigger');
    check(text('draft') === 'Aq ', 'right trigger icon inserts space');
    tapGuide('right-low');
    check(text('draft') === 'Aq', 'A icon deletes only the space');
    tapGuide('left-trigger');
    check(mode() === 'letters' && top().textContent === 'j', 'trigger opens JKL');
    tapGuide('right-high');
    check(mode() === 't9' && text('draft') === 'Aq', 'B icon exits the letter group');
    openLetters('9', 'wxyzZYXW');
    tapHud(596, 438);
    check(mode() === 't9' && text('draft') === 'Aq', 'wheel center exits without input');
    tapGuide('left-grip');
    check(text('draft') === 'Aq语音示例', 'left grip icon inserts simulated speech once');
    const bIcon = iconRect('right-high');
    const bX = bIcon.left + bIcon.width / 2, bY = bIcon.top + bIcon.height / 2;
    pointer('pointerdown', bX, bY);
    await dwell();
    pointer('pointerup', bX, bY);
    check(language.disabled && text('draft') === 'Aq语音示例', 'holding the B icon opens quick settings');
    const exitIcon = graphic(hud, '#quick-guide > g:last-child').getBoundingClientRect();
    tap(exitIcon.left + exitIcon.width / 2, exitIcon.top + exitIcon.height / 2);
    check(!language.disabled && englishOn(), 'menu exit icon preserves language');
    const sendIcon = iconRect('right-grip');
    const sendX = sendIcon.left + sendIcon.width / 2, sendY = sendIcon.top + sendIcon.height / 2;
    pointer('pointerdown', sendX, sendY);
    await dwell();
    pointer('pointerup', sendX, sendY);
    check(!text('draft'), 'holding the send icon releases the draft');
    byId('demo').click();
    await new Promise((resolve) => setTimeout(resolve, 6750));
    check(text('draft') === 'VRChat', 'English demo ' + text('draft'));
    language.click();
    check(!englishOn() && text('draft') === 'VRChat', 'language button preserves draft');
    reset.click();
    for (const digit of '943943') press('Digit' + digit);
    check(auxMode() === 'candidates', 'composition takes over auxiliary wheel');
    key('ArrowUp', 'keydown');
    key('ArrowRight', 'keydown');
    const spellingBox = () => graphic(hud, '#composition').getBoundingClientRect();
    check(
      !text('draft') && !englishOn() && visible(caret) && text('composition') === 'xie xie',
      'draft empty, pinyin visible separately'
    );
    check(
      spellingBox().top > field.getBoundingClientRect().bottom &&
        spellingBox().bottom < graphic(strip, '.current .hit').getBoundingClientRect().top,
      'pinyin between draft and choices'
    );
    check(
      label('right-trigger') === '确认选词' &&
        graphic(hud, '[data-key="right-trigger"] .action').textContent === '确认',
      'right trigger confirms'
    );
    check(
      listOn() &&
        highlighted() === '谢谢' &&
        showAll().join('|') ===
          auxValues()
            .map((n) => n.textContent)
            .filter(Boolean)
            .join('|'),
      'list follows dual wheels'
    );
    check(
      field.getBoundingClientRect().bottom < strip.getBoundingClientRect().top,
      'separate strip below editor'
    );
    for (const color of ['#ff995c', '#245eac']) {
      paint(color);
      const chosen = graphic(hud, '.choices .active');
      const row = graphic(strip, '.current');
      check(
        paintOf(graphic(row, '.hit')) === paintOf(graphic(chosen, '.wedge')) &&
          ink(graphic(row, 'text')) === ink(graphic(chosen, '.value')),
        'strip and sector share palette ' + color
      );
    }
    byId('highlight-reset').click();
    const wheelY = aux().getBoundingClientRect().top;
    toggleList.click();
    check(
      !listOn() &&
        text('composition') === 'xie xie' &&
        spellingBox().top > field.getBoundingClientRect().bottom &&
        graphic(aux(), '.sector.active .value').textContent === '谢谢' &&
        aux().getBoundingClientRect().top === wheelY,
      'hide list without affecting gesture'
    );
    toggleList.click();
    check(listOn() && highlighted() === '谢谢', 'restore selected term');
    const mark = graphic(hud, '#word-mark');
    const marked = () => visible(mark) && mark.getBoundingClientRect().width > 0;
    check(mark && marked(), 'candidate highlight visible');
    const [red = 0, green = 0, blue = 0] = required(ink(mark).match(/[\d.]+/g)).map(Number);
    check(blue > red && blue > green, 'blue candidate highlight');
    key('ArrowRight', 'keyup');
    key('ArrowUp', 'keyup');
    check(
      !text('draft') &&
        highlighted() === '谢谢' &&
        graphic(aux(), '.sector.active .value').textContent === '谢谢',
      'releasing stick retains second word'
    );
    tapHud(204, 438);
    check(!text('draft') && highlighted() === '谢谢', 'candidate hub cannot commit');
    press('Space');
    check(
      text('draft') === '谢谢' && auxMode() === 'symbols' && !text('composition'),
      'right trigger commits selection, clears pinyin and restores punctuation'
    );
    check(!marked() && !listOn(), 'candidate mark and strip hidden after commit');
    reset.click();
    press('Digit6');
    check(showAll().length === 8 && showAll()[0] === '你', 'all eight slots on first page');
    press('KeyY');
    check(
      showAll().join('|') ===
        auxValues()
          .map((n) => n.textContent)
          .filter(Boolean)
          .join('|') && showAll()[0] === '每',
      'next page replaces all slots'
    );
    press('KeyX');
    check(showAll().length === 8 && showAll()[7] === '年', 'previous page restored');
    const last = graphic(strip, '[data-index="7"] .hit').getBoundingClientRect();
    tap(last.left + last.width / 2, last.top + last.height / 2);
    check(!text('draft') && highlighted() === '年', 'tap selects without committing in dual wheel mode');
    press('Space');
    check(text('draft') === '年' && !listOn(), 'confirm eighth slot with trigger');
    reset.click();
    key('ArrowUp', 'keydown');
    check(
      required(auxValues()[0]).closest('.sector')?.classList.contains('active'),
      'auxiliary punctuation highlighted'
    );
    key('ArrowUp', 'keyup');
    check(text('draft') === '，' && auxMode() === 'symbols', 'auxiliary punctuation on release');
    tapHud(510, 354);
    check(
      auxMode() === 'digits' && top().textContent === 'ABC' && mode() === 't9',
      'switch digits without replacing Pinyin'
    );
    check(graphic(aux(), '.hub .sub').textContent === '数字', 'digits wheel center');
    nextMode('符号', 'after pointer switch');
    tapHud(204, 320);
    press('Numpad2');
    press('Numpad9');
    press('Numpad0');
    check(text('draft') === '，1290', 'mouse and keypad in auxiliary digits');
    press('Digit6');
    press('Digit4');
    check(auxMode() === 'candidates' && text('draft') === '，1290', 'number row still composes Pinyin');
    press('ArrowUp');
    check(
      text('draft') === '，1290' &&
        !englishOn() &&
        text('composition') === 'ni' &&
        visible(caret),
      'committed text and caret only'
    );
    press('Space');
    check(text('draft') === '，1290你' && auxMode() === 'symbols', 'Pinyin from auxiliary digits');
    nextMode('数字', 'after word selection');
    reset.click();
    key('Digit1', 'keydown');
    check(required(t9Labels[7]).closest('.sector')?.classList.contains('active'), 'mode key highlighted');
    nextMode('数字', 'before release');
    regular(required(t9Labels[7]), 'selected T9 mode key');
    size(required(t9Labels[7]), 28, 'selected T9 mode key');
    key('Digit1', 'keyup');
    check(auxMode() === 'digits' && mode() === 't9', 'keyboard auxiliary switch');
    nextMode('符号', 'in digits');
    press('Digit1');
    check(auxMode() === 'symbols', 'switch back on release');
    nextMode('数字', 'back to symbols');
    press('Digit1');
    const button = (key: string) => find<HTMLElement>(scope, '[data-key="' + key + '"]').click();
    byId('swap-buttons').click();
    check(
      auxMode() === 'digits' && label('left-low') === '退格' && label('left-high') === '取消',
      'swap buttons'
    );
    check(guideA().textContent.includes('9'), 'swapped A guide in numeric mode');
    button('right-low');
    button('right-high');
    check(text('draft') === '90', 'physical A/B');
    button('left-low');
    check(text('draft') === '9', 'physical X');
    button('left-high');
    check(auxMode() === 'symbols', 'physical Y');
    nextMode('数字', 'after cancellation');
    check(guideA().textContent.includes('左移'), 'swapped A guide without candidates');
    reset.click();
    for (const digit of '644') press('Digit' + digit);
    check(guideA().textContent.includes('上页'), 'swapped A guide with candidates');
    byId('swap').click();
    check(entryX(204), 'move Pinyin to left');
    press('Digit2');
    tapHud(318, 438);
    press('ArrowUp');
    press('Space');
    check(text('draft') === '你好' && label('left-high') === '取消', 'independent swaps');
    nextMode('数字', 'reversed hands');
    byId('swap-buttons').click();
    check(label('right-low') === '退格' && text('draft') === '你好', 'restore face buttons');
    check(guideA().textContent.includes('退格'), 'restored A guide');
    const grip = (hand: string, type: string) =>
      find<HTMLElement>(
        scope,
        '.hand[data-hand="' + hand + '"] [data-key="' + hand + '-grip"]'
      ).dispatchEvent(new PointerEvent(type, { button: 0, pointerId: 4, bubbles: true }));
    const tip = () => find<HTMLElement>(scope, '#tip').textContent;
    grip('left', 'pointerdown');
    check(text('draft') === '你好' && tip().includes('松开左握把'), 'hold left grip to simulate speech');
    grip('left', 'pointerup');
    check(text('draft') === '你好语音示例', 'voice release inserts into draft only');
    await openQuick('KeyB');
    press('ArrowDown');
    press('KeyA');
    press('KeyA');
    check(on(1), 'preview active before manual send');
    press('KeyB');
    check(text('draft') === '你好语音示例', 'enabling live preview keeps draft');
    const hold = find<HTMLInputElement>(scope, '#right-hold');
    check(hold.checked && label('right-grip') === '长按发送', 'right grip defaults to hold');
    grip('right', 'pointerdown');
    check(
      text('hint').includes('按住右握把 0.5 秒') && text('draft') === '你好语音示例',
      'hold delay displayed'
    );
    await new Promise((resolve) => setTimeout(resolve, 580));
    check(text('draft') === '你好语音示例', 'hold waits for release');
    grip('right', 'pointerup');
    check(!text('draft') && tip().includes('未发送'), 'right grip release leaves draft empty');
    press('ArrowUp');
    check(hold.checked && text('draft') === '，', 'hold setting persists');
    grip('right', 'pointerdown');
    check(
      text('hint').includes('按住右握把 0.5 秒') && text('draft') === '，',
      'second hold delay displayed'
    );
    grip('right', 'pointerup');
    check(text('hint').includes('已取消发送') && text('draft') === '，', 'early release cancels in trainer');
    hold.click();
    grip('right', 'pointerdown');
    check(!text('draft') && tip().includes('未发送'), 'right grip simulates sending on press');
    grip('right', 'pointerup');
    check(!text('draft') && label('right-grip') === '模拟发送', 'switch back to immediate sending');
    byId('bar').click();
    check(entryX(400) && forcedList(), 'single wheel locks full candidate list on');
    check(
      byId('bar').title.includes('双轮盘模式') && stage.getAttribute('aria-label') === '单轮盘模式',
      'return to dual mode title'
    );
    check(
      byId('swap').title.includes('右摇杆不参与选词') &&
        find<HTMLElement>(scope, '#right-stick').textContent === '摇杆空闲',
      'left-hand entry frees right stick'
    );
    nextMode('符号', 'single wheel');
    press('Digit1');
    check(mode() === 'symbols', 'symbols');
    entryLabels().forEach((node) => regular(node, 'symbol'));
    key('Digit1', 'keydown');
    check(top().closest('.sector')?.classList.contains('active'), 'comma highlighted');
    regular(top(), 'selected symbol');
    key('Digit1', 'keyup');
    check(text('draft') === '，', 'comma');
    key('Digit1', 'keydown');
    await dwell();
    key('Digit1', 'keyup');
    check(mode() === 'digits' && text('draft') === '，', 'single wheel long 1 opens digits');
    button('left-trigger');
    press('Digit1');
    key('Digit1', 'keydown');
    await new Promise((resolve) => setTimeout(resolve, 750));
    key('Digit1', 'keyup');
    check(
      mode() === 'symbols2' && top().textContent === '"' && text('draft') === '，',
      'single wheel long punctuation opens layer two'
    );
    button('right-trigger');
    check(mode() === 'digits', 'numbers');
    check(top().textContent === '1' && !sub.textContent, 'large number keys');
    entryLabels().forEach((node) => size(node, 49, 'number'));
    press('Digit9');
    press('Digit0');
    check(text('draft') === '，90', '90');
    button('left-trigger');
    check(mode() === 't9', 'return from horizontal digits');
    reset.click();
    language.click();
    openLetters('6', 'mnoONM');
    tapLetter(400, 6, 1);
    openLetters('9', 'wxyzZYXW');
    tapLetter(400, 8, 4);
    check(text('draft') === 'nZ' && forcedList(), 'single left-hand 6/8 sector hit testing');
    key('Digit2', 'keydown');
    await dwell();
    check(bubbleOn() && bubble.textContent.includes('中文') && englishOn(), 'offer Chinese on ABC hold');
    key('Digit2', 'keyup');
    check(!englishOn() && text('draft') === 'nZ' && !text('composition'), 'switch back to Chinese');
    reset.click();
    for (const digit of '943943') press('Digit' + digit);
    check(highlighted() === '这些', 'bar default');
    check(label('left-low') === '上一个词' && label('left-high') === '下一个词', 'XY select by word');
    check(
      tip().includes('X / Y') && tip().includes('← →') && tip().includes('右扳机'),
      'single wheel practice keys'
    );
    press('KeyY');
    check(highlighted() === '谢谢' && !text('draft'), 'Y selects one word without commit');
    press('KeyX');
    check(highlighted() === '这些' && !text('draft'), 'X goes back one word');
    byId('swap-buttons').click();
    check(
      label('right-low') === '上一个词' && label('right-high') === '下一个词',
      'swapped AB select by word'
    );
    check(
      tip().includes('A / B') && byId('swap-buttons').title.includes('长按 Y'),
      'swapped selection and settings keys'
    );
    press('KeyB');
    check(highlighted() === '谢谢' && !text('draft'), 'swapped B selects next word');
    press('KeyA');
    check(highlighted() === '这些' && !text('draft'), 'swapped A selects previous word');
    byId('swap-buttons').click();
    press('ArrowRight');
    check(!text('draft') && highlighted() === '谢谢', 'right step without committing');
    hud.querySelectorAll('#strip [data-index] text').forEach((node) => size(node, 32, 'strip'));
    press('ArrowLeft');
    check(highlighted() === '这些', 'left step');
    press('ArrowRight');
    press('Space');
    check(text('draft') === '谢谢', 'space commits current choice');
    reset.click();
    byId('swap').click();
    check(
      byId('swap').title.includes('左摇杆不参与选词') &&
        find<HTMLElement>(scope, '#left-stick').textContent === '摇杆空闲',
      'right-hand entry frees left stick'
    );
    for (const digit of '943943') press('Digit' + digit);
    check(
      graphic(hud, '#next').getBoundingClientRect().top > micRect.getBoundingClientRect().bottom,
      'strip clear of microphone'
    );
    tapHud(762, 209);
    check(highlighted() === '谢谢', 'next arrow');
    tapHud(32, 209);
    check(highlighted() === '这些', 'previous arrow');
    const hit = graphic(hud, '[data-index="1"] .hit').getBoundingClientRect();
    tap(hit.left + hit.width / 2, hit.top + hit.height / 2);
    check(!text('draft') && highlighted() === '谢谢', 'tap only selects in horizontal mode');
    button('right-trigger');
    check(text('draft') === '谢谢', 'confirm bar selection on trigger');
    reset.click();
    press('Digit6');
    check(showAll().length === 8 && highlighted() === '你', 'horizontal mode with full page');
    toggleList.click();
    check(
      forcedList() && showAll().length === 8 && highlighted() === '你',
      'disabled button cannot shorten a single wheel list'
    );
    for (let i = 0; i < 6; i++) press('ArrowRight');
    check(highlighted() === '哪' && !text('draft'), 'scrolling moves without submitting');
    toggleList.click();
    check(showAll().length === 8 && highlighted() === '哪', 'full list preserves horizontal cursor');
    press('KeyY');
    press('KeyY');
    check(highlighted() === '每' && !text('draft'), 'Y crosses page by one word');
    press('KeyX');
    check(highlighted() === '年' && !text('draft'), 'X crosses page to last word');
    press('KeyX');
    press('Space');
    check(text('draft') === '哪', 'confirm after changing strip');
    reset.click();
    tapHud(515, 427);
    tapHud(285, 427);
    button('right-trigger');
    check(text('draft') === '你', 'centered wheel and trigger');
    byId('bar').click();
    check(
      entryX(596) && auxMode() === 'symbols' && text('draft') === '你',
      'restore both wheels without losing text'
    );
    check(
      !toggleList.disabled && toggleList.getAttribute('aria-pressed') === 'true',
      'dual wheel preference was on'
    );
    toggleList.click();
    press('Digit6');
    key('ArrowUp', 'keydown');
    key('ArrowLeft', 'keydown');
    key('ArrowLeft', 'keyup');
    key('ArrowUp', 'keyup');
    const wheelSelection = () => aux().querySelector('.sector.active .value')?.textContent;
    check(!listOn() && wheelSelection() === '年', 'select eighth candidate with dual list off');
    await openQuick('KeyB');
    tapRow(4);
    check(
      chosen(4) && on(4) && byId('bar').getAttribute('aria-pressed') === 'true' && byId('bar').disabled,
      'pointer toggles single wheel and updates locked bottom bar'
    );
    press('KeyB');
    check(
      entryX(400) &&
        forcedList() &&
        showAll().length === 8 &&
        highlighted() === '年' &&
        text('draft') === '你' &&
        text('composition') === '6',
      'menu restores draft, pinyin, selected term and all candidates'
    );
    press('KeyY');
    check(highlighted() === '每', 'selection crosses to next page after menu');
    await openQuick('KeyB');
    press('ArrowUp');
    press('ArrowUp');
    check(chosen(4) && on(4), 'quick switch reflects single wheel mode');
    press('KeyA');
    check(
      !on(4) && byId('bar').getAttribute('aria-pressed') === 'false' && toggleList.disabled,
      'switching back keeps controls disabled until menu closes'
    );
    press('KeyB');
    check(
      entryX(596) &&
        !toggleList.disabled &&
        toggleList.getAttribute('aria-pressed') === 'false' &&
        !listOn() &&
        wheelSelection() === '每',
      'restore hidden dual list and preserve selected page'
    );
    byId('bar').click();
    check(forcedList() && highlighted() === '每', 'bottom switch preserves page and overrides hidden list');
    byId('bar').click();
    check(
      !toggleList.disabled && !listOn() && wheelSelection() === '每',
      'bottom switch restores hidden preference'
    );
    toggleList.click();
    check(highlighted() === '每', 'dual list remains adjustable');
    press('Space');
    check(text('draft') === '你每', 'confirm restored selection once');
    const holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;left:-900px;top:0;width:800px;height:716px';
    document.body.append(holder);
    const lens = mountHud(holder, { showCandidateList: false });
    const list = [
      '我们等会儿见',
      '好久不见',
      '周末一起出去玩',
      '没关系',
      '一起出去散散步吧',
      '嗯',
      '可以',
      '现在有时间过来吗',
    ];
    const vm = hudState({
      mode: 't9',
      auxMode: 'candidates',
      left: ['2', '3', '6', '9', '8', '7', '4', '1'],
      center: '5',
      leftIndex: null,
      right: list,
      rightIndex: 0,
      page: 1,
      more: true,
      composition: 'wo men deng hui er jian',
      text: '',
      caret: 0,
      ready: true,
      progress: 0,
    });
    lens.render(vm);
    const dial = required(required(holder.firstElementChild).shadowRoot);
    check(!graphic(dial, '#strip').getBoundingClientRect().height, 'HUD respects hidden dual list');
    check(
      !graphic(dial, '#draft').textContent.trim() &&
        graphic(dial, '#composition').textContent === vm.composition,
      'pinyin outside draft'
    );
    const labels = dial.querySelectorAll<SVGGraphicsElement>('.choices .sector .value');
    check(labels.length === 8, 'candidate count');
    for (const [right, rightIndex] of [
      [list, 0],
      [['明天一起走', ...list.slice(1)], 7],
    ] as const) {
      lens.render({ ...vm, right: [...right], rightIndex });
      labels.forEach((label, i) => {
        check(label.textContent === right[i], 'candidate truncated ' + i);
        size(label, 28, 'candidate');
        const rows = Math.ceil(required(right[i]).length / 3);
        check((label.querySelectorAll('tspan').length || 1) === rows, 'candidate line count ' + i);
        const box = label.getBBox();
        // Allow 30 units for each extra baseline and some font metric variation.
        check(
          box.width > 0 && box.width < 94 && box.height > 0 && box.height <= 42 + 30 * (rows - 1),
          'candidate overflow ' + i + ' ' + box.width + ' ' + box.height
        );
      });
    }
    for (const rightIndex of [0, 4, 7]) {
      lens.render({ ...vm, candidateBar: true, rightIndex });
      const options = dial.querySelectorAll<SVGGraphicsElement>('#strip [data-index] text');
      check(
        options.length === 8 &&
          graphic(dial, '#strip').getBoundingClientRect().height > 0 &&
          graphic(dial, '#strip .current text').textContent === list[rightIndex],
        'single wheel always shows complete strip even with showCandidateList false'
      );
      for (const node of options) {
        const i = Number(required(node.closest('[data-index]')?.getAttribute('data-index')));
        check(node.textContent === list[i], 'strip truncated ' + i);
        size(node, 32, 'strip');
        const box = node.getBBox();
        const hit = graphic(required(node.closest('[data-index]')), '.hit').getBBox();
        check(
          box.width > 0 && box.width <= hit.width && box.height > 0 && box.height <= hit.height + 4,
          'strip overflow ' + i + ' ' + box.width + ' ' + box.height
        );
      }
    }
    lens.render(vm);
    check(
      !graphic(dial, '#strip').getBoundingClientRect().height,
      'HUD restores hidden preference after single wheel'
    );
    lens.setCandidateList(true);
    for (const index of [0, 3, 5, 7]) {
      lens.render({ ...vm, splitGrips: true, text: '那就吧！', caret: 2, rightIndex: index });
      const active = graphic(dial, '#strip .current text');
      const fieldBox = graphic(dial, '#field').getBoundingClientRect();
      const spelling = graphic(dial, '#composition').getBoundingClientRect();
      const draft = find<SVGTextElement>(dial, '#draft');
      const cursor = graphic(dial, '#caret');
      check(
        active.textContent === list[index] && graphic(dial, '#draft').textContent.trim() === '那就吧！',
        'candidate outside committed sentence ' + index
      );
      check(
        visible(cursor) &&
          Math.abs(+required(cursor.getAttribute('x')) - 42 - draft.getSubStringLength(0, 2)) < 1,
        'caret remains in middle of draft ' + index
      );
      check(
        spelling.top > fieldBox.bottom &&
          spelling.bottom < graphic(dial, '#strip .hit').getBoundingClientRect().top,
        'pinyin separate above long words ' + index
      );
      const hits = [...dial.querySelectorAll<SVGGraphicsElement>('#strip [data-index] .hit')].map((node) =>
        node.getBoundingClientRect()
      );
      check(
        hits.length === 8 &&
          hits.every((a, i) =>
            hits
              .slice(i + 1)
              .every((b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)
          ),
        'distinct candidate hit areas ' + index
      );
    }
    const idle = { ...vm, right: [], rightIndex: null, composition: '', swapSticks: true };
    const longText = '这是一个足够长的候选词用来验证右下角没有文字重叠';
    lens.render({ ...vm, splitGrips: true, right: [longText], rightIndex: 0 });
    const edge = graphic(dial, '#voice-key .cap').getBoundingClientRect().left;
    check(
      !graphic(dial, '#draft').textContent.trim() &&
        graphic(dial, '#strip .current text').textContent === longText,
      'long term stays in strip'
    );
    lens.render({ ...idle, composition: 'ni hao', splitGrips: true });
    check(
      graphic(dial, '#composition').getBoundingClientRect().top >
        graphic(dial, '#field').getBoundingClientRect().bottom &&
        !graphic(dial, '#strip').getBoundingClientRect().height,
      'no match still shows code below field'
    );
    lens.render({ ...idle, splitGrips: true, text: longText, caret: longText.length });
    check(
      find<SVGTextElement>(dial, '#draft').getBoundingClientRect().right < edge,
      'long draft leaves room for microphone'
    );
    // 用旧的逐字裁剪顺序作对照，测量次数只统计实际编辑器。
    {
      const draft = find<SVGTextElement>(dial, '#draft'),
        cursor = graphic(dial, '#caret');
      const measure = draft.getComputedTextLength;
      const probe = draft.cloneNode(false);
      if (!(probe instanceof SVGTextElement)) throw Error('missing SVG draft');
      probe.removeAttribute('id');
      probe.style.fontSize = getComputedStyle(draft).fontSize;
      probe.style.letterSpacing = getComputedStyle(draft).letterSpacing;
      probe.style.visibility = 'hidden';
      draft.after(probe);
      const units = Array.from(
        { length: 80 },
        (_, i) => ['你', '好', '宽', 'i', 'e\u0301', '👩‍💻', '。'][i % 7]
      );
      for (const [pos, splitGrips] of [
        [40, true],
        [0, false],
        [80, true],
        [5, false],
        [75, true],
      ] as const) {
        const text = units.join(''),
          caret = units.slice(0, pos).join('').length;
        const width = splitGrips ? 636 : 716;
        let reads = 0;
        draft.getComputedTextLength = () => {
          reads++;
          return measure.call(draft);
        };
        try {
          lens.render({ ...idle, splitGrips, text, caret });
        } finally {
          Reflect.deleteProperty(draft, 'getComputedTextLength');
        }
        check(reads > 0 && reads <= 9, 'long draft width read count ' + pos + ' ' + reads);
        const left = units.slice(Math.max(0, pos - 36), pos),
          right = units.slice(pos, pos + 36);
        let prefix;
        while (true) {
          prefix = (left.length < pos ? '…' : '') + left.join('');
          probe.textContent = prefix + right.join('') + (right.length < units.length - pos ? '…' : '');
          if (probe.getComputedTextLength() <= width || !(left.length || right.length)) break;
          if (left.length > right.length) left.shift();
          else right.pop();
        }
        check(
          draft.textContent === probe.textContent && measure.call(draft) <= width,
          'long draft graphemes and width ' + pos
        );
        const expectedX = 42 + (prefix ? probe.getSubStringLength(0, prefix.length) : 0);
        check(
          visible(cursor) && Math.abs(+required(cursor.getAttribute('x')) - expectedX) < 1,
          'long draft caret ' + pos
        );
      }
      probe.remove();
    }
    const speech: HudModel = {
      ...idle,
      text: '原来的正文',
      caret: 5,
      splitGrips: true,
      voicePhase: 'listening',
      dictation: '语音临时结果',
      feedback: '正在进行语音输入 · 松开左握把结束',
      ready: false,
    };
    lens.setKeyGuide(false);
    lens.setHighlight('#87335f');
    lens.render(speech);
    const liveMark = graphic(dial, '#word-mark');
    const recognition = graphic(dial, '#voice-key');
    const liveCap = graphic(recognition, '.cap');
    check(
      visible(liveMark) && graphic(dial, '#dictation').textContent === speech.dictation,
      'partial dictation blue mark'
    );
    check(
      paintOf(liveMark) === blueMark && paintOf(liveCap) === blueMark,
      'custom highlight leaves transcript and microphone blue'
    );
    check(
      liveMark.getBoundingClientRect().top > graphic(dial, '#field').getBoundingClientRect().bottom,
      'blue mark leaves committed text alone'
    );
    lens.render({ ...speech, voicePhase: 'processing', dictation: '' });
    check(transparent(liveCap), 'recognition shows editor background');
    check(
      visible(graphic(recognition, 'text')) &&
        !visible(graphic(recognition, '.mic')) &&
        graphic(recognition, 'text').textContent === '识别中',
      'processing with no recording icon'
    );
    lens.setKeyGuide(true);
    lens.render({ ...idle, text: '原来的正文语音临时结果', caret: 11 });
    check(!visible(liveMark), 'no blue mark on committed text');
    const status = () => graphic(dial, '#hint').textContent;
    lens.render({ ...idle, rightDeclared: false, rightAnalog: false });
    check(status().includes('托盘'), 'stale action manifest');
    lens.render({ ...idle, rightDeclared: true, rightAnalog: false });
    check(status().includes('未绑定'), 'unbound right axis');
    lens.render({ ...idle, rightDeclared: true, rightAnalog: true, innerPending: true });
    check(!status() && graphic(dial, '.entry .hub.pending'), 'gentle push feedback');
    lens.render({ ...idle, rightDeclared: true, rightAnalog: true, innerPending: false, leftIndex: 8 });
    check(graphic(dial, '.entry .hub.active:not(.pending)'), 'ready to commit 5');
    const core = graphic(dial, '.entry .hub .core');
    for (const [hex, rgb, fg] of [
      ['#245EAC', 'rgb(36, 94, 172)', white],
      ['#ff995c', 'rgb(255, 153, 92)', black],
    ] as const) {
      lens.render({ ...idle, leftIndex: 8 });
      lens.setHighlight(hex);
      checkFive(dial, 'shared highlight ' + hex, fg);
      const centerPaint = paintOf(core);
      check(ink(core) === rgb, 'center highlight ' + hex);
      lens.render({ ...idle, leftIndex: 2 });
      const sector = graphic(dial, '.entry .sector.active');
      check(
        paintOf(graphic(sector, '.wedge')) === centerPaint && ink(graphic(sector, '.value')) === fg,
        'sector matches center ' + hex
      );
    }
    lens.setHighlight('url(#bad)');
    lens.render({ ...idle, leftIndex: 8 });
    check(ink(core) === 'rgb(56, 56, 56)', 'safe invalid color fallback');
    const layered: HudModel = { ...idle, layerHint: { wheel: 'entry', slot: 7, target: 'symbols2' } };
    const overlay = {
      ...idle,
      quick: menuState({ index: 0, close: true, showTyping: true, autoSend: false }),
    };
    lens.render(overlay);
    check(
      graphic(dial, '#quick').style.display !== 'none' && graphic(dial, '#quick-close.aimed'),
      'flat fallback close target'
    );
    lens.render({ ...overlay, spatialMenu: true });
    check(
      graphic(dial, '#quick').style.display === 'none' && graphic(dial, '#typing.dimmed'),
      'single spatial menu and dimmed background'
    );
    const topLayer = document.createElement('div');
    topLayer.style.cssText = 'position:fixed;top:0;left:200px;width:800px;height:716px;';
    document.body.append(topLayer);
    const front = mountHud(topLayer, { overlayOnly: true });
    front.render({ quick: overlay.quick, dark: true, swapButtons: false });
    const frontDom = required(required(topLayer.firstElementChild).shadowRoot);
    const bounds = graphic(graphic(frontDom, '#quick-close'), 'rect').getBoundingClientRect();
    check(
      graphic(frontDom, '#typing').style.display === 'none' &&
        bounds.width === 70 &&
        bounds.x === 200 + 657 - 35 &&
        bounds.y === 112 - 35,
      'spatial menu uses exact same close bounds'
    );
    const lastRow = graphic(frontDom, '[data-quick-index="4"]');
    for (const candidateBar of [true, false]) {
      front.render({ quick: menuState({ index: 4, candidateBar }), dark: true, swapButtons: false });
      check(
        lastRow.getAttribute('aria-checked') === String(candidateBar),
        'spatial menu updates wheel switch'
      );
      const last = graphic(lastRow, '.quick-focus').getBoundingClientRect();
      check(last.top + last.height / 2 === 464, 'fifth row position');
    }
    for (const extra of [{ confirm: true }, { note: '设置未生效，请重试' }]) {
      front.render({ quick: menuState({ index: 1, ...extra }), dark: true, swapButtons: false });
      const notice = graphic(
        frontDom,
        extra.confirm ? '#quick-confirm rect' : '#quick-note'
      ).getBoundingClientRect();
      const guide = graphic(frontDom, '#quick-guide').getBoundingClientRect();
      const menu = graphic(frontDom, '#quick > .frost').getBoundingClientRect();
      check(
        graphic(frontDom, '[data-quick-index="5"]').getBoundingClientRect().bottom < notice.top &&
          notice.bottom < guide.top &&
          guide.bottom < menu.bottom &&
          menu.bottom < 716,
        'six-row menu fits the spatial texture'
      );
    }
    front.dispose();
    topLayer.remove();
    lens.render(layered);
    const flat = graphic(dial, '#layer-bubble');
    check(flat.style.display !== 'none', 'fallback visible before texture ready');
    lens.render({ ...layered, spatialHint: true });
    check(
      flat.style.display === 'none' && graphic(dial, '.entry.changing-layer'),
      'suppress both flat copies'
    );
    lens.render(layered);
    check(flat.style.display !== 'none', 'flat fallback on texture loss');
    const atlasRoot = document.createElement('div');
    document.body.append(atlasRoot);
    const atlas = mountBubbleSheet(atlasRoot);
    const faces = required(required(atlasRoot.firstElementChild).shadowRoot).querySelectorAll(
      '.symbol-bubble'
    );
    const names = ['第一层', '第二层', '数字', '英文', '中文'];
    check(faces.length === names.length, 'five UV targets');
    let lastBottom = -Infinity;
    faces.forEach((face, index) => {
      const circle = graphic(face, 'circle');
      const rect = circle.getBoundingClientRect();
      check(face.textContent.includes(required(names[index])), 'UV target ' + index);
      check(lastBottom < rect.top && ink(circle) === 'rgb(56, 56, 56)', 'sheet no overlap ' + index);
      lastBottom = rect.bottom;
    });
    const face2 = graphic(required(faces[1]), 'circle');
    atlas.theme(true);
    check(ink(face2) === 'rgb(189, 211, 228)', 'sheet accepts dark theme');
    const guideKeys = [...dial.querySelectorAll<SVGGraphicsElement>('.key-guide [data-key]')];
    const iconColors = () =>
      guideKeys
        .map((node) =>
          [...node.querySelectorAll('.face,.glyph,.action,.device-shell')]
            .map((icon) => {
              const style = getComputedStyle(icon);
              return style.fill + ' ' + style.stroke;
            })
            .join('/')
        )
        .join('|');
    check(guideKeys.length === 8, 'four control hints per hand');
    for (const dark of [false, true])
      for (const candidateBar of [false, true]) {
        const state = { ...vm, dark, candidateBar, splitGrips: true };
        lens.setHighlight('auto');
        lens.render(state);
        const colors = iconColors();
        lens.render({ ...state, heldKeys: guideKeys.map((node) => required(node.dataset['key'])) });
        check(colors === iconColors(), 'button caps and actions keep their colors while pressed');
        for (const node of guideKeys) {
          const mark = getComputedStyle(graphic(node, '.press-mark'));
          check(
            mark.fill === 'rgb(144, 144, 144)' &&
              +mark.fillOpacity > 0 &&
              +mark.fillOpacity < 1 &&
              +mark.opacity === 1,
            'translucent gray press ' + node.dataset['key']
          );
        }
        lens.render(state);
        check(!dial.querySelector('.key-guide .pressed'), 'all controls released');
        const selected = graphic(dial, '#strip .current');
        check(
          ink(graphic(selected, '.hit')) === (dark ? 'rgb(155, 204, 255)' : 'rgb(13, 122, 255)') &&
            ink(graphic(selected, 'text')) === (dark ? 'rgb(16, 38, 65)' : white),
          'blue for selected candidate in each theme'
        );
        check(
          ink(graphic(dial, '#word-mark')) === (dark ? 'rgb(112, 176, 255)' : 'rgb(121, 180, 255)'),
          'original pinyin blue'
        );
        lens.setHighlight('#ff995c');
        check(
          ink(graphic(selected, '.hit')) === 'rgb(255, 153, 92)' && ink(graphic(selected, 'text')) === black,
          'manual choice still overrides candidate blue'
        );
      }
    for (const [value, light, dark] of [
      ['auto', 'rgb(56, 56, 56)', 'rgb(189, 211, 228)'],
      ['#222827', 'rgb(34, 40, 39)', 'rgb(34, 40, 39)'],
      ['#245EAC', 'rgb(36, 94, 172)', 'rgb(36, 94, 172)'],
      ['#8C2771', 'rgb(140, 39, 113)', 'rgb(140, 39, 113)'],
    ] as const) {
      lens.setHighlight(value);
      for (const mode of [false, true, false]) {
        lens.render({ ...idle, leftIndex: 8, dark: mode });
        check(ink(core) === (mode ? dark : light), 'center theme ' + value);
        lens.render({ ...idle, leftIndex: 2, dark: mode });
        check(
          ink(graphic(dial, '.entry .sector.active .wedge')) === (mode ? dark : light),
          'sector theme ' + value
        );
        if (value === 'auto')
          check(
            ink(graphic(dial, '.entry .sector.active .value')) === (mode ? 'rgb(34, 34, 34)' : white),
            'selected text follows automatic palette'
          );
      }
    }
    atlas.dispose();
    atlasRoot.remove();
    lens.dispose();
    holder.remove();
    output.textContent = 'PASS';
  } catch (e) {
    output.textContent = 'FAIL ' + (e instanceof Error ? e.stack : String(e));
  }
};
await test();
