const app = document.getElementById('app');
const byId = id => document.getElementById(id);
const keyGuideToggle = byId('key-guide-toggle');
const candidateToggle = byId('show-candidates');
let dualCandidateList = candidateToggle.getAttribute('aria-pressed') === 'true';
let defaultHighlight = byId('highlight').value;
const trainer = mountTrainer(app, {
  quickButton: document.getElementById('quick-key'),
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
    for (const button of document.querySelectorAll('.controls button')) button.disabled = open;
    document.querySelector('.highlight').inert = open;
    describeCandidates();
  }
});
const scope = app.firstElementChild.shadowRoot;
const main = scope.querySelector('main');
const reset = scope.querySelector('.reset');
const highlight = byId('highlight');
const restoreHighlight = byId('highlight-reset');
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
function view(scene) {
  document.body.classList.toggle('practice',!scene);
  trainer.setScene(scene);
  byId('scene').setAttribute('aria-pressed',String(scene));
  byId('practice').setAttribute('aria-pressed',String(!scene));
  main.focus({preventScroll:true});
}
byId('scene').onclick = () => view(true);
byId('practice').onclick = () => view(false);
keyGuideToggle.onclick = () => {
  const show = keyGuideToggle.getAttribute('aria-pressed') !== 'true';
  trainer.setKeyGuide(show);
  main.focus({preventScroll:true});
};
byId('scale').onclick = () => {
  const small = main.classList.toggle('small');
  byId('scale').querySelector('span').textContent = small ? '放大面板' : '缩小面板';
  byId('scale').querySelector('path').setAttribute('d','m15.5 15.5 5 5M7 10h6' + (small ? 'M10 7v6' : ''));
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
    : entry + '输入拼音，' + other + '选词或输入符号、数字') +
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
let playing = 0;
function demoLabel(running) {
  byId('demo').querySelector('span').textContent = running ? '停止演示' : '演示「你好」';
  byId('demo').querySelector('path').setAttribute('d', running ? 'M5 5h14v14H5z' : 'M6 4.5v15l13-7.5z');
}
function stopDemo() {
  if (playing) {
    playing = 0;
    demoLabel(false);
    reset.click();
  }
}
document.addEventListener('pointerdown',e=>{
  if (!e.target.closest('#demo, #bar, #swap, #swap-buttons, #key-guide-toggle, #show-candidates')) stopDemo();
},true);
document.addEventListener('keydown',e=>{if(e.isTrusted) stopDemo();},true);
window.addEventListener('blur',stopDemo);
byId('clear').onclick=()=>reset.click();
byId('demo').onclick = async () => {
  if (playing) return stopDemo();
  const token = playing = performance.now()+1;
  demoLabel(true);
  reset.click();
  const wait = t => new Promise(resolve => setTimeout(resolve,t));
  for (const code of ['Digit6','Digit4','Digit4','Digit2','Digit6','Space']) {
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
};
view(true);
