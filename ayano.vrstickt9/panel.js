import { watchEffect } from 'vue';
import { mountHud } from './hud.js?v=1.0.1-138e26dfce8d';
import { hudPlacement, compactLayout } from './layout.js?v=1.0.1-138e26dfce8d';

// 紧凑画布没有面板的 ctx.state。只向本组件请求最新一帧，合并读取期间的更新。
function compactView(ctx,stage,hud) {
  const source = ctx.relay.use('vrstickt9-hud');
  let closed = false, reading = false, pending = false, frame = 0, drawn = 0;
  stage.hidden = true;
  const current = id => !closed && source.provider === ctx.id && id && id === source.state?.ticket;
  async function refresh() {
    if (closed) return;
    if (reading) { pending = true; return; }
    const id = source.state?.ticket;
    if (!current(id)) {
      stage.hidden = true;
      drawn = 0;
      return;
    }
    reading = true;
    pending = false;
    try {
      const model = await source.call('read',id);
      if (!model || !current(id)) return;
      stage.hidden = false;
      hud.setKeyGuide?.(model.showKeyGuide ?? ctx.config?.showKeyGuide ?? true);
      // 跟手画布的上半区仅容纳输入栏。独立菜单未就绪时在原生面板绘制菜单。
      hud.render(model.quick && !model.spatialMenu ? {...model,spatialMenu:true} : model);
      if (drawn === id) return;
      drawn = id;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (current(id)) source.tell('drawn',id);
        });
      });
    } catch {
      if (current(id)) source.tell('failed',id);
    } finally {
      reading = false;
      if (pending) refresh();
    }
  }
  const stop = source.watch(refresh);
  refresh();
  return () => {
    closed = true;
    stop();
    cancelAnimationFrame(frame);
    hud.dispose();
    stage.remove();
  };
}

export default {
  name:'ayano.vrstickt9',
  apply(ctx) {
    ctx.effect(() => ctx.slot.mount(root => {
      const config = ctx.config ?? {};
      const layout = ctx.panel ? hudPlacement(config) : compactLayout(config);
      const stage = root.ownerDocument.createElement('div');
      Object.assign(stage.style, {
        position: 'absolute', pointerEvents: 'none', left:'0', top:'0',
        // 档位切换时 SVG viewBox 的比例不变，复用原画布和已排版的文字。
        width: ctx.panel ? layout.pageWidth + 'px' : '100vw',
        height: ctx.panel ? layout.pageHeight + 'px' : '100vh'
      });
      root.append(stage);
      const hud = mountHud(stage, {
        layout, opacity:layout.opacity,
        showCandidateList: config.showCandidateList,
        showKeyGuide: config.showKeyGuide,
        highlight: config.highlightColor === 'custom' ? config.customHighlight : config.highlightColor
      });
      if (!ctx.panel) return compactView(ctx,stage,hud);
      // 和 FoxPanel 自带键盘共用原生主题。只在用户点开关时写入。
      const reportTheme = () => ctx.bus.send('ayano.vrstickt9/theme', ctx.panel.dark);
      const readTheme = ctx.bus.on('ayano.vrstickt9/read-theme', reportTheme);
      const setTheme = ctx.bus.on('ayano.vrstickt9/set-theme', value => {
        if (ctx.panel.visible && !ctx.panel.preview && typeof value === 'boolean' && value !== ctx.panel.dark) {
          ctx.panel.setDark(value);
        }
      });
      const stopTheme = watchEffect(reportTheme);
      const stop = watchEffect(() => {
        const state = ctx.state.value.value;
        stage.hidden = !(state?.active && state.hud) || (!!state.compactVisible && !ctx.panel.preview);
        if (!stage.hidden) {
          hud.setKeyGuide?.(state.hud.showKeyGuide ?? config.showKeyGuide ?? true);
          hud.render({...state.hud, dark:ctx.panel.dark});
        }
      });
      const unlisten = ctx.panel.onSignal(event => {
        if (ctx.panel.visible && (event?.kind === 'tilt' || event?.kind === 'key')) {
          ctx.bus.send('ayano.vrstickt9/pad', event);
        }
      });
      return () => {
        unlisten(); stop(); stopTheme(); readTheme(); setTheme();
        hud.dispose(); stage.remove();
      };
    }));
  }
};
