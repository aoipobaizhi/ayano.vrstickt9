// 静态界面结构。词条和搜索结果只经 textContent 写入。
export const template = `
<style>
:host{display:block;margin:0 0 16px;--ink:var(--text,#1f2630);--muted:var(--text-secondary,#687382);--rule:var(--line,#dce2e8);--paper:var(--surface,#fff);--accent:#2563ca;--soft:color-mix(in srgb,var(--accent) 9%,transparent);color:var(--ink);font:14px/1.5 "Segoe UI Variable Text","Microsoft YaHei UI",sans-serif;text-align:left;container-type:inline-size}
*{box-sizing:border-box}
[hidden]{display:none!important}
button,input{font:inherit;color:inherit}
button{background:transparent;border:1px solid var(--rule);border-radius:7px;display:inline-flex;gap:6px;align-items:center;justify-content:center;padding:6px 12px;min-height:32px;font-size:13px;font-weight:550;white-space:nowrap;cursor:pointer;line-height:1.3}
button:hover:not(:disabled){background:var(--soft);border-color:var(--accent);color:var(--accent)}
button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
button:disabled{opacity:.55;cursor:default}
.primary{color:white;background:#245fc1;border-color:transparent}
button.primary:not(:disabled):hover{background:#194c9c;color:white}
.plain{border-color:transparent;padding-inline:6px;color:var(--accent)}
.danger{color:#c34f43}
svg{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
h2,h3,p{margin:0}
h2{font-size:19px;line-height:1.5;letter-spacing:.02em}
h3{font-size:16px}
header,.row,.grow,.switch,.controls,.tabs,form,.notice,.end{display:flex;align-items:center;gap:10px;min-width:0}
header{justify-content:space-between;padding:4px 0 12px}
header p,.sub,.notice,.end,.source{color:var(--muted);font-size:12px;line-height:1.6}
header svg{width:20px;height:20px}
.head-icon{display:grid;place-items:center;color:var(--accent);background:var(--soft);width:39px;height:39px;border-radius:11px;flex:none}
.shell{background:var(--paper);border:1px solid var(--rule);border-radius:12px;overflow:hidden}
.controls{justify-content:space-between;gap:4px;flex-wrap:wrap;padding:7px 14px 0;border-bottom:1px solid var(--rule)}
.tabs{gap:18px}
.tabs button{border:0;border-bottom:2px solid transparent;border-radius:0;color:var(--muted);font-size:14px;padding:7px 1px 11px;min-height:41px}
.tabs button[aria-pressed=true]{border-color:var(--accent);color:var(--accent);font-weight:700}
.tabs button:disabled{opacity:1}
.controls>.plain{margin-bottom:5px}
.tools{padding:14px 16px 10px}
form{gap:8px}
input{min-width:0;width:100%;flex:1;border:1px solid var(--rule);background:transparent;padding:8px 11px;min-height:37px;line-height:1.35;border-radius:7px;caret-color:var(--accent);user-select:text}
input::placeholder{color:var(--muted);opacity:.88}
.search{position:relative;display:flex;align-items:center;min-width:0;flex:1}
.search>svg{position:absolute;left:11px;color:var(--muted)}
.search>input{padding-left:34px}
#filter{width:100%}
#custom{padding-bottom:13px;border-bottom:1px solid var(--rule);margin-bottom:13px}
#custom form{align-items:flex-end}
label{flex:1;min-width:0;color:var(--muted);font-size:12px}
label input{display:block;font-size:14px;color:var(--ink);margin-top:4px}
label+label{flex:1.35}
form button{min-height:37px}
#encoded{padding-top:5px}
#heading{margin-bottom:12px}
#heading .controls{padding:0;border:0}
#results{max-height:360px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:0 16px 3px}
.row{padding:12px 0;min-height:60px}
.row+.row{border-top:1px solid var(--rule)}
.grow{flex:1}
.copy{min-width:0;flex:1}
.name{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:14px;font-weight:630;overflow-wrap:anywhere}
.badge{font-weight:500;font-size:11px;padding:2px 6px;border-radius:5px;letter-spacing:.02em;background:var(--soft);color:var(--accent)}
.active{background:color-mix(in srgb,#29976c 12%,transparent);color:#21815b}
.sub{overflow-wrap:anywhere;margin-top:2px}
.codes{font:12px/1.4 "Cascadia Mono",Consolas,monospace;color:var(--accent);letter-spacing:.035em}
.switch{gap:6px;flex-wrap:wrap;justify-content:flex-end}
.link{padding-inline:6px;border-color:transparent;color:var(--accent)}
.empty{text-align:center;padding:27px 12px 35px;color:var(--muted)}
.empty b{font-size:15px;color:var(--ink);display:block;margin-bottom:6px}
.end{border-top:1px solid var(--rule);padding:11px 16px;align-items:flex-start;background:color-mix(in srgb,var(--ink) 2%,transparent);overflow-wrap:anywhere}
.end>svg{margin-top:2px}
.notice{margin:0 16px 5px;padding:8px 10px;background:var(--soft);border-radius:7px;color:var(--accent)}
.notice.error{color:#bb4a37;background:color-mix(in srgb,#d75640 9%,transparent)}
.notice.wait:before{content:"";width:12px;height:12px;border-radius:50%;border:2px solid currentColor;border-left-color:transparent;animation:spin 1s linear infinite;flex:none}
@keyframes spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.notice.wait:before{animation:none}}
@container(max-width:480px){
 .row{align-items:flex-start;flex-wrap:wrap;gap:7px}
 .row>.copy{flex:1 0 100%}.row>.switch{width:100%;justify-content:flex-end}
 .tabs{gap:11px}.controls{padding-inline:12px}.head-icon{display:none}
 .tools,#results,.end{padding-inline:12px}
 #custom form{flex-wrap:wrap}#custom label{flex:1 0 40%}
 .tabs button{font-size:13px}
}
@container(max-width:340px){header p{font-size:11px}.tabs{width:100%;justify-content:space-between}.controls>.plain{margin-left:auto}.switch{gap:3px}button{padding:6px 9px}}
</style>
<header>
  <div class="grow"><span class="head-icon"><svg viewBox="0 0 24 24"><path d="M4 4v16M8 4v16M13 5v15M16 4l5 15M4 8h4M4 16h4"/></svg></span>
    <div><h2>词库管理</h2><p id="summary">搜索网络词库，或单独添加常用词</p></div></div>
  <button id="toggle" aria-expanded="false">管理词库</button>
</header>
<section class="shell" hidden>
  <div class="controls">
    <div class="tabs"><button data-tab="catalog">词库目录</button><button data-tab="installed">已添加</button><button data-tab="mine">自选词</button></div>
    <button class="plain" id="refresh"><svg viewBox="0 0 24 24"><path d="M4 10a8 8 0 0 1 14-4l2 3M20 4v5h-5M20 14a8 8 0 0 1-14 4l-2-3M4 20v-5h5"/></svg>刷新目录</button>
  </div>
  <div class="tools">
    <div id="custom" hidden>
      <form id="addWord">
        <label>词语<input id="word" autocomplete="off" maxlength="8" required placeholder="星狐小窝"></label>
        <label>拼音，每字用空格分开<input id="spelling" autocomplete="off" spellcheck="false" maxlength="64" required placeholder="xing hu xiao wo"></label>
        <button type="submit" class="primary">添加词条</button>
      </form>
      <p id="encoded" class="sub"></p>
    </div>
    <div id="heading" hidden>
      <div class="controls"><button class="plain" id="back">‹ 返回</button><h3></h3><div class="switch"></div></div>
      <p class="source"></p>
    </div>
    <form id="filter">
      <span class="search"><svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg><input type="search" id="query" autocomplete="off" maxlength="48" aria-label="搜索词库"></span>
      <button class="primary" type="submit" id="go">查词</button>
    </form>
  </div>
  <div id="status" class="notice" hidden role="status" aria-live="polite"></div>
  <div id="results" aria-label="词库列表"></div>
  <div class="end"><svg viewBox="0 0 24 24"><path d="M5 5l7-3 7 3v7q0 6-7 10-7-4-7-10zM9 12l2 2 4-5"/></svg><p id="hint"></p></div>
</section>`;
