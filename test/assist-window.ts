import { createApp, h, ref, nextTick, type Component } from 'vue';
import plugin from '../ayano.inputassist/src/window.ts';
import { channel, resultChannel, readJob, type Job } from '../ayano.inputassist/src/book-protocol.ts';
import { catalog } from '../ayano.inputassist/src/catalog.ts';
import { required, find } from './browser-fixture.ts';

function check(value: unknown, message: string) { if (!value) throw Error(message); }
const delay = () => new Promise<void>(resolve => setTimeout(resolve, 25));
const out = find(document, 'output');
try {
  const id = ref('another.panel'), frame = find<HTMLElement>(document, 'main');
  const sections = {}, commands: Job[] = [];
  let component: Component | undefined, receive: ((data: unknown) => void) | undefined, cleared = 0;
  const ctx = {
    id: plugin.name,
    inject(names: string[], callback: (context: object) => void) {
      check(names[0] === 'components', '组件服务名不符');
      callback(this);
    },
    components: { sections },
    window: {
      add(feed: unknown, section: { order: number; component: Component }) {
        check(feed === sections && section.order < 0, '插槽登记错误');
        component = section.component;
      },
    },
    bus: {
      on(key: string, fn: (value: unknown) => void) {
        check(key === resultChannel(plugin.name), '接收频道不符');
        receive = fn;
        return () => { receive = undefined; cleared++; };
      },
      send(key: string, message: unknown) {
        check(key === channel(plugin.name), '请求频道不符');
        const job = required(readJob(message));
        commands.push(job);
        receive?.({ id: 'out-of-order', ok: false, error: '不相关消息' });
        receive?.(job.op === 'search' ? { id: job.id, ok: true, hits: [], more: false } :
          { id: job.id, ok: true, books: catalog(), installed: [] });
      },
    },
  };
  // 只提供窗口入口实际依赖的接口。
  const entry: unknown = plugin.apply;
  if (typeof entry !== 'function') throw Error('窗口缺少入口');
  Reflect.apply(entry, plugin, [ctx]);
  const app = createApp({ render: () => h(required(component), { id: id.value }) });
  app.mount(frame);
  check(!frame.querySelector('div') && !receive, '不应在其他组件显示设置');
  id.value = plugin.name;
  await nextTick();
  const ui = required(frame.firstElementChild?.shadowRoot);
  check(find<HTMLElement>(ui, 'section').hidden && !commands.length, '折叠时不应读取词条');
  find<HTMLButtonElement>(ui, '#toggle').click();
  await delay();
  check(commands[0]?.op === 'list' && ui.querySelectorAll('.row').length === 15, '非预期的词库目录');
  for (const width of [680, 420, 320]) {
    frame.style.width = width + 'px';
    for (const box of ui.querySelectorAll('section,.row,.controls')) {
      check(box.scrollWidth <= box.clientWidth + 1, '窗口溢出 ' + width);
    }
  }
  find<HTMLButtonElement>(ui, '[data-tab=mine]').click();
  await delay();
  find<HTMLInputElement>(ui, '#word').value = '星狐';
  find<HTMLInputElement>(ui, '#spelling').value = 'xing hu';
  find<HTMLFormElement>(ui, '#addWord').requestSubmit();
  await delay();
  check(commands.some(m => m.op === 'save' && m.word === '星狐'), '添加操作未到达组件');
  id.value = 'another.panel';
  await nextTick();
  check(!receive && cleared === 1 && !frame.firstElementChild, '离开时应清理订阅');
  app.unmount();
  out.textContent = 'PASS';
} catch (error) { out.textContent = 'FAIL ' + String(error); }
