import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import plugin from '../ayano.vrstickt9/main.js';

test('双摇杆清单包含 FoxPanel 要求的授权声明和各端入口', () => {
  const dir = new URL('../ayano.vrstickt9/', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('component.json', dir), 'utf8'));
  assert.equal(manifest.id, plugin.name);
  for (const field of ['author', 'license', 'sdk']) assert.match(manifest[field], /\S/);
  for (const file of [manifest.main, manifest.window, manifest.panel.page, manifest.icon]) {
    assert.ok(statSync(new URL(file, dir)).isFile(), file);
  }
});

test('桌面写入只调用 insert，自动送出或置顶开启时不写入', async () => {
  const calls = [];
  const replies = [];
  let receive, sync, preview;
  const keyboard = {
    state: { text: '', settings: { autoSend: false, pinMessage: false } },
    watch(fn) { sync = fn; },
    async call(method, text) {
      calls.push([method, text]);
      this.state.text += text;
      sync();
    }
  };
  plugin.apply({
    relay: { use(name) { assert.equal(name, 'keyboard'); return keyboard; } },
    state: { set(state) { preview = state; } },
    bus: {
      on(channel, fn) { assert.equal(channel, 'ayano.vrstickt9/insert'); receive = fn; },
      send(channel, result) { assert.equal(channel, 'ayano.vrstickt9/result'); replies.push(result); }
    }
  });
  await receive({ id: 'test', text: '你好' });
  assert.deepEqual(preview, { ready: true, live: false, text: '你好' });
  assert.deepEqual(replies.pop(), { id: 'test', ok: true });
  for (const flag of ['autoSend', 'pinMessage']) {
    keyboard.state.settings = { [flag]: true };
    sync();
    assert.equal(preview.live, true);
    await receive({ id: flag, text: '你好' });
    assert.deepEqual(replies.pop(), { id: flag, ok: false });
  }
  assert.deepEqual(calls, [['insert', '你好']]);
});
