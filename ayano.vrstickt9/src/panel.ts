import type { CanvasContext, PageContext } from '@konkon-lab/foxpanel-sdk';
import type { Hud } from './hud.ts';
import { isHudModel } from './display-guards.ts';
import { isPadInput } from './input.ts';
import { readConfig, isRecord } from './types.ts';
import { watchEffect } from 'vue';
import { mountHud } from './hud.ts';
import { hudPlacement, compactLayout } from './layout.ts';

// 紧凑画布没有面板的 ctx.state。只向本组件请求最新一帧，合并读取期间的更新。
function compactView(ctx: CanvasContext, stage: HTMLElement, hud: Hud) {
  const source = ctx.relay.use('vrstickt9-hud');
  let closed = false, reading = false, pending = false, frame = 0, drawn = 0;
  stage.hidden = true;
  const current = (id: unknown): id is number => !closed && source.provider === ctx.id &&
    typeof id === 'number' && Number.isSafeInteger(id) && id > 0 && id === source.state?.ticket;
  const defaults = readConfig(ctx.config);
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
      if (!current(id)) return;
      if (!isHudModel(model)) {
        stage.hidden = true;
        source.tell('failed', id);
        return;
      }
      stage.hidden = false;
      hud.setKeyGuide?.(model.showKeyGuide ?? defaults.showKeyGuide ?? true);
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
      if (pending) void refresh();
    }
  }
  const stop = source.watch(() => { void refresh(); });
  void refresh();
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
  apply(ctx: PageContext | CanvasContext) {
    ctx.effect(() => ctx.slot.mount(root => {
      const config = readConfig(ctx.config);
      const native = 'panel' in ctx;
      const layout = native ? hudPlacement(config) : compactLayout(config);
      const stage = root.ownerDocument.createElement('div');
      Object.assign(stage.style, {
        position: 'absolute', pointerEvents: 'none', left:'0', top:'0',
        // 档位切换时 SVG viewBox 的比例不变，复用原画布和已排版的文字。
        width: native ? layout.pageWidth + 'px' : '100vw',
        height: native ? layout.pageHeight + 'px' : '100vh'
      });
      root.append(stage);
      const hud = mountHud(stage, {
        layout, opacity:layout.opacity,
        showCandidateList: config.showCandidateList,
        showKeyGuide: config.showKeyGuide,
        highlight: config.highlightColor === 'custom' ? config.customHighlight : config.highlightColor
      });
      if (!native) return compactView(ctx,stage,hud);
      // 和 FoxPanel 自带键盘共用原生主题。只在用户点开关时写入。
      const reportTheme = () => ctx.bus.send('ayano.vrstickt9/theme', ctx.panel.dark);
      const readTheme = ctx.bus.on('ayano.vrstickt9/read-theme', reportTheme);
      const setTheme = ctx.bus.on('ayano.vrstickt9/set-theme', value => {
        if (ctx.panel.visible && !ctx.panel.preview && typeof value === 'boolean' && value !== ctx.panel.dark) {
          ctx.panel.setDark(value);
        }
      });
      const stopTheme = watchEffect(reportTheme);
      // 旧版 SteamVR 通过 setPainting 通知进入和退出。只报告原生面板的可见性，
      // 不能用 stage.hidden 判断，否则独立画布接管后会误判为退出。
      const reportVisible = () => {
        if (!ctx.panel.preview) ctx.bus.send('ayano.vrstickt9/visible',ctx.panel.visible === true);
      };
      const readVisible = ctx.bus.on('ayano.vrstickt9/read-visible', reportVisible);
      const stopVisible = watchEffect(reportVisible);
      const stop = watchEffect(() => {
        const state = ctx.state.value.value;
        if (!isRecord(state) || state['active'] !== true || (state['compactVisible'] === true && !ctx.panel.preview) ||
            !isHudModel(state['hud'])) {
          stage.hidden = true;
          return;
        }
        stage.hidden = false;
        const model = state['hud'];
        hud.setKeyGuide?.(model.showKeyGuide ?? config.showKeyGuide ?? true);
        hud.render({ ...model, dark: ctx.panel.dark });
      });
      const unlisten = ctx.panel.onSignal(event => {
        if (ctx.panel.visible && isPadInput(event)) {
          ctx.bus.send('ayano.vrstickt9/pad', event);
        }
      });
      return () => {
        unlisten(); stop(); stopTheme(); readTheme(); setTheme();
        stopVisible(); readVisible();
        if (!ctx.panel.preview) ctx.bus.send('ayano.vrstickt9/visible',false);
        hud.dispose(); stage.remove();
      };
    }));
  }
};
