import { previewDom, required, find as element } from './browser-fixture.ts';
type Point = [number, number];

const test = async () => {
  const result = document.createElement('output');
  document.body.prepend(result);
  result.style.display = 'none';
  try {
    const check = (condition: unknown, what: string) => {
      if (!condition) throw Error(what);
    };
    const { main, stage, scope, hud, byId } = previewDom();
    const find = (selector: string) => element<SVGGraphicsElement>(hud, selector);
    const point = (selector: string): Point => {
      const m = required(find(selector).getScreenCTM());
      return [m.e, m.f];
    };
    const near = ([x, y]: Point, [u, v]: Point) => Math.hypot(x - u, y - v) < 1;
    const follow = element<HTMLInputElement>(scope, '#follow-hands');
    check(!follow.checked, 'fixed wheels by default');
    stage.style.transition = 'none';
    await document.fonts.ready;
    const initialY = point('#voice-key')[1];
    follow.click();
    check(follow.checked && point('#voice-key')[1] >= initialY, 'controller mode lowers editor');
    const unit = stage.getBoundingClientRect().width / 800;
    const fire = (type: string, [clientX, clientY]: Point, id = 5) =>
      stage.dispatchEvent(
        new PointerEvent(type, { clientX, clientY, pointerId: id, button: 0, bubbles: true })
      );
    const drag = (selector: string, direction: number, dy: number) => {
      const [x, y] = point(selector);
      const dx = (main.clientWidth - stage.clientWidth > 200 ? 94 : 14) * direction;
      const start: Point = [x + direction * 165 * unit, y];
      const end: Point = [start[0] + dx * unit, y + dy * unit];
      fire('pointerdown', start);
      fire('pointermove', end);
      fire('pointerup', end);
      const now = point(selector);
      check(near(now, [x + dx * unit, y + dy * unit]), selector + ' translation');
      return now;
    };
    const key = (code: string, type: string) =>
      main.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
    const hold = async (code: string) => {
      key(code, 'keydown');
      await new Promise((resolve) => setTimeout(resolve, 740));
    };
    const editor = point('#voice-key'),
      left = point('.choices'),
      right = point('.entry');
    const guide = '.key-guide [data-hand=left]';
    const [gx, gy] = point(guide);
    const movedLeft = drag('.choices', -1, -85);
    check(near(point(guide), [gx + movedLeft[0] - left[0], gy + movedLeft[1] - left[1]]), 'left guide');
    check(near(point('.entry'), right), 'left movement independent');
    const movedRight = drag('.entry', 1, -42);
    check(
      near(point('.choices'), movedLeft) && near(point('#voice-key'), editor),
      'right movement independent'
    );
    check(!find('#draft').textContent && !find('#composition').textContent, 'moving hands does not type');
    await hold('ArrowUp');
    check(
      find('#layer-bubble').getBoundingClientRect().width && near(point('#layer-bubble'), point('.choices')),
      'bubble centered after movement'
    );
    key('ArrowUp', 'keyup');
    fire('pointerdown', movedRight);
    fire('pointerup', movedRight);
    check(find('#composition').textContent === '5', 'dragged wheel hit target');
    await hold('KeyB');
    key('KeyB', 'keyup');
    check(
      find('#quick').getBoundingClientRect().width && find('#editor').getBoundingClientRect().width,
      'menu and editor'
    );
    for (const selector of ['.entry', '.choices', '#preedit', '#strip', '.key-guide [data-hand]']) {
      check(
        !find(selector).getBoundingClientRect().width ||
          getComputedStyle(find(selector)).visibility === 'hidden',
        'hidden behind menu ' + selector
      );
    }
    key('KeyB', 'keydown');
    key('KeyB', 'keyup');
    check(near(point('.choices'), movedLeft) && near(point('.entry'), movedRight), 'positions persist');
    byId('swap').click();
    check(
      near(point('.entry'), movedLeft) && near(point('.choices'), movedRight),
      'positions follow hand on swap'
    );
    byId('practice').click();
    byId('scene').click();
    check(near(point('.entry'), movedLeft), 'positions survive practice');
    follow.click();
    check(
      !follow.checked && !find('.entry').style.translate && !find('.choices').style.translate,
      'restore fixed layout'
    );
    follow.click();
    check(near(point('.entry'), movedLeft), 'follow toggle preserves previous hand positions');
    element<HTMLButtonElement>(scope, '.move-help button').click();
    check(near(point('.choices'), right) && near(point('.entry'), left), 'reset positions');
    check(find('#composition').textContent === '5', 'reset keeps composition');
    byId('bar').click();
    const verifyRows = (where: string) => {
      const [x, y] = point('.entry');
      const scale = stage.getBoundingClientRect().width / 800;
      for (const [hand, offset] of [
        ['left', 205],
        ['right', 261],
      ] as const) {
        check(
          near(point('.key-guide [data-hand=' + hand + ']'), [x, y + offset * scale]),
          where + ' ' + hand + ' row'
        );
      }
    };
    check(near(point('.entry'), [left[0], left[1] - 11 * unit]), 'single wheel follows left hand');
    verifyRows('single wheel');
    const moved = drag('.entry', -1, -70);
    verifyRows('after drag');
    const tap = (code: string) => {
      key(code, 'keydown');
      key(code, 'keyup');
    };
    const toggleQuickMode = async (expected: boolean) => {
      await hold('KeyB');
      key('KeyB', 'keyup');
      tap('ArrowUp');
      tap('ArrowUp');
      const row = find('[data-quick-index="4"]');
      check(
        row.classList.contains('selected') && row.classList.contains('on') !== expected,
        'quick reflects current mode'
      );
      tap('KeyA');
      tap('KeyB');
      check(byId('bar').getAttribute('aria-pressed') === String(expected), 'external mode follows quick');
    };
    await toggleQuickMode(false);
    check(
      near(point('.entry'), [moved[0], moved[1] + 11 * unit]) && near(point('.choices'), right),
      'quick switch restores independent hands'
    );
    await toggleQuickMode(true);
    check(
      near(point('.entry'), moved) && find('#composition').textContent === '5',
      'quick switch restores single wheel and pinyin'
    );
    verifyRows('after quick switch');
    byId('swap').click();
    check(near(point('.entry'), [right[0], right[1] - 11 * unit]), 'single wheel follows right hand');
    verifyRows('after swap');
    byId('swap').click();
    check(near(point('.entry'), moved), 'single wheel restores hand position');
    follow.click();
    const rect = stage.getBoundingClientRect();
    check(
      near(point('.entry'), [rect.left + rect.width / 2, rect.top + (427 * rect.width) / 800]),
      'single wheel centered in fixed mode'
    );
    verifyRows('fixed mode');
    result.textContent = 'PASS';
  } catch (error) {
    result.textContent = 'FAIL ' + String(error);
  }
};
await test();
