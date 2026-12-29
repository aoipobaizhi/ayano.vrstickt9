import type { AssistClient } from './adapter.ts';
import { mountTrainer } from './trainer.ts';

// 练习页用固定模板。元素缺失时在装配阶段报告。
function find<E extends Element>(root: ParentNode, selector: string): E {
  const element = root.querySelector<E>(selector);
  if (!element) throw Error('练习页缺少元素 ' + selector);
  return element;
}

export function mountPreview(assist?: AssistClient) {
  const app = find<HTMLElement>(document, '#app');
  const byId = (id: string) => find<HTMLButtonElement>(document, '#' + id);
  const highlight = find<HTMLInputElement>(document, '#highlight');
  const restoreHighlight = byId('highlight-reset');
  const keyGuideToggle = byId('key-guide-toggle');
  const language = byId('language');
  const candidateToggle = byId('show-candidates');
  let dualCandidateList = candidateToggle.getAttribute('aria-pressed') === 'true';
  let defaultHighlight = highlight.value;
  let playing = 0;
  let english = false;
  const trainer = mountTrainer(app, {
    assist,
    quickButton: byId('quick-key'),
    onLanguage(active) {
      english = active;
      language.setAttribute('aria-pressed',String(english));
      demoLabel(!!playing);
    },
    onKeyGuide(show) {
      keyGuideToggle.setAttribute('aria-pressed',String(show));
      keyGuideToggle.title = show ? '隐藏按键提示，只保留模拟语音按钮' : '显示全部按键提示';
    },
    onTheme(dark) {
      document.body.classList.toggle('dark',dark);
      defaultHighlight = getComputedStyle(document.body).getPropertyValue('--accent').trim();
      if (restoreHighlight.disabled) highlight.value = defaultHighlight;
    },
    onCandidateBar(single) {
      byId('bar').setAttribute('aria-pressed',String(single));
      describeCandidates();
      describeSticks();
    },
    onQuick(open) {
      language.disabled = open;
      for (const button of document.querySelectorAll<HTMLButtonElement>('.controls button')) button.disabled = open;
      find<HTMLElement>(document, '.highlight').inert = open;
      describeCandidates();
    }
  });
  const scope = app.firstElementChild?.shadowRoot;
  if (!scope) throw Error('练习区未挂载');
  const main = find<HTMLElement>(scope, 'main');
  const reset = find<HTMLButtonElement>(scope, '.reset');
  function applyHighlight() {
    trainer.setHighlight(highlight.value);
    restoreHighlight.disabled = false;
  }
  highlight.oninput = applyHighlight;
  highlight.onchange = () => {
    applyHighlight();
    main.focus({preventScroll:true});
  };
  restoreHighlight.onclick = () => {
    highlight.value = defaultHighlight;
    trainer.setHighlight('auto');
    restoreHighlight.disabled = true;
    main.focus({preventScroll:true});
  };
  function view(scene: boolean) {
    document.body.classList.toggle('practice',!scene);
    trainer.setScene(scene);
    byId('scene').setAttribute('aria-pressed',String(scene));
    byId('practice').setAttribute('aria-pressed',String(!scene));
    main.focus({preventScroll:true});
  }
  language.onclick = () => trainer.toggleLanguage();
  byId('scene').onclick = () => view(true);
  byId('practice').onclick = () => view(false);
  keyGuideToggle.onclick = () => {
    const show = keyGuideToggle.getAttribute('aria-pressed') !== 'true';
    trainer.setKeyGuide(show);
    main.focus({preventScroll:true});
  };
  byId('scale').onclick = () => {
    const small = main.classList.toggle('small');
    find<Element>(byId('scale'), 'span').textContent = small ? '放大面板' : '缩小面板';
    find<Element>(byId('scale'), 'path').setAttribute('d','m15.5 15.5 5 5M7 10h6' + (small ? 'M10 7v6' : ''));
    main.focus();
  };
  // 点击显示开关时保留练习区焦点，避免中断正在按住的摇杆。
  candidateToggle.onmousedown = event => event.preventDefault();
  candidateToggle.onclick = () => {
    if (candidateToggle.disabled) return;
    dualCandidateList = !dualCandidateList;
    trainer.setCandidateList(dualCandidateList);
    describeCandidates();
    main.focus({preventScroll:true});
  };
  function describeCandidates() {
    const bar = byId('bar').getAttribute('aria-pressed') === 'true';
    // 单轮盘始终显示整页，保留双轮盘原来的开关偏好。
    candidateToggle.disabled = bar || byId('quick-key').getAttribute('aria-expanded') === 'true';
    candidateToggle.setAttribute('aria-pressed',String(bar || dualCandidateList));
    candidateToggle.title = bar ? '单轮盘模式，此设置项无效'
      : dualCandidateList ? '隐藏整页候选栏，拼音仍会显示' : '显示本页全部候选词，最多 8 个';
    const swapped = byId('swap-buttons').getAttribute('aria-pressed') === 'true';
    const keys = swapped ? 'A / B' : 'X / Y';
    byId('bar').title = bar ? '切换到双轮盘模式，用摇杆选词，按右扳机确认'
      : '切换到单轮盘模式，用 ' + keys + ' 逐词选择，按右扳机确认';
    byId('swap-buttons').title = (bar ? '用 ' + keys + ' 逐词选择。' : '选词时用 ' + keys + ' 翻页。') +
      (swapped ? 'X 退格，Y 取消，长按 Y 打开快捷设置。' : 'A 退格，B 取消，长按 B 打开快捷设置。');
  }
  byId('bar').onclick = () => {
    if (playing) { playing = 0; demoLabel(false); }
    trainer.toggleBar();
  };
  function describeSticks() {
    const right = byId('swap').getAttribute('aria-pressed') === 'true';
    const bar = byId('bar').getAttribute('aria-pressed') === 'true';
    const [entry, other] = right ? ['右摇杆','左摇杆'] : ['左摇杆','右摇杆'];
    byId('swap').title = (bar ? entry + '打字，' + other + '不参与选词'
      : entry + '打字，' + other + '选词或输入符号、数字') +
      (right ? '。关闭后，' : '。开启后，') + '两个摇杆的功能互换。';
  }
  byId('swap').onclick = () => {
    if (playing) { playing = 0; demoLabel(false); }
    const switched = trainer.swap();
    byId('swap').setAttribute('aria-pressed',String(switched));
    describeSticks();
  };
  byId('swap-buttons').onclick = () => {
    if (playing) { playing = 0; demoLabel(false); }
    const switched = trainer.swapButtons();
    const toggle = byId('swap-buttons');
    toggle.setAttribute('aria-pressed',String(switched));
    describeCandidates();
  };
  function demoLabel(running: boolean) {
    find<Element>(byId('demo'), 'span').textContent = running ? '停止演示' : english ? '演示「VRChat」' : '演示「你好」';
    find<Element>(byId('demo'), 'path').setAttribute('d', running ? 'M5 5h14v14H5z' : 'M6 4.5v15l13-7.5z');
  }
  function stopDemo() {
    if (playing) {
      playing = 0;
      demoLabel(false);
      reset.click();
    }
  }
  document.addEventListener('pointerdown',e=>{
    if (e.target instanceof Element && !e.target.closest('#demo, #bar, #swap, #swap-buttons, #key-guide-toggle, #show-candidates')) stopDemo();
  },true);
  document.addEventListener('keydown',e=>{if(e.isTrusted) stopDemo();},true);
  window.addEventListener('blur',stopDemo);
  byId('clear').onclick=()=>reset.click();
  async function play() {
    if (playing) return stopDemo();
    const token = playing = performance.now()+1;
    demoLabel(true);
    reset.click();
    const wait = (t: number) => new Promise<void>(resolve => setTimeout(resolve,t));
    // 英文用两次拨动输入一个字母，依次选择字母组和大小写扇区。
    const sequence = english ? ['84','76','24','42','21','81'].join('') : '64426 ';
    for (const key of sequence) {
      const code = key === ' ' ? 'Space' : 'Digit' + key;
      // 先展示待确认的拼音和首选词，再用空格模拟右扳机。
      if (code === 'Space') await wait(900);
      for (const event of ['keydown','keyup']) {
        if (playing!==token) return;
        main.dispatchEvent(new KeyboardEvent(event,{code,bubbles:true}));
        await wait(event==='keydown' ? (code==='Space'?240:370) : 170);
      }
    }
    if (playing!==token) return;
    playing=0;
    demoLabel(false);
    main.focus();
  }
  byId('demo').onclick = () => { void play(); };
  view(true);
  return trainer;
}
