// Archived v2 desktop entry. Omitted from the VR component package.
import { Gamepad2 } from '@lucide/vue';
import { defineComponent, h, onMounted, onBeforeUnmount, ref, watchEffect } from 'vue';
import { mountTrainer } from './trainer.js';

export default {
  name: 'ayano.vrstickt9',
  apply(ctx) {
    const component = defineComponent({
      name: 'VRStickDesktop',
      setup() {
        const root = ref(null);
        let trainer, stop;
        onMounted(() => {
          trainer = mountTrainer(root.value);
          stop = watchEffect(() => trainer.status(ctx.state.value.value));
        });
        onBeforeUnmount(() => {
          stop?.();
          trainer?.dispose();
        });
        return () => h('div', { ref: root, style: 'height:100%;min-height:0' });
      }
    });
    ctx.window.page({
      id: 'vrstick', title: { 'zh-Hans': 'VR 双摇杆', en: 'VRStick' },
      icon: Gamepad2, component, order: 30
    });
  }
};
