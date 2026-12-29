import { previewDom, required, find } from './browser-fixture.ts';

const output = document.createElement('output');
document.body.prepend(output);
output.hidden = true;
function check(value: unknown, what: string) { if (!value) throw Error(what); }
const step = () => new Promise<void>(resolve => setTimeout(resolve, 30));

try {
  const calls: string[] = [];
  window.fetch = async (url, options) => {
    const path = String(url);
    calls.push(path);
    check(!path.includes('?') && options?.credentials === 'omit', '请求携带外部参数');
    return new Response(path.endsWith('extra-dicts.json') ? '[{"id":"fangyan","name":"方言"}]' :
      '# public\n---\nname: test\n...\n星狐小窝\txīng hú xiǎo wō\t10\n星狐小房间\txing hu xiao fang jian\t2\n');
  };
  const { main, hud, byId, reset } = previewDom();
  const text = (id: string) => find(hud, '#' + id).textContent ?? '';
  const type = (code: string) => {
    for (const type of ['keydown', 'keyup']) main.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  };
  const enter = async (code: string) => {
    for (const digit of code) type('Digit' + digit);
    await step();
  };
  await enter('64426');
  type('Space');
  await step();
  check(text('draft') === '你好' && text('composition') === '联想', '缺少联想 ' + text('composition') + text('draft'));
  type('Backspace');
  check(text('draft') === '你好' && text('composition') === '', '首次退格误删');
  type('Backspace');
  check(text('draft') === '你', '再次退格未删除');
  reset.click();
  await enter('336496');
  type('Space');
  await step();
  check(text('strip').includes('一下'), '候选栏没有续词');
  type('Space');
  await step();
  check(text('draft') === '等我一下', '联想未上屏');
  reset.click();
  byId('open-assist').click();
  await step();
  const root = required(byId('books-host').shadowRoot);
  const q = (s: string) => find<HTMLInputElement>(root, s);
  const all = (s: string) => [...root.querySelectorAll<HTMLButtonElement>(s)];
  const change = (s: string, value: string) => {
    q(s).value = value;
    q(s).dispatchEvent(new Event('input', { bubbles: true }));
  };
  const tap = async (label: string) => {
    const el = all('button').find(x => x.textContent === label && !x.closest('[hidden]') && !x.disabled);
    required(el, label + ' ' + q('#status').textContent).click();
    await step();
  };
  check(q('#results').scrollWidth <= q('#results').clientWidth + 1, '列表溢出');
  check(calls.length === 0 && all('.row').length === 14, '初始目录和按键不得下载');
  change('#query', '方言');
  check(all('.row').length === 1 && calls.length === 0, '目录本地筛选');
  await tap('查词');
  check(calls.length === 1 && calls[0]?.endsWith('/fangyan.dict.yaml'), '来源错误');
  change('#query', '星狐小窝');
  q('#query').dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit9', composed: true, bubbles: true }));
  find<HTMLFormElement>(root, '#filter').requestSubmit();
  await step();
  check(all('.row').length === 1 && q('.codes').textContent === '946448942696' && !text('draft'), '关键词检索错误');
  for (const label of ['加到自选词', '添加整库', '停用', '启用', '移除', '先保留', '移除', '确认移除', '自选词']) await tap(label);
  check(all('.row').length === 1 && q('.codes').textContent === '946448942696', '移除整库后没有保留收藏词');
  change('#word', '云野');
  change('#spelling', 'yun ye');
  check(q('#encoded').textContent?.includes('98693'), '九键编码错误');
  find<HTMLFormElement>(root, '#addWord').requestSubmit();
  await step();
  check(all('.row').length === 2, '手动添加词条失败');
  byId('return-input').click();
  await step();
  await enter('946448942696');
  check(text('strip').includes('星狐小窝'), '未显示自选词候选');
  type('Space');
  await step();
  check(text('draft') === '星狐小窝', '自选词应只插入一次');
  byId('language').click();
  await enter('24');
  check(text('draft') === '星狐小窝C' && !text('composition'), '英文应直接插入，不触发拼音联想');
  byId('language').click();
  await enter('946448942696');
  check(text('strip').includes('星狐小窝'), '切回中文后必须保留自选词');
  type('Space');
  await step();
  check(text('draft') === '星狐小窝C星狐小窝', '混输后自选词应能正常上屏');
  reset.click();
  byId('open-assist').click();
  for (const field of ['context', 'learning', 'lexicons']) byId('assist-' + field).click();
  await tap('移除');
  await tap('确认移除');
  check(all('.row').length === 1, '无法移除自选词');
  await tap('词库目录');
  await tap('刷新目录');
  check(calls.length === 2 && calls[1]?.endsWith('extra-dicts.json'), '不应提交关键词');
  byId('return-input').click();
  await step();
  await enter('64426');
  type('Space');
  await step();
  check(text('draft') === '你好' && text('composition') === '', '全关后还在显示联想');
  type('Backspace');
  check(text('draft') === '你', '全关后应直接退格');
  output.textContent = 'PASS';
} catch (error) { output.textContent = 'FAIL ' + String(error); }
