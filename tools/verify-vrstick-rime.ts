// 用 FoxPanel 自带的 Rime 引擎和词库离线验证。临时词库不写入用户数据目录。
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { CandidateItem } from '@konkon-lab/foxpanel-sdk';
import type { Hand } from '../ayano.vrstickt9/src/input.ts';
import { isRecord, type Config } from '../ayano.vrstickt9/src/types.ts';
import { createHost, keyboard } from './ime-fixture.ts';

const input = process.argv[2] || process.env['FOXPANEL_APP'];
assert.ok(input, '请通过参数或 FOXPANEL_APP 指定 FoxPanel 的 resources/app 目录。');
const app = path.resolve(input);
const manifest: unknown = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8'));
assert.ok(isRecord(manifest) && typeof manifest['version'] === 'string');
const version = manifest['version'];
const vendor = path.join(app, 'vendor/rime');
const workerFile = path.join(app, 'dist/components/yanuo.ime/worker.js');
const schema = path.join(app, 'dist/components/yanuo.lang-t9/rime');
const koffi = path.join(app, 'node_modules/koffi/index.js');
for (const file of [workerFile, schema, koffi, path.join(vendor, 'rime.dll')]) {
  assert.ok(existsSync(file), `Missing ${file}. Supply the FoxPanel resources/app directory.`);
}

const letters = ['abc', 'def', 'ghi', 'jkl', 'mno', 'pqrs', 'tuv', 'wxyz'];
const encode = (spelling: string) =>
  [...spelling]
    .map((c) => {
      const index = letters.findIndex((group) => group.includes(c));
      assert.ok(index >= 0, '拼音中包含无效字符 ' + c);
      return index + 2;
    })
    .join('');

type Case = { pinyin: string; word: string } | { pinyin: string; rank: number };
const cases: Case[] = [
  { word: '你好', pinyin: 'nihao' },
  { word: '谢谢', pinyin: 'xiexie' },
  { word: '再见', pinyin: 'zaijian' },
  { word: '在吗', pinyin: 'zaima' },
  { word: '没关系', pinyin: 'meiguanxi' },
];
assert.equal(encode('nihao'), '64426');

type Command =
  | { kind: 'schema'; id: string; switches: Record<string, boolean> }
  | { kind: 'key'; name: string }
  | { kind: 'select'; index: number }
  | { kind: 'clear' };

interface RimeResult {
  commit: string | null;
  composition: string;
  candidates: CandidateItem[];
}

function isCandidates(value: unknown): value is CandidateItem[] {
  if (!Array.isArray(value)) return false;
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item['text'] !== 'string' ||
      typeof item['index'] !== 'number' ||
      !Number.isSafeInteger(item['index']) ||
      item['index'] < 0
    )
      return false;
  }
  return true;
}

function isResult(value: unknown): value is RimeResult {
  return (
    isRecord(value) &&
    typeof value['composition'] === 'string' &&
    isCandidates(value['candidates']) &&
    (value['commit'] === null || typeof value['commit'] === 'string')
  );
}

async function verify(root: string) {
  const paths = {
    dll: path.join(vendor, 'rime.dll'),
    shared: path.join(vendor, 'data') + path.sep,
    user: path.join(root, 'user'),
    staging: path.join(root, 'build'),
    prebuilt: path.join(root, 'prebuilt'),
  };
  mkdirSync(paths.staging);
  mkdirSync(paths.prebuilt);
  cpSync(schema, paths.user, { recursive: true });
  writeFileSync(
    path.join(paths.user, 'default.custom.yaml'),
    'patch:\n  schema_list:\n    - schema: t9_pinyin\n'
  );

  const worker = new Worker(workerFile, { workerData: { koffi: pathToFileURL(koffi).href } });
  let sequence = 0;
  type Request =
    | Command
    | { kind: 'init'; paths: typeof paths }
    | { kind: 'slice'; from: number; limit: number };
  async function request(req: Request): Promise<unknown> {
    const id = ++sequence;
    const message = once(worker, 'message', { signal: AbortSignal.timeout(90000) });
    worker.postMessage({ kind: 'request', id, req });
    const response: unknown = (await message)[0];
    assert.ok(isRecord(response));
    assert.equal(response['id'], id);
    if (response['error']) throw Error(String(response['error']));
    return response['reply'];
  }
  async function ask(command: Command) {
    const reply = await request(command);
    assert.ok(isResult(reply), '无法识别 Rime 回执 ' + command.kind);
    return reply;
  }
  const key = (name: string) => ask({ kind: 'key', name });
  try {
    console.log('FoxPanel', version, 'Rime');
    await request({ kind: 'init', paths });
    await ask({ kind: 'schema', id: 't9_pinyin', switches: { zh_simp_s2t: false } });
    await verifyInput(ask, {
      swapButtons: false,
      swapSticks: false,
      candidateBar: false,
      instantSend: false,
    });
    await verifyInput(ask, { swapButtons: true, swapSticks: true, candidateBar: false, instantSend: true });
    await verifyInput(ask, { swapButtons: false, swapSticks: true, candidateBar: true, instantSend: true });
    await verifyInput(ask, { swapButtons: true, swapSticks: true, candidateBar: true, instantSend: true });
    await ask({ kind: 'clear' });
    const first = await key('m');
    const ni = await key('g');
    assert.ok(ni.candidates.length >= 12);
    const next = await request({ kind: 'slice', from: 6, limit: 6 });
    assert.ok(isRecord(next) && isCandidates(next['items']));
    assert.deepEqual(next['items'], ni.candidates.slice(6, 12));
    console.log('PASS 6-item worker slice');
    assert.equal((await key('BackSpace')).composition, first.composition);
    assert.equal((await key('Delete')).composition, '');
    console.log('PASS second-page selection, BackSpace and Delete');
  } finally {
    if (worker.threadId !== -1) {
      const closed = once(worker, 'exit');
      worker.postMessage({ kind: 'close' });
      await closed;
    }
  }
}

type Controls = Pick<Config, 'swapButtons' | 'swapSticks' | 'candidateBar' | 'instantSend'>;

async function verifyInput(ask: (command: Command) => Promise<RimeResult>, config: Controls) {
  const { frame, signal, kb, actions, hud, dispose } = createHost(keyboard, config, (action) => {
    assert.ok(isRecord(action));
    assert.notEqual(action['kind'], 'send', '输入和选择候选词时禁止发送消息');
  });
  const bar = config.candidateBar;
  // 分别验证右杆模拟量和面键互换后收到的离散方向事件。
  const rightAxis = config.swapSticks && (!bar || !config.swapButtons);
  const rightPath = bar ? '/actions/vrstickright/in/RightStick' : '/actions/vrstick/in/RightStick';
  const stick = (x: number, y: number, rx = 0, ry = 0) =>
    frame({
      session: 'tracking',
      controllers: { left: {}, right: {} },
      actions: {
        '/actions/vrstick/in/LeftStick': { left: { x: bar ? 0.9 : x, y, bound: true } },
        [rightPath]: { right: { x: rx, y: ry, bound: rightAxis } },
      },
    });
  const tilt = (slot: number | null) => signal({ kind: 'tilt', slot });
  function trigger(hand: Hand) {
    for (const down of [true, false]) signal({ kind: 'key', hand, key: 'trigger', down });
  }
  function step(dx: -1 | 1) {
    const current = hud();
    assert.ok(current.rightIndex !== null);
    const target = (current.page - 1) * 8 + current.rightIndex + dx;
    const expected = kb.state.candidates?.[target];
    assert.ok(expected, '应当存在相邻候选词');
    const hand = config.swapButtons ? 'right' : 'left';
    const key = dx > 0 ? 'high' : 'low';
    for (const down of [true, false]) {
      signal({ kind: 'key', hand, key, down });
      // 空闲摇杆持续移动时选词仍然有效。
      stick(0, down ? 0.3 : -0.3);
      assert.equal(hud().page, 1 + Math.floor(target / 8));
      assert.equal(hud().rightIndex, target % 8);
      assert.equal(hud().selected, expected.text);
      assert.deepEqual(actions, []);
    }
  }
  console.log(
    bar
      ? 'Candidate bar + ' + (config.swapButtons ? 'A/B' : 'X/Y') + ' with left stick held'
      : rightAxis
        ? 'Right analog entry + left wheel'
        : 'Original wheels'
  );
  try {
    // Rime 会按已选词调整顺序。单独覆盖序号 2、5 和单轮盘跨页的第 10 项。
    const ranks = bar ? [2, 5, 10] : [2, 5];
    const trials: Case[] = [...cases, ...ranks.map((rank) => ({ pinyin: 'ni', rank }))];
    for (const trial of trials) {
      await ask({ kind: 'clear' });
      const digits = encode(trial.pinyin);
      let result: RimeResult | undefined;
      for (const digit of digits) {
        stick(0, 0);
        if (rightAxis && digit === '5') {
          stick(0, 0, 0.34, 0);
          for (let i = 0; i < 5; i++) {
            await delay(25);
            stick(0, 0, 0.34, 0);
          }
          assert.equal(hud().leftIndex, 8);
          assert.deepEqual(actions, []);
          stick(0, 0);
        } else if (digit === '5') {
          trigger('left');
        } else {
          const slot = '2369874'.indexOf(digit);
          if (rightAxis) {
            const angle = (slot * Math.PI) / 4;
            stick(0, 0, Math.sin(angle), Math.cos(angle));
            tilt(slot);
            stick(0, 0);
            tilt(null);
          } else if (bar) {
            tilt(slot);
            assert.deepEqual(actions, []);
            tilt(null);
          } else {
            const angle = (slot * Math.PI) / 4;
            stick(Math.sin(angle), Math.cos(angle));
            stick(0, 0);
          }
        }
        assert.equal(actions.length, 1, `Expected one keystroke for ${digit}`);
        const emitted = actions.shift();
        assert.ok(isRecord(emitted) && emitted['kind'] === 'key' && typeof emitted['code'] === 'string');
        const first = letters[Number(digit) - 2]?.[0];
        assert.ok(first);
        assert.equal(emitted['code'], 'Key' + first.toUpperCase());
        result = await ask({ kind: 'key', name: emitted['code'].slice(3).toLowerCase() });
        kb.update({ composition: result.composition, candidates: result.candidates });
      }
      assert.ok(result);
      const top = result.candidates
        .slice(0, 5)
        .map((c) => c.text)
        .join(' / ');
      console.log(`${digits}  ${result.composition}  [${top}]`);
      const slot = 'rank' in trial ? trial.rank - 1 : hud().right.indexOf(trial.word);
      const choice = result.candidates[slot];
      assert.ok(choice, '未找到候选词 ' + JSON.stringify(trial));
      stick(0, 0);
      if (bar) {
        assert.equal(hud().rightIndex, 0);
        if (hud().right.length > 1) {
          step(1);
          step(-1);
        }
        for (let i = 0; i < slot; i++) step(1);
      } else if (rightAxis) {
        const angle = (slot * Math.PI) / 4;
        stick(Math.sin(angle), Math.cos(angle));
        assert.equal(hud().selected, choice.text);
        assert.deepEqual(actions, []);
        stick(0, 0);
      } else {
        tilt(slot);
        assert.equal(hud().selected, choice.text);
        assert.deepEqual(actions, []);
        tilt(null);
      }
      // 摇杆回中仍应保留高亮的候选词。
      stick(0, 0);
      assert.equal(hud().right[slot % 8], choice.text);
      assert.deepEqual(actions, [], 'centering must not commit a candidate');
      assert.equal(hud().selected, choice.text);
      assert.equal(hud().composition, result.composition);
      assert.equal(hud().text, kb.state.text);
      trigger('right');
      assert.deepEqual(actions, [{ kind: 'select', index: choice.index }]);
      const action: unknown = actions.shift();
      assert.ok(isRecord(action) && action['kind'] === 'select' && typeof action['index'] === 'number');
      const selected = await ask({ kind: 'select', index: action['index'] });
      assert.equal(selected.commit, choice.text);
      assert.equal(selected.composition, '');
      console.log(`  select(${choice.index}) -> ${selected.commit}`);
      kb.update({ text: selected.commit, composition: '', candidates: [] });
    }
  } finally {
    dispose();
  }
}

const sandbox = mkdtempDisposableSync(path.join(tmpdir(), 'vrstick-rime-'));
try {
  await verify(sandbox.path);
} finally {
  sandbox.remove();
}
