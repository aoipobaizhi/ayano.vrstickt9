// The desktop window has a component bus, while the keyboard relay lives here.
export default {
  name: 'ayano.vrstickt9',
  apply(ctx) {
    const keyboard = ctx.relay.use('keyboard');
    function sync() {
      const state = keyboard.state;
      ctx.state.set({
        ready: typeof state?.text === 'string',
        text: state?.text ?? '',
        live: !!(state?.settings?.autoSend || state?.settings?.pinMessage)
      });
    }
    keyboard.watch(sync);
    sync();
    ctx.bus.on('ayano.vrstickt9/insert', async request => {
      if (typeof request?.id !== 'string' || typeof request.text !== 'string' || !request.text) return;
      let ok = false;
      try {
        if (keyboard.state && !keyboard.state.settings?.autoSend && !keyboard.state.settings?.pinMessage) {
          await keyboard.call('insert', request.text);
          ok = true;
        }
      } catch {
        ctx.log('Keyboard insertion failed', 'warn');
      }
      ctx.bus.send('ayano.vrstickt9/result', { id: request.id, ok });
    });
  }
};
