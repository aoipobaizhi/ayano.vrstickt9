import { Gamepad2 } from '@lucide/vue';
import { defineComponent, h, onMounted, onBeforeUnmount, ref } from 'vue';
import panel from './panel.js';

export default {
  name: 'ayano.vrstickt9',
  apply(ctx) {
    const component = defineComponent({
      name: 'VRStickDesktop',
      setup() {
        const root = ref(null);
        const status = () => ctx.state.value.value;
        let unmount;
        let pending;
        const off = ctx.bus.on('ayano.vrstickt9/result', result => {
          if (pending && pending.id === result?.id) pending.finish(result.ok);
        });
        function insert({ text }) {
          if (pending || !status()?.ready || status().live) return Promise.reject(new Error('Keyboard unavailable'));
          return new Promise((resolve, reject) => {
            const id = crypto.randomUUID();
            const timer = setTimeout(() => finish(false), 5000);
            function finish(ok) {
              clearTimeout(timer);
              pending = null;
              if (ok) resolve();
              else reject(new Error('Insertion not acknowledged'));
            }
            pending = { id, finish };
            ctx.bus.send('ayano.vrstickt9/insert', { id, text });
          });
        }
        onMounted(() => {
          panel.apply({
            kb: { act: insert },
            slot: { mount: mount => mount(root.value) },
            effect: run => { unmount = run(); }
          });
        });
        onBeforeUnmount(() => {
          off?.();
          pending?.finish(false);
          unmount?.();
        });
        return () => {
          const state = status();
          return h('section', {
            style: 'display:flex;flex-direction:column;height:100%;min-height:0;background:#070b0b;color:#edf4e8'
          }, [
            h('div', { ref: root, style: 'min-height:0;flex:1' }),
            h('div', { style: 'display:flex;align-items:center;gap:16px;background:#111818;border-top:1px solid #27342e;padding:10px 22px;font-size:14px' }, [
              h('span', { style: 'flex:none;color:#c7f36b;font-size:12px' }, 'FoxPanel 输入框'),
              h('span', { style: 'white-space:pre;overflow:auto;max-height:55px;user-select:text;flex:1' },
                !state?.ready ? '等待键盘服务连接…' : state.text || '空'),
              state?.live ? h('span', { style: 'color:#ffc56b' }, '自动送出或置顶已开启，已暂停写入') : null
            ])
          ]);
        };
      }
    });
    ctx.window.page({
      id: 'vrstick', title: { 'zh-Hans': '双摇杆', en: 'VRStick' },
      icon: Gamepad2, component, order: 30
    });
  }
};
