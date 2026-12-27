import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate as settle } from 'node:timers/promises';
import { createExtension } from '../tools/assist-fixture.ts';
import { createHost, keyboard } from '../tools/ime-fixture.ts';
import { bookWriter, bookFile } from '../ayano.inputassist/src/book-db.ts';
import { createEngine, switches } from '../ayano.inputassist/src/engine.ts';
import { requestFor, mergeChoices, validReply } from '../ayano.vrstickt9/src/adapter.ts';
import { createLearning, maximum } from '../ayano.inputassist/src/learning.ts';
import { openHabits } from '../ayano.inputassist/src/habits.ts';
import type { AssistState } from '@ayano/input-assist';

const temp = () => mkdtempDisposableSync(join(tmpdir(), 'assist-test-'));
const state: AssistState = { protocol: 1, revision: 'v1', context: true, learning: true, lexicons: true };
const normal = [{ text: '等', index: 20 }, { text: '灯', index: 41 }, { text: '登', index: 87 }];

for (let flags = 0; flags < 8; flags++) {
  const context = !!(flags & 1), learning = !!(flags & 2), lexicons = !!(flags & 4);
  const name = '联想' + Number(context) + ' 学习' + Number(learning) + ' 词库' + Number(lexicons);
  test(name + ' 各功能只受自己的开关控制', async () => {
    using dir = temp();
    const config = { contextAssist: context, personalLearning: learning, useLexicons: lexicons };
    const root = join(dir.path, 'ayano.inputassist');
    const writer = bookWriter(bookFile(root));
    const row = writer.save('星狐小窝', 'xing hu xiao wo');
    writer.close();
    await using extension = await createExtension(dir.path, dir.path, config);
    const flags = extension.remote.state;
    assert.ok(flags);
    assert.deepEqual(flags, { protocol: 1, revision: flags.revision, context, learning, lexicons });
    assert.equal(existsSync(join(root, 'habits.sqlite3')), learning);
    const query = async (code: string, left: string) => {
      const input = { code, left, revision: flags.revision };
      const reply = await extension.remote.call('query', input);
      if (!code && !context) {
        assert.equal(reply, null);
        return [];
      }
      assert.ok(validReply(reply, input, flags));
      return code ? mergeChoices(normal, reply).choices.map(c => c.text) : reply.words;
    };
    const first = (await query('3364', '打开'))[0];
    assert.equal(first, context ? '灯' : '等');
    assert.equal((await query(row.code, ''))[0], lexicons ? row.word : '等');
    assert.equal((await query('', '等我'))[0], context ? '一下' : undefined);
    extension.remote.tell('confirm', { code: '3364', left: '打开', word: '登', revision: flags.revision });
    assert.equal((await query('3364', '打开'))[0], learning ? '登' : first);
    assert.deepEqual(extension.logs, []);
    assert.equal(existsSync(join(dir.path, 'ayano.vrstickt9')), false);
  });
}

test('关闭学习不读旧习惯，再次启用后仍可使用', async () => {
  using dir = temp();
  const input = { left: '我们', code: '3364', word: '登' };
  for (const [i, enabled] of [true, false, true].entries()) {
    await using extra = await createExtension(dir.path, dir.path, { personalLearning: enabled });
    const flags = extra.remote.state;
    assert.ok(flags);
    const query = { ...input, revision: flags.revision };
    if (i === 0) extra.remote.tell('confirm', query);
    const reply = await extra.remote.call('query', query);
    assert.ok(validReply(reply, query, flags));
    assert.equal(reply.prefer.some(hit => hit.text === '登'), enabled);
  }
});

test('只开词库不传前文，繁体、标点、选区、非九键、语音输入不跨界', () => {
  const base = { ...keyboard, composition: 'deng', text: '个人前文', caret: 4 };
  assert.deepEqual(requestFor(base, { ...state, context: false, learning: false }),
    { left: null, code: '3364', revision: 'v1' });
  for (const patch of [{ mode: { id: 'traditional' } }, { pack: { layoutName: 'full-keys' } },
    { dictating: true }, { selStart: 0 }, { caret: 52 }, { composition: 'deng@' },
    { composition: '', text: '等我。', caret: 3 }, { composition: '', text: '等我了', caret: 2 }]) {
    assert.equal(requestFor({ ...base, ...patch }, state), null);
  }
});

test('来自页面、失效版本或越界的请求不读写习惯', async () => {
  using dir = temp();
  await using ext = await createExtension(dir.path, dir.path);
  const flags = ext.remote.state;
  assert.ok(flags);
  const good = { left: '我', word: '灯', code: '3364', revision: flags.revision };
  const page = { component: 'test.panel', where: 'panel' } as const;
  assert.equal(ext.api.query(page, good), null);
  ext.api.confirm(page, good);
  for (const input of [null, [], {}, { ...good, revision: 'stale' }, { ...good, left: '一二三四五' },
    { ...good, code: '3360' }, { ...good, code: '2'.repeat(37) }]) {
    assert.equal(await ext.remote.call('query', input), null);
    ext.remote.tell('confirm', input);
  }
  ext.remote.tell('confirm', { ...good, word: 'admin!' });
  const db = new DatabaseSync(join(ext.root, 'habits.sqlite3'), { readOnly: true });
  try { assert.equal(db.prepare('SELECT COUNT(*) AS n FROM habits').get()?.['n'], 0); }
  finally { db.close(); }
});

test('习惯库有上限，超出时按最近使用淘汰，损坏记录不进入索引', () => {
  using dir = temp();
  const store = openHabits(dir.path, assert.fail);
  assert.ok(store);
  const learner = createLearning(store);
  for (let i = 0; i < maximum + 3; i++) {
    learner.learn({ left: '等我', code: '3', word: String.fromCharCode(0x4e00 + i), revision: 'v1' });
  }
  const valid = store.load(maximum + 5);
  assert.equal(valid.length, maximum);
  assert.equal(learner.personal('等我', '3').includes('一'), false);
  learner.close();
  const again = createLearning({ load: () => [null, {}, { code: 3, word: '我' }, ...valid], save() {}, close() {} });
  assert.equal(again.personal('等我', '3').length, maximum);
  again.close();
});

test('真实组件管理入口即刻刷新候选，停用时恢复原生，重启后不重复插入', async () => {
  using tmp = temp();
  await using extra = await createExtension(tmp.path, tmp.path, { contextAssist: false, personalLearning: false });
  const begin = { ...keyboard, caret: 0, selStart: 0, selEnd: 0 };
  const host = createHost(begin, { candidateBar: true }, undefined, extra.remote);
  function stick(x = 0, y = 0) {
    host.frame({ session: 'tracking', controllers: { left: {}, right: {} },
      actions: { '/actions/vrstickleft/in/LeftStick': { left: { x, y, bound: true } } } });
  }
  function press() {
    stick();
    for (const down of [true, false]) host.signal({ kind: 'key', hand: 'right', key: 'trigger', down });
  }
  try {
    stick();
    const patch = { composition: 'xing hu xiao wo', candidates: [{ text: '星', index: 67 }] };
    host.kb.update(patch);
    await settle();
    assert.equal(host.hud().selected, '星');
    await extra.request({ op: 'save', word: '星狐小窝', pinyin: 'xing hu xiao wo' });
    await settle();
    assert.equal(host.hud().selected, '星狐小窝');
    press();
    press();
    assert.deepEqual(host.actions, [{ kind: 'key', code: 'Delete', shift: false }]);
    stick(0, 1);
    stick();
    host.kb.update(begin);
    assert.deepEqual(host.actions.slice(1), [{ kind: 'text', text: '星狐小窝' }, { kind: 'key', code: 'KeyA', shift: false }]);
    host.kb.update({ ...begin, text: '星狐小窝', caret: 4, selStart: 4, selEnd: 4 });
    host.kb.update({ ...begin, ...patch });
    await settle();
    assert.equal(host.hud().selected, '星狐小窝');
    await extra.close();
    assert.equal(host.hud().selected, '星');
    press();
    assert.deepEqual(host.actions.at(-1), { kind: 'select', index: 67 });
  } finally { host.dispose(); }
});

test('校验服务回包，拒绝伪造的索引、超长联想和读音编码不一致的词条', () => {
  const input = { left: '打开', code: '3364', revision: 'v1' };
  const engine = createEngine(state);
  const reply = engine.query(input);
  assert.ok(reply);
  assert.deepEqual(switches('非法'), { context: true, learning: true, lexicons: true });
  for (const patch of [{ revision: 'stale' }, { prefer: [13] }, { words: ['多余'] },
    { extra: [{ text: '灯', pinyin: 'shui' }] }, { extra: Array(17).fill({ text: '灯', pinyin: 'deng' }) }]) {
    assert.equal(validReply({ ...reply, ...patch }, input, state), false);
  }
  assert.equal(validReply({ ...reply, prefer: [], words: ['字'.repeat(9)] }, { ...input, code: '' }, state), false);
  engine.close();
});
