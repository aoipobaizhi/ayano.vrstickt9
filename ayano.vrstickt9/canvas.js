import { mountBubbleSheet, mountHud } from './hud.js?v=1.0.1-138e26dfce8d';
import { sheetProfile } from './layout.js?v=1.0.1-138e26dfce8d';

export default {
  name: 'ayano.vrstickt9',
  apply(ctx) {
    ctx.effect(() => ctx.slot.mount(root => {
      const config = ctx.config ?? {};
      const color = config.highlightColor === 'custom' ? config.customHighlight : config.highlightColor;
      // 两档复用页面，ctx.config 仍是打开页面时的值。按实际视口缩放整张图。
      const surface = root.ownerDocument.createElement('div');
      surface.style.cssText = 'width:1000px;height:716px;transform-origin:0 0';
      root.append(surface);
      const view = root.ownerDocument.defaultView;
      const resize = () => {
        const width = root.clientWidth || view?.innerWidth || sheetProfile(config).width;
        surface.style.transform = 'scale(' + width/1000 + ')';
      };
      resize();
      view?.addEventListener('resize',resize);
      const sheet = mountBubbleSheet(surface,color);
      const stage = root.ownerDocument.createElement('div');
      stage.style.cssText = 'position:fixed;left:200px;top:0;width:800px;height:716px;pointer-events:none';
      surface.append(stage);
      const menu = mountHud(stage,{overlayOnly:true,highlight:color});
      let current = 0, frame = 0;
      const unlisten = ctx.bus.on('ayano.vrstickt9/menu', data => {
        if (!Number.isInteger(data?.ticket) || !data.quick) return;
        menu.render({quick:data.quick,dark:data.dark,swapButtons:data.swapButtons});
        if (current === data.ticket) return;
        current = data.ticket;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => ctx.bus.send('ayano.vrstickt9/menu-drawn',current));
        });
      });
      const stop = ctx.bus.on('ayano.vrstickt9/theme', dark => sheet.theme(dark === true));
      ctx.bus.send('ayano.vrstickt9/read-theme');
      return () => {
        cancelAnimationFrame(frame);
        unlisten(); stop(); menu.dispose(); stage.remove(); sheet.dispose();
        view?.removeEventListener('resize',resize);
        surface.remove();
      };
    }));
  }
};
