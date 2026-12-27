import { defineComponent, h, onBeforeUnmount, onMounted, ref } from 'vue';
import type { BusService, WindowContext } from '@konkon-lab/foxpanel-sdk';
import { record } from '../../components/_shared/assist.ts';
import { channel, isResult, resultChannel, type Dispatch, type Report } from './book-protocol.ts';
import { mountBooks } from './book-pane.ts';
import { schedule, type Schedule } from './clock.ts';

interface Pending {
  id: string;
  cancel(): void;
  resolve(result: Report): void;
  reject(reason: Error): void;
}

export function bookRemote(bus: BusService, owner: string, later: Schedule = schedule) {
  let pending: Pending | undefined, seq = 0, closed = false;
  const prefix = crypto.randomUUID() + '-';
  function finish(value: unknown) {
    if (!pending || !isResult(value) || pending.id !== value.id) return;
    const current = pending;
    pending = undefined;
    current.cancel();
    if (value.ok) current.resolve(value);
    else current.reject(Error(value.error));
  }
  const off = bus.on(resultChannel(owner), finish);
  const request: Dispatch = message => {
    if (closed) return Promise.reject(Error('页面已关闭。'));
    if (pending) return Promise.reject(Error('请等待上一项操作完成。'));
    return new Promise((resolve, reject) => {
      const id = prefix + (++seq);
      const cancel = later(() => finish({ id, ok: false, error: '组件未响应，请检查输入增强是否已启用。' }),
        message.op === 'list' ? 6000 : 105_000);
      pending = { id, cancel, resolve, reject };
      try { bus.send(channel(owner), { ...message, id }); }
      catch { finish({ id, ok: false, error: '暂时无法联系输入增强。' }); }
    });
  };
  return {
    request,
    dispose() {
      closed = true;
      off();
      if (pending) finish({ id: pending.id, ok: false, error: '页面已关闭。' });
    },
  };
}

function hasSections(value: unknown): value is Pick<WindowContext, 'window' | 'components'> {
  if (!record(value)) return false;
  const { window, components } = value;
  return record(window) && typeof window['add'] === 'function' && record(components) && !!components['sections'];
}

export default {
  name: 'ayano.inputassist',
  apply(ctx: WindowContext) {
    const view = defineComponent({
      name: 'AyanoLexicons',
      setup() {
        const root = ref<HTMLElement>();
        let remote: ReturnType<typeof bookRemote> | undefined;
        let unmount: (() => void) | undefined;
        onMounted(() => {
          if (!root.value) return;
          remote = bookRemote(ctx.bus, ctx.id);
          unmount = mountBooks(root.value, remote.request);
        });
        onBeforeUnmount(() => { unmount?.(); remote?.dispose(); });
        return () => h('div', { ref: root });
      },
    });
    // 组件详情的插槽是共享的，仅在自己的设置里挂载词库。
    const section = defineComponent({
      name: 'AyanoLexiconSection',
      props: { id: String },
      setup(props) { return () => props.id === ctx.id ? h(view) : null; },
    });
    ctx.inject(['components'], owner => {
      if (!hasSections(owner)) return;
      owner.window.add(owner.components.sections, { component: section, order: -45 });
    });
  },
};
