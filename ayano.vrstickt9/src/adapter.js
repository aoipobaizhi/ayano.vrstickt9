export default {
  name: 'ayano.vrstickt9',
  inject: ['kb'],
  apply(ctx) {
    ctx.effect(() => ctx.slot.mount(root => {
      // FoxPanel 禁用子框架。用 Shadow DOM 隔离样式，并把输入事件限定到面板。
      const container = document.createElement('div');
      container.style.cssText = 'display:block;width:100%;height:100%;flex:1;min-width:0;min-height:0;container-type:inline-size;contain:paint';
      const scope = container.attachShadow({ mode: 'open' });
      scope.innerHTML = markup;
      root.append(container);
      const dispose = mountVRStick(window, ctx, scope);
      return () => {
        dispose();
        container.remove();
      };
    }));
  }
};
