import { catalog, matchBooks, entryOf, type Book, type Installed, type Entry } from './catalog.ts';
import type { BookCommand, Change, Dispatch, Report } from './book-protocol.ts';
import { template } from './book-template.ts';

interface Options { expanded?: boolean; demo?: boolean; onClose?: () => void }

export function mountBooks(root: HTMLElement, request: Dispatch, { expanded = false, demo = false, onClose }: Options = {}) {
  const ui = root.shadowRoot ?? root.attachShadow({ mode: 'open' });
  const doc = root.ownerDocument;
  ui.innerHTML = template;
  function $(selector: string) {
    const el = ui.querySelector<HTMLElement>(selector);
    if (!el) throw Error('词库管理缺少元素 ' + selector);
    return el;
  }
  function field(name: string) {
    const el = $(name);
    if (!(el instanceof HTMLInputElement)) throw Error('词库输入框无效');
    return el;
  }
  const tabs = [...ui.querySelectorAll<HTMLButtonElement>('[data-tab]')];
  const results = $('#results'), input = field('#query'), shell = $('.shell'), status = $('#status');
  const word = field('#word'), spelling = field('#spelling');
  const collected = new Set<string>();
  let books = catalog(), installed: Installed[] = [], hits: Entry[] = [];
  let tab = 'catalog', selected = '', filter = '', more = false;
  let busy = false, closed = false, confirming = '', initial = true;
  const saved = (id: string) => installed.find(b => b.id === id);
  const book = (id: string) => books.find(b => b.id === id);

  function tag<T extends keyof HTMLElementTagNameMap>(parent: HTMLElement, name: T, cls: string, text?: string) {
    const el = doc.createElement(name);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    parent.append(el);
    return el;
  }
  function button(parent: HTMLElement, label: string, fn: () => void, cls = '') {
    const el = tag(parent, 'button', cls, label);
    el.type = 'button';
    el.disabled = busy;
    el.onclick = fn;
  }
  function note(text = '', kind = '') {
    status.hidden = !text;
    status.className = 'notice ' + kind;
    status.textContent = text;
  }
  function setBusy(value: boolean) {
    busy = value;
    ui.querySelectorAll<HTMLButtonElement | HTMLInputElement>('section button,section input').forEach(el => {
      el.disabled = value;
    });
    results.setAttribute('aria-busy', String(value));
  }
  const counter = (n: number) => n.toLocaleString('en-US');
  function summary() {
    const n = installed.filter(b => b.id !== 'mine' && b.enabled).length;
    const count = saved('mine')?.count ?? 0;
    $('#summary').textContent = '已启用 ' + n + ' 个词库 · 自选 ' + counter(count) + ' 词';
  }
  async function run(message: BookCommand, wait: string, done: (result: Report) => void | Promise<void>) {
    if (busy || closed) return;
    setBusy(true);
    confirming = '';
    note(wait, 'wait');
    try {
      const result = await request(message);
      if (closed) return;
      if (result.books && result.installed) {
        books = result.books;
        installed = result.installed;
        summary();
      }
      note(result.note);
      await done(result);
    } catch (error) {
      if (!closed) note(error instanceof Error ? error.message : '操作失败，请重试。', 'error');
    } finally {
      if (!closed) setBusy(false);
    }
  }
  function updateCode() {
    const row = entryOf(word.value, spelling.value);
    $('#encoded').textContent = row ? '对应九键编码  ' + row.code : '可添加 1 至 8 个汉字，支持带声调拼音。';
  }
  function confirmRemove(parent: HTMLElement, key: string, fn: () => void) {
    if (confirming === key) {
      button(parent, '先保留', () => { confirming = ''; render(); });
      button(parent, '确认移除', fn, 'danger');
    } else button(parent, '移除', () => { confirming = key; render(); }, 'danger');
  }
  function showHits(result: Report) {
    hits = result.hits ?? [];
    more = !!result.more;
  }
  async function change(op: Change, meta: { id: string } | null, payload: Omit<BookCommand, 'op'> = {}) {
    const id = meta?.id;
    const label = op === 'add' || op === 'update' ? '正在读取并建立本地索引，大词库可能需要几十秒…' : '正在保存…';
    await run({ op, ...(id ? { book: id } : {}), ...payload }, label, async () => {
      if (op === 'remove' && selected === id) { selected = ''; input.value = filter; hits = []; }
      if (op === 'save' && tab === 'mine') {
        word.value = ''; spelling.value = ''; updateCode(); input.value = '';
      }
      const key = payload.word + '/' + payload.code;
      if (op === 'save') collected.add(key);
      if (op === 'forget') collected.delete(key);
      if (tab === 'mine') {
        const next = await request({ op: 'search', book: 'mine', query: input.value });
        if (closed) return;
        showHits(next);
      }
      render();
    });
  }
  function actions(parent: HTMLElement, b: Book, allowLookup: boolean) {
    const existing = saved(b.id);
    if (allowLookup) button(parent, '查词', () => openBook(b), 'link');
    if (!existing) {
      button(parent, allowLookup ? '添加' : '添加整库', () => void change('add', b), 'primary');
    } else {
      button(parent, existing.enabled ? '停用' : '启用', () => void change('enable', b, { enabled: !existing.enabled }));
      if (!allowLookup && !b.archived) button(parent, b.local ? '重载' : '更新', () => void change('update', b));
      confirmRemove(parent, b.id, () => void change('remove', b));
    }
  }
  function search() {
    const id = selected || 'mine', b = book(id);
    results.scrollTop = 0;
    const wait = b && !b.local && !saved(id) ? '正在读取「' + b.name + '」，下载后在本机查找…' : '正在查找…';
    void run({ op: 'search', book: id, query: input.value.trim() }, wait, result => {
      showHits(result);
      render();
    });
  }
  function openBook(b: Book) {
    filter = input.value;
    selected = b.id;
    hits = [];
    input.value = '';
    more = false;
    confirming = '';
    render();
    search();
  }
  function render(){
    const scrolled=results.scrollTop;
    const browse=!selected&&tab!=='mine';
    const b=book(selected);
    $('#heading').hidden=!b;
    $('#custom').hidden=tab!=='mine';
    $('#refresh').hidden=!browse||tab!=='catalog';
    $('#go').hidden=browse;
    input.placeholder=browse?(tab==='catalog'?'搜索网络词库，如方言、雾凇、网络用语':'搜索已添加的词库'):'输入汉字、拼音或九键编码';
    input.setAttribute('aria-label',input.placeholder);
    for(const t of tabs)t.setAttribute('aria-pressed',String(t.dataset['tab']===tab));
    if(b) {
      $('#heading h3').textContent=b.name;
      $('.source').textContent=b.origin+' · '+(b.repository??'本机附带')+(b.size?' · '+b.size:'');
      const area=$('#heading .switch');area.replaceChildren();actions(area,b,false);
    }
    results.replaceChildren();
    if (browse) {
      const filtered=matchBooks(books,input.value).filter(b=>tab!=='installed'||saved(b.id));
      for(const b of filtered) {
        const row=tag(results,'div','row');
        const copy=tag(row,'div','copy'),name=tag(copy,'div','name',b.name);
        const current=saved(b.id);
        if(current)tag(name,'span','badge'+(current.enabled?' active':''),current.enabled?'已启用':'已停用');
        else tag(name,'span','badge',b.origin);
        const meta=current?b.origin+' · '+counter(current.count)+' 词':[b.tags,b.size].filter(Boolean).join(' · ');
        tag(copy,'div','sub',meta);
        actions(tag(row,'div','switch'),b,true);
      }
      if(!filtered.length)empty(tab==='installed'&&!input.value?'尚未添加整库':'没有匹配的词库','在「词库目录」按名称筛选，点「查词」可搜索库内的词语。');
    } else {
      for(const r of hits) {
        const row=tag(results,'div','row'),copy=tag(row,'div','copy');
        const name=tag(copy,'div','name',r.word);
        tag(name,'span','codes',r.code);
        tag(copy,'div','sub',r.pinyin);
        const area=tag(row,'div','switch');
        if(tab==='mine')confirmRemove(area,r.word+r.code,()=>void change('forget',{id:'mine'},r));
        else if(collected.has(r.word + '/' + r.code)) tag(area,'span','badge active','已收录');
        else button(area,'加到自选词',()=>void change('save',null,r));
      }
      if(!hits.length)empty(tab==='mine'&&!input.value?'还没有自选词':'暂无词条','可用汉字、全拼、九键编码查找，也可在「自选词」里手动添加。');
      if(more)tag(results,'p','empty','仅显示前 24 条，请输入更精确的关键词。');
    }
    $('#hint').textContent=(demo?'网页体验只在本页生效，刷新即清空。':'')+
      (tab==='mine'?'自选词按完整拼音优先显示，与自动学习记录分开保存。':
      '查词、添加和更新时按需读取公开词表。关键词在本机匹配，打字时不联网。');
    results.scrollTop=scrolled;
  }
  function empty(title: string, message: string) {
    const el = tag(results, 'div', 'empty');
    tag(el, 'b', '', title);
    tag(el, 'p', '', message);
  }
  function selectTab(next: string) {
    selected = '';
    tab = next;
    input.value = filter = '';
    hits = [];
    more = false;
    confirming = '';
    note();
    results.scrollTop = 0;
    render();
    if (tab === 'mine') search();
  }
  function toggle() {
    shell.hidden = !shell.hidden;
    $('#toggle').textContent = shell.hidden ? '管理词库' : '收起词库';
    $('#toggle').setAttribute('aria-expanded', String(!shell.hidden));
    if (!shell.hidden && initial) void run({ op: 'list' }, '正在读取本机词库…', () => { initial = false; render(); });
  }
  $('#toggle').onclick = toggle;
  $('#back').onclick = () => { selected = ''; input.value = filter; confirming = ''; note(); render(); };
  $('#refresh').onclick = () => void run({ op: 'refresh' }, '正在同步万象的公开目录…', () => {
    render();
    note('已更新目录，共 ' + books.filter(b => !b.local && !b.archived).length + ' 个网络词库。');
  });
  for (const t of tabs) t.onclick = () => selectTab(t.dataset['tab'] ?? 'catalog');
  input.oninput = () => {
    if (!selected && tab !== 'mine') { results.scrollTop = 0; confirming = ''; note(); render(); }
  };
  input.addEventListener('search', () => { if (!input.value && (selected || tab === 'mine')) search(); });
  $('#filter').onsubmit = e => { e.preventDefault(); if (selected || tab === 'mine') search(); else render(); };
  word.oninput = spelling.oninput = updateCode;
  $('#addWord').onsubmit = e => {
    e.preventDefault();
    const row = entryOf(word.value, spelling.value);
    if (!row) return note('请检查汉字和拼音，每字一个拼音，用空格分开。', 'error');
    void change('save', null, row);
  };
  updateCode();
  if (expanded) toggle();
  if (onClose) {
    $('#toggle').textContent = '返回输入';
    $('#toggle').removeAttribute('aria-expanded');
    $('#toggle').onclick = onClose;
  }
  return () => { closed = true; ui.replaceChildren(); };
}
