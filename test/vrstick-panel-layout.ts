import manifest from '../ayano.vrstickt9/component.json' with { type: 'json' };
import { hudPlacement, compactLayout, displayProfile, sheetProfile } from '../ayano.vrstickt9/src/layout.ts';
import { mountHud, type Hud } from '../ayano.vrstickt9/src/hud.ts';
import type { HudModel, QuickModel, Hand } from '../ayano.vrstickt9/src/input.ts';
import menuPage from '../ayano.vrstickt9/src/canvas.ts';
import { isQuickModel, isHudModel } from '../ayano.vrstickt9/src/display-guards.ts';
import { find, required, menuState } from './browser-fixture.ts';

type Rect = [number, number, number, number];
type Anchor = Hand | 'head';
type Panel = Pick<typeof manifest.panel, 'width' | 'height' | 'fps'> &
  (
    | { performanceMode: boolean; pieces?: never }
    | { performanceMode?: never; pieces: typeof manifest.panel.pieces }
  );
interface Placement {
  size: number;
  heightCm: number;
  offsetCm: number;
  menuHeightCm?: number;
}
function quickModel(overrides: Partial<QuickModel>) {
  const quick = menuState(overrides);
  if (!isQuickModel(quick)) throw Error('invalid menu fixture');
  return quick;
}

function checkMenu(scope: ShadowRoot, cx: number, cy: number, scale: number, expanded: boolean) {
  const box = (selector: string) => find(scope, selector).getBoundingClientRect();
  function check(condition: unknown, message: string) {
    if (!condition) throw Error('menu ' + message + ' at ' + [cx, cy, scale, expanded]);
  }
  const near = (a: number, b: number) => Math.abs(a - b) < 0.15;
  const centered = (rect: DOMRect, x: number, y: number) =>
    near(rect.x + rect.width / 2, cx + (x - 400) * scale) &&
    near(rect.y + rect.height / 2, cy + (y - 358) * scale);
  check(!scope.querySelector('#aim'), 'unexpected VR pointer');
  const frame = box('#quick > .frost');
  check(
    centered(frame, 400, 358) &&
      near(frame.width, 608 * scale) &&
      near(frame.height, (expanded ? 640 : 584) * scale),
    'frame size or position'
  );
  check(centered(box('#quick-close rect'), 657, 112), 'close position');
  const rows = [...scope.querySelectorAll('.quick-row')];
  check(rows.length === 6 && required(rows[5]).getAttribute('aria-label') === '性能模式', 'performance row');
  for (const [i, row] of rows.entries()) {
    const focus = find(row, '.quick-focus').getBoundingClientRect();
    const label = find(row, 'text').getBoundingClientRect();
    const track = find(row, '.switch-track').getBoundingClientRect();
    check(
      centered(focus, 400, 184 + 70 * i) && near(focus.width, 552 * scale) && near(focus.height, 64 * scale),
      'row geometry ' + i
    );
    check(label.right + 10 * scale < track.left, 'label overlaps switch ' + i);
  }
  const last = box('[data-quick-index="5"] .quick-focus');
  const guide = box('#quick-guide');
  check(guide.top > last.bottom && guide.bottom < frame.bottom, 'guide clipping');
  const band = box('#quick-confirm rect');
  if (expanded) {
    const notice = box('#quick-confirm text');
    check(band.top > last.bottom && band.bottom < guide.top, 'confirmation overlaps controls');
    check(
      notice.left > box('#quick-confirm path').right &&
        notice.right < band.right &&
        notice.top > band.top &&
        notice.bottom < band.bottom,
      'confirmation text clipping'
    );
  } else check(!band.height, 'confirmation still visible');
}

function checkLayout(panel: Panel) {
  const stage = find<HTMLElement>(document, 'main');
  stage.style.cssText =
    'position:absolute;left:0;top:0;width:' + panel.width + 'px;height:' + panel.height + 'px';
  const compact = panel.performanceMode !== undefined;
  const factor = panel.performanceMode ? 0.8 : 1;
  const profile =
    (compact ? 'canvas ' : 'panel ') + panel.width + '×' + panel.height + ' @ ' + panel.fps + ' FPS';
  function crops(followHands: boolean) {
    const result = new Map<Anchor, Rect>();
    if (!compact) {
      for (const { anchor, rect } of panel.pieces) {
        if (anchor !== 'head' && anchor !== 'left' && anchor !== 'right')
          throw Error('unknown anchor ' + anchor);
        const [x, y, w, h] = rect;
        result.set(anchor, [required(x), required(y), required(w), required(h)]);
      }
    } else if (!followHands) {
      result.set('head', [0, 0, panel.width, panel.height]);
    } else {
      result.set('head', [0, 0, 1000 * factor, 320 * factor]);
      result.set('left', [0, 320 * factor, 500 * factor, 480 * factor]);
      result.set('right', [500 * factor, 320 * factor, 500 * factor, 480 * factor]);
    }
    return (anchor: Anchor) => required(result.get(anchor), anchor);
  }
  const handY = (y: number, height: number) => (compact ? 507 * factor : y + height / 2);
  let context = '';
  function check(condition: unknown, message: string) {
    if (!condition) throw Error(profile + ' ' + context + ' ' + message);
  }
  const near = (a: number, b: number, label: string) =>
    check(Math.abs(a - b) < 0.1, label + ' ' + a + ' vs ' + b);
  if (compact) {
    const actual = displayProfile({ performanceMode: panel.performanceMode });
    check(
      actual.width === panel.width &&
        actual.height === panel.height &&
        actual.fps === panel.fps &&
        actual.scale === 1,
      'unexpected canvas profile'
    );
  }
  function placement(
    config: Placement & { followHands: boolean; candidateBar?: boolean },
    headHeight: number,
    cm: number
  ) {
    context = JSON.stringify(config);
    const layout = compact
      ? compactLayout({ ...config, performanceMode: panel.performanceMode })
      : hudPlacement({ ...config });
    check(
      layout.pageWidth === panel.width &&
        layout.pageHeight === panel.height &&
        layout.headHeight === headHeight,
      'unexpected page or head crop dimensions'
    );
    const scale = compact
      ? factor * (config.followHands ? 0.96 : 1.08)
      : ((config.size / 100) * 55 * cm) / 1440;
    near(layout.width, 800 * scale, 'HUD width');
    near(layout.height, 716 * scale, 'HUD height');
    if (config.followHands) {
      const originalScale = ((config.size * 11) / 1440) * 0.825;
      for (const anchor of ['left', 'right'] as const) {
        const part = panel.pieces?.find((p) => p.anchor === anchor);
        const handScale = compact
          ? factor
          : (((originalScale * 0.312) / 720) * required(required(part).rect[2])) / required(part).meters;
        const singleScale = handScale * Math.min(1, 290 / (287 * originalScale));
        near(
          layout.scale * required(layout.hands)[anchor].scale * 356,
          handScale * 356,
          anchor + ' dual guide width'
        );
        near(
          layout.scale * required(layout.singleHands)[anchor].scale * 356,
          singleScale * 356,
          anchor + ' single guide width'
        );
      }
    }
    return layout;
  }
  const draft: Omit<HudModel, 'swapSticks'> = {
    english: false,
    letters: '',
    mode: 't9',
    auxMode: 'candidates',
    left: [...'23698741'],
    center: '5',
    leftIndex: null,
    right: ['你好', '你好呀', '拟好', '你好很高兴认识你', '你', '你好朋友', '你好世界', '呢'],
    rightIndex: 0,
    page: 1,
    more: true,
    composition: 'ni hao',
    text: '你好',
    caret: 2,
    ready: true,
    progress: 0.3,
    splitGrips: true,
    dark: false,
    showKeyGuide: true,
    quick: null,
    layerHint: null,
    layerWheel: undefined,
    copyNote: '',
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
    selected: '你好',
  };
  const settings: Placement[] = [{ size: 135, heightCm: -6, offsetCm: 0 }];
  for (const size of [95, 170])
    for (const heightCm of [-20, 8])
      for (const offsetCm of [-6, 6])
        settings.push({ size, heightCm, offsetCm, menuHeightCm: offsetCm < 0 ? -10 : 12 });
  for (const config of settings)
    for (const followHands of [false, true]) {
      const crop = crops(followHands);
      const [, , w, h] = crop('head');
      const cm = compact ? 0 : w / (required(panel.pieces[0]).meters * 100);
      const layout = placement({ ...config, followHands }, h, cm);
      const fieldX = w / 2 + cm * config.offsetCm;
      const fieldY = compact
        ? h / 2 - (followHands ? 97.5 : 298) * layout.scale
        : h / 2 + cm * ((followHands ? 3 : 0) - config.heightCm - 6);
      const hud = mountHud(stage, { layout });
      let scope = required(required(stage.firstElementChild).shadowRoot);
      const get = (selector: string) => find(scope, selector);
      const visible = (selector: string) => {
        const el = get(selector);
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility === 'visible';
      };
      function inside(selector: string, anchor: Anchor = 'head'): [number, number] {
        check(visible(selector), selector + ' hidden');
        const box = get(selector).getBoundingClientRect();
        const [x, y, width, height] = crop(anchor);
        check(
          box.left >= x && box.right <= x + width && box.top >= y && box.bottom <= y + height,
          selector + ' clipped in ' + anchor + ' ' + JSON.stringify(box)
        );
        return [box.left + box.width / 2, box.top + box.height / 2];
      }
      function checkCandidates(words: string[], rows: number) {
        const field = get('#field').getBoundingClientRect();
        const strip = get('#strip > .frost').getBoundingClientRect();
        const mark = get('#word-mark').getBoundingClientRect();
        near(strip.top - field.bottom, 10 * layout.scale, 'gap between draft and candidate panel');
        check(mark.top > strip.top && mark.bottom < strip.bottom, 'pinyin outside candidate panel');
        if (!followHands)
          check(strip.bottom < get('.entry > .frost').getBoundingClientRect().top, 'panel overlaps wheel');
        near(parseFloat(getComputedStyle(get('#composition')).fontSize), 31, 'pinyin size');
        near(parseFloat(getComputedStyle(get('.entry .sector .value')).fontSize), 28, 'wheel size');
        const labels = [...scope.querySelectorAll('#strip [data-index] text')];
        const lines = new Set();
        check(labels.length === words.length, 'candidate count');
        for (const [i, label] of labels.entries()) {
          const hit = find(required(label.parentNode), '.hit').getBoundingClientRect();
          const text = label.getBoundingClientRect();
          lines.add(Math.round(hit.top));
          near(parseFloat(getComputedStyle(label).fontSize), 32, 'candidate size ' + i);
          check(
            label.textContent === words[i] &&
              text.width > 0 &&
              text.left >= hit.left &&
              text.right <= hit.right,
            'candidate clipped ' + i
          );
          // SVG 字框包含字体上下留白，按字面高度检查行间距。
          const middle = text.top + text.height / 2;
          check(
            middle - 15 * layout.scale > mark.bottom && middle + 15 * layout.scale < strip.bottom,
            'candidate outside strip ' + i
          );
          check(
            hit.top > mark.bottom && hit.bottom < strip.bottom,
            'candidate overlaps pinyin or panel edge'
          );
        }
        check(lines.size === rows, 'candidate row count');
      }
      function checkCopy(view: Hud, vm: HudModel) {
        if (!vm.swapSticks && config.size === 135) {
          const right = ['你好', '拟好', '你号', '你浩', '你豪', '泥耗', '倪皓', '呢好'];
          view.render({ ...vm, right, rightIndex: 7 });
          checkCandidates(right, 1);
          view.render(vm);
        }
        checkCandidates(vm.right, 2);
        view.render({ ...vm, copyNote: '已复制全文' });
        inside('#preedit');
        inside('#strip');
        inside('#status');
        if (followHands) {
          const note = get('#status rect').getBoundingClientRect();
          near(note.bottom, fieldY + (315 - 60) * layout.scale, 'copy status bottom');
          check(note.top > get('#strip').getBoundingClientRect().bottom, 'copy status covers candidates');
        }
        view.render(vm);
      }
      function checkLetters(selector: string, count: number) {
        const letters = [...scope.querySelectorAll(selector)].filter(
          (el) => el.getBoundingClientRect().width
        );
        check(letters.length === count, 'missing controller letter ' + selector);
        for (const letter of letters) {
          const cap = find(required(letter.parentNode), '.face').getBoundingClientRect();
          const glyph = letter.getBoundingClientRect();
          const ratio = glyph.height / cap.height;
          check(ratio >= 0.395 && ratio <= 0.495, 'letter height relative to cap ' + ratio);
          const dx = glyph.left + glyph.width / 2 - cap.left - cap.width / 2;
          const dy = glyph.top + glyph.height / 2 - cap.top - cap.height / 2;
          check(Math.hypot(dx, dy) < cap.width * 0.04, 'off-center letter ' + selector);
        }
      }
      for (const swapSticks of [false, true]) {
        context = JSON.stringify({ ...config, followHands, swapSticks });
        const vm = { ...draft, swapSticks, handMask: 3 };
        check(isHudModel(vm), 'invalid panel fixture');
        hud.render(vm);
        check(
          !scope.querySelector('.key-guide [data-hand] text') && !scope.querySelector('#quick-guide text'),
          'controller labels should be icons'
        );
        const face = '.key-guide [data-key="right-low"] .face';
        const ink = () => getComputedStyle(get(face)).fill;
        hud.setHighlight('#fa6b22');
        for (const dark of [true, false]) {
          hud.render({ ...vm, dark });
          const idle = ink();
          check(
            getComputedStyle(get('.key-guide [data-key="right-low"] .press-mark')).transitionDuration ===
              '0s',
            'VR release should not animate the entire texture'
          );
          hud.render({ ...vm, dark, heldKeys: ['right-low'] });
          const held = ink();
          check(idle === held, 'button face inverted on press');
          const mark = getComputedStyle(get('.key-guide [data-key="right-low"] .press-mark'));
          check(
            +mark.opacity === 1 && +mark.fillOpacity > 0 && +mark.fillOpacity < 1,
            'missing translucent press feedback'
          );
          for (const paint of [idle, mark.fill, getComputedStyle(get('#quick-guide .glyph')).stroke]) {
            check(new Set(paint.match(/\d+/g)).size === 1, 'key color ' + paint);
          }
        }
        hud.render(vm);
        const [fx, fy] = inside('#field');
        near(fx, fieldX, 'editor x');
        near(fy, fieldY, 'editor y');
        if ('headMeters' in layout) {
          // 根据图层平移量把像素坐标还原为毫米。
          const mm = (1000 * layout.headMeters) / w;
          near(layout.headOffset[0] * 1000 + (fx - w / 2) * mm, 10 * config.offsetCm, 'physical editor x');
          near(
            layout.headOffset[1] * 1000 + (h / 2 - fy) * mm,
            10 * (config.heightCm + 6 - (followHands ? 3 : 0)),
            'physical editor y'
          );
          near(layout.width * mm, (((800 * config.size) / 100) * 550) / 1440, 'physical HUD width');
        }
        checkCopy(hud, vm);
        inside('#strip');
        inside('#preedit');
        inside('#voice-key');
        check(
          [...scope.querySelectorAll('#strip .option text')].some((el) => el.textContent === vm.right[3]),
          'long candidate missing'
        );
        checkLetters('.key-guide [data-hand] .glyph', 4);
        const physical = ['left', 'right'] as const;
        const wheels: ('entry' | 'choices')[] = swapSticks ? ['choices', 'entry'] : ['entry', 'choices'];
        const guide = (i: number) => '.key-guide [data-hand="' + physical[i] + '"]';
        for (const [i, wheel] of wheels.entries()) {
          const anchor = followHands ? required(physical[i]) : 'head';
          const [x, y, width, height] = crop(anchor);
          const [cx, cy] = inside('.' + wheel + ' > .frost', anchor);
          inside('.' + wheel, anchor);
          near(cx, followHands ? x + width / 2 : fx + (i ? 196 : -196) * layout.scale, 'wheel x');
          near(cy, followHands ? handY(y, height) : fy + 378 * layout.scale, 'wheel y');
          if ('handMeters' in layout && followHands) {
            const mm = (1000 * layout.handMeters) / width;
            near(layout.handOffset[0] * 1000 + (cx - x - width / 2) * mm, 0, 'physical wheel x');
            near(layout.handOffset[1] * 1000 + (y + height / 2 - cy) * mm, 0, 'physical wheel y');
            near(
              mm * factor * 356,
              ((((356 * config.size * 11) / 1440) * 0.825 * 0.312) / 720) * 1000,
              'physical guide width'
            );
          }
          const [gx, gy] = inside(guide(i) + ' > .frost', anchor);
          inside(guide(i), anchor);
          near(gx, cx, 'guide x');
          const strip = get(guide(i) + ' > .frost').getBoundingClientRect();
          const disk = get('.' + wheel + ' > .frost').getBoundingClientRect();
          const cap = get(guide(i) + ' .face').getBoundingClientRect();
          check(gy > cy && strip.top > disk.bottom, 'guide overlaps wheel');
          check(Math.abs(strip.width / disk.width - 1) < 0.02, 'guide width differs from wheel');
          check(cap.width / disk.width < 0.09 && cap.width / disk.width > 0.08, 'keycap out of proportion');
          for (const splitGrips of [false, true]) {
            hud.render({ ...vm, splitGrips });
            const pairs = [...get(guide(i)).querySelectorAll('[data-key]')]
              .map((n) => n.getBoundingClientRect())
              .filter((r) => r.width);
            check(pairs.length === 4, 'missing key pair');
            if (!i) {
              const action = guide(i) + ' [data-key="left-grip"] .action';
              check(
                get(action + ' title').textContent === (splitGrips ? '语音' : '双握'),
                'left grip action'
              );
              inside(action + ' path', anchor);
              check(visible('#voice-key') === splitGrips, 'editor microphone mode');
            }
            let edge = strip.left;
            for (const box of pairs) {
              check(
                box.left > edge &&
                  box.right < strip.right &&
                  box.top > strip.top &&
                  box.bottom < strip.bottom,
                'key spacing'
              );
              edge = box.right;
            }
            near(
              required(pairs[0]).left - strip.left,
              strip.right - required(pairs.at(-1)).right,
              'guide margins'
            );
          }
          const held: HudModel = { ...vm, layerHint: { wheel, target: 'symbols2', slot: 7 } };
          hud.render(held);
          const [bx, by] = inside('#layer-bubble circle', anchor);
          near(bx, cx, 'bubble x');
          near(by, cy, 'bubble y');
          for (const handMask of [1, 2, 0, 3]) {
            hud.render({ ...held, handMask });
            const shown = (n: number) => !followHands || !!(handMask & (1 << n));
            for (const j of [0, 1])
              for (const node of ['.' + wheels[j], guide(j)])
                check(visible(node) === shown(j), node + ' mask ' + handMask);
            check(visible('#layer-bubble') === shown(i), 'bubble mask ' + handMask);
          }
        }
        const quick = quickModel({ index: 1, confirm: true, performanceMode: !!panel.performanceMode });
        for (const spatialMenu of compact ? [true] : [false, true]) {
          hud.render({
            ...vm,
            quick,
            spatialMenu,
            layerHint: { wheel: 'entry', target: 'symbols2', slot: 7 },
          });
          const opacity = +getComputedStyle(get('#typing')).opacity;
          check(opacity > 0 && opacity < 0.45 && visible('#editor') && visible('#draft'), 'dimmed editor');
          for (const node of [
            '.entry',
            '.choices',
            guide(0),
            guide(1),
            '#voice-key',
            '#layer-bubble',
            '#preedit',
            '#strip',
            '#status',
            '#hold',
            '#caret',
          ])
            check(!visible(node), 'menu leaked ' + node);
          check(visible('#quick') === !spatialMenu, 'unexpected menu count');
          if (!spatialMenu) {
            inside('#quick');
            const menuCenter = h / 2 - (6 + (config.menuHeightCm ?? 4)) * cm;
            checkMenu(scope, w / 2, menuCenter, layout.scale, true);
            for (const swapButtons of [true, false]) {
              hud.render({ ...vm, quick, swapButtons });
              checkLetters('#quick-guide > g:not(:first-of-type) .glyph', 2);
            }
            hud.render({ ...vm, quick: quickModel({ index: 5, performanceMode: true }) });
            checkMenu(scope, w / 2, menuCenter, layout.scale, false);
            check(get('[data-quick-index="5"]').matches('.selected.on'), 'performance row feedback');
          }
        }
        hud.render(vm);
        check(
          visible('.entry') &&
            visible('.choices') &&
            visible('#strip') &&
            visible('#caret') &&
            !visible('#quick') &&
            +getComputedStyle(get('#typing')).opacity === 1,
          'restore after menu'
        );
      }
      hud.dispose();
      const singleLayout = placement({ ...config, followHands, candidateBar: true }, h, cm);
      const single = mountHud(stage, { layout: singleLayout });
      scope = required(required(stage.firstElementChild).shadowRoot);
      for (const swapSticks of [true, false]) {
        context = JSON.stringify({ ...config, followHands, swapSticks, candidateBar: true });
        const vm: HudModel = {
          ...draft,
          candidateBar: true,
          swapSticks,
          handMask: 3,
          layerHint: { wheel: 'entry', target: 'symbols2', slot: 7 },
        };
        check(isHudModel(vm), 'invalid single-wheel fixture');
        single.render(vm);
        checkCopy(single, vm);
        const box = (selector: string) => get(selector).getBoundingClientRect();
        const wheel = box('.entry > .frost');
        const anchor = followHands ? (swapSticks ? 'right' : 'left') : 'head';
        const [x, y, width, height] = crop(anchor);
        const cx = wheel.left + wheel.width / 2,
          cy = wheel.top + wheel.height / 2;
        inside('.entry', anchor);
        near(cx, followHands ? x + width / 2 : fieldX, 'single wheel x');
        near(
          cy,
          followHands ? handY(y, height) : box('#field').top + (427 - 10) * layout.scale,
          'single wheel y'
        );
        const bubble = box('#layer-bubble circle');
        near(bubble.left + bubble.width / 2, cx, 'single bubble x');
        near(bubble.top + bubble.height / 2, cy, 'single bubble y');
        check(!box('.choices').width, 'second wheel visible');
        const rows = ['left', 'right'].map((side) => '.key-guide [data-hand="' + side + '"]');
        const bg = box(rows[0] + ' > .frost');
        near(bg.left + bg.width / 2, cx, 'stack alignment');
        check(
          bg.top > wheel.bottom && bg.bottom <= y + height && bg.left >= x && bg.right <= x + width,
          'guide clipping'
        );
        check(!box(rows[1] + ' > .frost').width, 'duplicate background');
        const line = box('.guide-divider');
        near(line.top, bg.top + bg.height / 2, 'centered divider');
        near(line.left + line.width / 2, cx, 'divider x');
        check(line.width > bg.width * 0.8 && line.width < bg.width * 0.9, 'divider insets');
        const stroke = getComputedStyle(get('.guide-divider'));
        check(
          parseFloat(stroke.strokeWidth) <= 1.5 && +stroke.strokeOpacity > 0 && +stroke.strokeOpacity <= 0.2,
          'faint divider'
        );
        for (const [i, row] of rows.entries()) {
          for (const key of scope.querySelectorAll(row + ' [data-key]')) {
            const cap = key.getBoundingClientRect();
            check(
              cap.top > (i ? line.top : bg.top) &&
                cap.bottom < (i ? bg.bottom : line.top) &&
                cap.left > bg.left &&
                cap.right < bg.right,
              'key outside shared background'
            );
          }
        }
        for (const swapButtons of [false, true]) {
          single.render({ ...vm, swapButtons });
          const row = rows[Number(swapButtons)];
          const names = [...scope.querySelectorAll(row + ' .action title')].map((n) => n.textContent);
          check(names[0] === '上一词' && names[1] === '下一词', 'single-step labels');
        }
        for (const handMask of [0, 1, 2, 3]) {
          single.render({ ...vm, handMask });
          for (const selector of ['.entry', '#layer-bubble', ...rows]) {
            const el = get(selector);
            const visible = box(selector).width > 0 && getComputedStyle(el).visibility === 'visible';
            check(
              visible === (!followHands || !!(handMask & (swapSticks ? 2 : 1))),
              'entry hand visibility ' + selector
            );
          }
        }
        single.render({
          ...vm,
          quick: quickModel({ index: 0, candidateBar: true, performanceMode: !!panel.performanceMode }),
          spatialMenu: compact,
        });
        for (const selector of ['.entry', ...rows])
          check(getComputedStyle(get(selector)).visibility === 'hidden', 'menu leaked ' + selector);
        single.render({ ...vm, candidateBar: false });
        check(!box('.guide-divider').width, 'divider leaked into dual layout');
        for (const row of rows) {
          const rect = box(row + ' > .frost');
          near(rect.width / rect.height, 356 / 56, 'restored dual background');
        }
      }
      single.dispose();
    }
}
function checkSheet(performanceMode: boolean) {
  const root = find<HTMLElement>(document, 'main');
  const config = { performanceMode };
  const { width, height } = sheetProfile(config);
  root.style.cssText = 'position:absolute;left:0;top:0;width:' + width + 'px;height:' + height + 'px';
  let close: (() => void) | undefined, draw: ((value: unknown) => void) | undefined;
  const context = {
    config,
    slot: { mount: (fn: (root: HTMLElement) => () => void) => fn(root) },
    effect(fn: () => () => void) {
      close = fn();
    },
    bus: {
      send() {},
      on(key: string, fn: (value: unknown) => void) {
        if (key.endsWith('/menu')) draw = fn;
        return () => {};
      },
    },
  };
  // 只模拟画布真正调用的宿主接口。
  function isCanvas(value: unknown): value is { apply(ctx: typeof context): void } {
    return !!value && typeof value === 'object' && 'apply' in value && typeof value.apply === 'function';
  }
  if (!isCanvas(menuPage)) throw Error('canvas entry');
  menuPage.apply(context);
  if (!close || !draw) throw Error('canvas did not mount');
  const surface = required(root.firstElementChild);
  const bubble = required(surface.firstElementChild).getBoundingClientRect();
  const stage = required(surface.lastElementChild),
    box = stage.getBoundingClientRect();
  const menu = required(required(stage.firstElementChild).shadowRoot);
  const near = (x: number, y: number) => Math.abs(x - y) < 0.15;
  if (
    !near(bubble.width, width * 0.14) ||
    !near(bubble.height, width * 0.7) ||
    !near(box.x, width * 0.2) ||
    !near(box.right, width) ||
    !near(box.bottom, height)
  )
    throw Error('menu crop mismatch ' + width + ' ' + JSON.stringify([bubble, box]));
  for (const enabled of [false, true, false]) {
    draw({
      ticket: 1,
      dark: false,
      swapButtons: false,
      quick: quickModel({ index: 5, performanceMode: enabled }),
    });
    checkMenu(menu, width * 0.6, height / 2, width / 1000, false);
    const row = find(menu, '[data-quick-index="5"]');
    if (
      !row.classList.contains('selected') ||
      row.classList.contains('on') !== enabled ||
      row.getAttribute('aria-checked') !== String(enabled)
    )
      throw Error('stale performance switch');
  }
  draw({
    ticket: 2,
    dark: false,
    swapButtons: false,
    quick: quickModel({ index: 1, confirm: true, performanceMode }),
  });
  checkMenu(menu, width * 0.6, height / 2, width / 1000, true);
  close();
  if (root.childElementCount) throw Error('menu or bubble not released');
}
const output = find(document, 'output');
try {
  checkLayout(manifest.panel);
  checkLayout({ width: 1000, height: 800, fps: 60, performanceMode: false });
  checkLayout({ width: 800, height: 640, fps: 45, performanceMode: true });
  checkSheet(false);
  checkSheet(true);
  output.textContent = 'PASS';
} catch (e) {
  output.textContent = 'FAIL ' + String(e);
}
