// 生成可离线打开的浏览器回归页，使用模拟的 FoxPanel 插槽和键盘服务。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import '../tools/build-vrstick-demo.mjs';
const panel = readFileSync(new URL('../ayano.vrstickt9/src/desktop-v1/panel.js', import.meta.url), 'utf8');
async function run(component) {
  const result = document.querySelector('output');
  const root = document.querySelector('main');
  const actions = [];
  let cleanup, frameTick, now = 0;
  window.requestAnimationFrame = fn => { frameTick = fn; return 1; };
  window.cancelAnimationFrame = () => { frameTick = null; };
  window.onerror = message => { result.textContent = 'FAIL ' + message; };
  component.apply({
    panel: { visible: true },
    kb: { act(action) { actions.push(action); } },
    effect(fn) { cleanup = fn(); },
    slot: { mount(fn) { return fn(root); } }
  });
  const scope = root.firstChild.shadowRoot;
    try {
      const state = () => scope.VRStickIME.getState();
      const check = (ok, label) => { if (!ok) throw Error(label + JSON.stringify(state())); };
      const tick = (dt = 17) => frameTick(now += dt);
      const key = (code, down) => scope.activeElement.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', {code, bubbles:true}));
      function push(...keys) {
        keys.forEach(k => key(k, true));
        tick();
        keys.forEach(k => key(k, false));
        tick();
        tick(); // 切盘或上屏后，下一帧检测到回中才解除锁定。
      }
      tick();
      for (const k of 'DAAWD') push('Key' + k);
      check(state().draft === '64426' && state().candidates[0]?.word === '你好', 'T9');
      push('ArrowUp');
      check(state().output === '你好', 'candidate');
      scope.getElementById('transfer').click();
      await Promise.resolve();
      check(actions.length === 1 && actions[0].kind === 'text' && actions[0].text === '你好' && !state().output, 'write');
      push('KeyW', 'KeyA');
      check(state().wheel === 'symbol', 'symbol');
      push('ShiftLeft', 'KeyW');
      check(state().wheel === 't9', 'return');
      key('KeyW', true); key('KeyA', true); tick(); tick(2600);
      key('KeyW', false); key('KeyA', false); tick(); tick();
      check(state().wheel === 'digit', 'digit');
      push('KeyW');
      check(state().output === '0', 'zero');
      push('Backspace');
      check(!state().output, 'backspace');
      scope.VRStickIME.reset();
      const pad = { id: 'Test', mapping: 'standard', index: 0, axes: [0,0,0,0], buttons: [{pressed:false}] };
      Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
      tick();
      for (const x of [1, -1]) {
        pad.axes[0] = x; tick();
        pad.axes[0] = 0; tick(); tick();
      }
      check(state().draft === '64', 'gamepad left');
      pad.axes[3] = -1; tick();
      pad.axes[3] = 0; tick(); tick();
      check(state().output === '你', 'gamepad right');
      pad.buttons[0].pressed = true; tick();
      check(!state().output, 'gamepad A');
      for (const digit of '64') {
        const cell = scope.querySelector('.t9-cell[data-key="' + digit + '"]');
        cell.dispatchEvent(new PointerEvent('pointerdown'));
        cell.dispatchEvent(new PointerEvent('pointerup'));
        cell.click();
        tick();
      }
      check(state().draft === '64', 'board click');
      scope.querySelector('.cand').click();
      tick();
      check(state().output === '你' && !state().draft, 'candidate click');
      push('Digit6');
      push('Numpad4');
      check(state().draft === '64', 'digit keys');
      cleanup();
      if (root.firstChild || frameTick || scope.VRStickIME) throw Error('unmount');
      result.textContent = 'PASS';
    } catch (error) { result.textContent = 'FAIL ' + error.stack; }
}
mkdirSync('dist', { recursive: true });
writeFileSync('dist/vrstick-test.html', `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="frame-src 'none'; child-src 'none'"><output>WAIT</output>
<main style="width:1440px;height:1080px"></main><script type="module">
${panel.replace('export default {', 'const component = {')}
(${run})(component);
</script>`);
