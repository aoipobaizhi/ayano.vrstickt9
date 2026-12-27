// 用真实的 FoxPanel 发送逻辑和内存输出验证预览与手动发送，避免连接正在运行的服务。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setImmediate as flush } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { createInput } from '../ayano.vrstickt9/src/input.ts';
import { isRecord } from '../ayano.vrstickt9/src/types.ts';

const app = process.argv[2] || process.env['FOXPANEL_APP'];
assert.ok(app, '请通过参数或 FOXPANEL_APP 指定 FoxPanel 的 resources/app 目录。');
const src = readFileSync(path.join(app, 'dist/components/yanuo.ime/main.js'), 'utf8');

function extract(start: string, end: string) {
  const i = src.indexOf(start),
    j = src.indexOf(end, i + 1);
  assert.ok(i >= 0 && j > i, '未识别 FoxPanel 源码片段：' + start);
  return src.slice(i, j);
}

const outbox = extract('var TYPING_OFF_MS =', '// components/ime/src/sogou.ts');
const keyboard = extract('  async clean() {', '  // ---------- 页面操作');

interface HostClasses {
  Outbox: new (dependencies: object) => { textChanged(): void; send(text: string): void };
  Keyboard: new () => { send(): Promise<void>; clean(): Promise<void> };
}

function hasMethods(value: unknown, methods: string[]): boolean {
  if (typeof value !== 'function') return false;
  const prototype: unknown = value.prototype;
  return isRecord(prototype) && methods.every((key) => typeof prototype[key] === 'function');
}

function isHostClasses(value: unknown): value is HostClasses {
  return (
    isRecord(value) &&
    hasMethods(value['Outbox'], ['textChanged', 'send']) &&
    hasMethods(value['Keyboard'], ['send', 'clean'])
  );
}

for (const when of ['before preview', 'after preview', 'after editing preview']) {
  const events: [string, boolean][] = [];
  const submissions: Promise<void>[] = [];
  const clock: { timer: (() => void) | null } = { timer: null };
  const classes: unknown = runInNewContext(
    outbox + '\nclass Keyboard {\n' + keyboard + '\n}\n({Outbox,Keyboard})',
    {
      setTimeout(fn: () => void, ms: number) {
        assert.equal(ms, 1500);
        clock.timer = fn;
        return fn;
      },
      clearTimeout(id: unknown) {
        if (clock.timer === id) clock.timer = null;
      },
      clearInterval() {},
    }
  );
  assert.ok(isHostClasses(classes), '未识别 FoxPanel 预览或发送接口');
  const settings = { autoSend: true, pinMessage: false };
  const buf = {
    text: '测试',
    clear() {
      this.text = '';
    },
  };
  const deps = {
    settings: () => settings,
    text: () => buf.text,
    hasLive: () => true,
    translate: async (s: string) => s,
    output(entry: unknown, live: unknown) {
      assert.ok(isRecord(entry) && typeof entry['text'] === 'string' && typeof live === 'boolean');
      events.push([entry['text'], live]);
    },
  };
  const kb = Object.assign(new classes.Keyboard(), {
    buf,
    deps,
    outbox: new classes.Outbox(deps),
    active: { commit() {}, discard() {} },
    changed() {
      this.outbox.textChanged();
    },
  });
  const flow = createInput({
    splitGrips: true,
    instantSend: false,
    sendMs: 400,
    swapSticks: true,
    draw() {},
    act(action) {
      assert.equal(action.kind, 'send');
      submissions.push(kb.send());
    },
  });
  const sync = () =>
    flow.update({
      status: 'ready',
      pack: { layoutName: 't9-keys' },
      text: buf.text,
      composition: '',
      candidates: [],
      settings,
    });
  const grip = (down: boolean, time: number) =>
    flow.signal({ kind: 'key', hand: 'right', key: 'grip', down }, time);
  try {
    kb.changed();
    sync();
    if (when !== 'before preview') {
      assert.ok(clock.timer);
      clock.timer();
      await flush();
      assert.deepEqual(events, [['测试', true]]);
      assert.equal(buf.text, '测试');
      if (when === 'after editing preview') {
        buf.text += '完成';
        kb.changed();
        sync();
      }
    }
    const draft = buf.text;
    flow.left(0, 0, 0);
    flow.right(0, 0, 0);
    grip(true, 1);
    flow.tick(401);
    assert.equal(submissions.length, 0);
    grip(false, 420);
    assert.equal(submissions.length, 1);
    await Promise.all(submissions);
    await flush();
    assert.equal(buf.text, '');
    assert.equal(clock.timer, null);
    assert.deepEqual(
      events.filter(([, live]) => !live),
      [[draft, false]]
    );
    assert.equal(settings.autoSend, true);
    console.log('PASS', when, JSON.stringify(events), 'draft cleared, preview setting preserved');
  } finally {
    flow.dispose();
  }
}
