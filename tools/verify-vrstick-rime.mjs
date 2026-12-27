// Node 24.2+ on Windows. Pass the installed FoxPanel resources/app directory if needed.
// Uses only bundled binaries, schema and dictionaries. Temporary Rime data is discarded on exit.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import plugin from '../ayano.vrstickt9/main.js';

const input = process.argv[2] || process.env.FOXPANEL_APP;
assert.ok(input, '请通过参数或 FOXPANEL_APP 指定 FoxPanel 的 resources/app 目录。');
const app = path.resolve(input);
const { version } = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8'));
const legacy = /^0\.4\.2(?:-|$)/.test(version);
const vendor = path.join(app, 'vendor/rime');
const workerFile = path.join(app, 'dist/components/yanuo.ime/worker.js');
const schema = path.join(app, 'dist/components/yanuo.lang-t9/rime');
const koffi = path.join(app, 'node_modules/koffi/index.js');
for (const file of [workerFile, schema, koffi, path.join(vendor, 'rime.dll')]) {
  assert.ok(existsSync(file), `Missing ${file}. Supply the FoxPanel resources/app directory.`);
}

const letters = ['abc', 'def', 'ghi', 'jkl', 'mno', 'pqrs', 'tuv', 'wxyz'];
const encode = spelling => [...spelling].map(c => letters.findIndex(group => group.includes(c)) + 2).join('');
const cases = [['你好', 'nihao'], ['谢谢', 'xiexie'], ['再见', 'zaijian'], ['在吗', 'zaima'], ['没关系', 'meiguanxi']];
assert.equal(encode('nihao'), '64426');

async function verify(root) {
  const paths = {
    dll: path.join(vendor, 'rime.dll'),
    shared: path.join(vendor, 'data') + path.sep,
    user: path.join(root, 'user'),
    staging: path.join(root, 'build'),
    prebuilt: path.join(root, 'prebuilt')
  };
  mkdirSync(paths.staging);
  mkdirSync(paths.prebuilt);
  cpSync(schema, paths.user, { recursive: true });
  writeFileSync(path.join(paths.user, 'default.custom.yaml'), 'patch:\n  schema_list:\n    - schema: t9_pinyin\n');

  const worker = new Worker(workerFile, { workerData: { koffi: pathToFileURL(koffi).href } });
  let sequence = 0;
  async function ask(req) {
    const id = ++sequence;
    const message = once(worker, 'message', { signal: AbortSignal.timeout(90000) });
    worker.postMessage({ kind: 'request', id, req });
    const [response] = await message;
    assert.equal(response.id, id);
    if (response.error) throw Error(response.error);
    return legacy ? response.ok : response.reply;
  }
  const key = name => ask({ kind: 'key', name });
  try {
    console.log('FoxPanel', version, 'Rime');
    // 0.4.2 restores the selected schema and switches during init, before the first schema request.
    await ask(legacy ? { kind: 'init', paths, schema: null, switches: {} } : { kind: 'init', paths });
    await ask({ kind: 'schema', id: 't9_pinyin', switches: { zh_simp_s2t: false } });
    await verifyInput(ask, { swapButtons: false, swapSticks: false, candidateBar: false, instantSend: false });
    await verifyInput(ask, { swapButtons: true, swapSticks: true, candidateBar: false, instantSend: true });
    await verifyInput(ask, { swapButtons: false, swapSticks: true, candidateBar: true, instantSend: true });
    await verifyInput(ask, { swapButtons: true, swapSticks: true, candidateBar: true, instantSend: true });
    await ask({ kind: 'clear' });
    const first = await key('m');
    const ni = await key('g');
    // 0.4.2 returns up to 200 candidates in one reply and has no worker-side slice request.
    assert.ok(ni.candidates.length >= 12);
    if (!legacy) {
      const next = await ask({ kind: 'slice', from: 6, limit: 6 });
      assert.deepEqual(next.items, ni.candidates.slice(6, 12));
      console.log('PASS 6-item worker slice');
    }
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

// The only external engine is a private Rime worker. Neither UI nor XR services
// are connected to the running FoxPanel instance.
async function verifyInput(ask, config) {
  const pack = { id: 'yanuo.lang-t9', schema: 't9_pinyin', layoutName: 't9-keys' };
  let frame, input, notify, hud, done, visible;
  const actions = [];
  const kb = {
    state: { pack, packs: [pack], lang: pack.id, ...(legacy ? {ready:true} : {status:'ready'}),
      text: '', composition: '', candidates: [] },
    tell(method, action) {
      assert.equal(method, 'act');
      assert.notEqual(action.kind, 'send', 'typing and picking a word must never send a message');
      actions.push(action);
    },
    watch(fn) { notify = fn; }
  };
  const panels = { state: legacy ? {connected:true} : {pad:plugin.name, connected:true}, watch() {} };
  const handle = { onFrame(fn) { frame = fn; }, onEvent() {}, release() {}, pulse() {}, setActionSets() {} };
  plugin.apply({
    id: plugin.name, config,
    relay: { use: name => name === 'keyboard' ? kb : panels }, xr: { acquire: () => handle },
    bus: { on(channel, fn) {
      if (channel === plugin.name + '/pad') input = fn;
      if (channel === plugin.name + '/visible') visible = fn;
    } }, state: { set: s => { hud = s.hud; } },
    effect: fn => { done = fn(); }
  });
  if (legacy) {
    assert.equal(frame, undefined, 'hidden panel must not capture input');
    visible(true);
  }
  const bar = config.candidateBar;
  // Exercise both right-stick sources: analog with X/Y, discrete tilt with swapped A/B.
  const rightAxis = config.swapSticks && (!bar || !config.swapButtons);
  const stick = (x, y, rx=0, ry=0) => frame({
    session: 'tracking', controllers: { left: {}, right: {} },
    actions: {
      '/actions/vrstick/in/LeftStick': { left: { x:bar ? .9 : x, y, bound: true } },
      [bar ? '/actions/vrstickright/in/RightStick' : '/actions/vrstick/in/RightStick']: { right: { x:rx, y:ry, bound:rightAxis } }
    }
  });
  const tilt = slot => input({ kind: 'tilt', slot });
  function trigger(hand) {
    for (const down of [true, false]) input({ kind: 'key', hand, key: 'trigger', down });
  }
  function step(dx) {
    const target = (hud.page - 1) * 8 + hud.rightIndex + dx;
    const expected = kb.state.candidates[target];
    assert.ok(expected, 'expected an adjacent candidate');
    const hand = config.swapButtons ? 'right' : 'left';
    const key = dx > 0 ? 'high' : 'low';
    for (const down of [true,false]) {
      input({kind:'key',hand,key,down});
      // The free hand is still moving while the word is highlighted.
      stick(0,down ? .3 : -.3);
      assert.equal(hud.page, 1 + Math.floor(target / 8));
      assert.equal(hud.rightIndex, target % 8);
      assert.equal(hud.selected, expected.text);
      assert.deepEqual(actions, []);
    }
  }
  console.log(bar ? 'Candidate bar + '+(config.swapButtons ? 'A/B' : 'X/Y')+' with left stick held' :
    rightAxis ? 'Right analog entry + left wheel' : 'Original wheels');
  try {
    // Rime learns from each commit. Exercise ranks 2 and 5 in every mode
    // plus rank 10 on page two in single-wheel mode,
    // independently of the order in which the five phrases happen to appear.
    const ranks = bar ? [2, 5, 10] : [2, 5];
    for (const [word, pinyin, rank] of [...cases, ...ranks.map(n => [null, 'ni', n])]) {
      await ask({ kind: 'clear' });
      const digits = encode(pinyin);
      let result;
      for (const digit of digits) {
        stick(0, 0);
        if (rightAxis && digit === '5') {
          stick(0,0,.34,0);
          for (let i=0;i<5;i++) {
            await new Promise(resolve => setTimeout(resolve,25));
            stick(0,0,.34,0);
          }
          assert.equal(hud.leftIndex, 8);
          assert.deepEqual(actions, []);
          stick(0,0);
        } else if (digit === '5') {
          trigger('left');
        } else {
          const slot = '2369874'.indexOf(digit);
          if (rightAxis) {
            const angle = slot * Math.PI / 4;
            stick(0,0,Math.sin(angle), Math.cos(angle));
            tilt(slot);
            stick(0,0);
            tilt(null);
          } else if (bar) {
            tilt(slot);
            assert.deepEqual(actions, []);
            tilt(null);
          } else {
            const angle = slot * Math.PI / 4;
            stick(Math.sin(angle), Math.cos(angle));
            stick(0, 0);
          }
        }
        assert.equal(actions.length, 1, `Expected one keystroke for ${digit}`);
        const emitted = actions.shift();
        assert.equal(emitted.code, 'Key' + letters[Number(digit) - 2][0].toUpperCase());
        result = await ask({ kind: 'key', name: emitted.code.slice(3).toLowerCase() });
        kb.state = { ...kb.state, composition: result.composition, candidates: result.candidates };
        notify();
      }
      const top = result.candidates.slice(0, 5).map(c => c.text).join(' / ');
      console.log(`${digits}  ${result.composition}  [${top}]`);
      const slot = rank ? rank - 1 : hud.right.indexOf(word);
      const choice = result.candidates[slot];
      assert.ok(choice, `Candidate not found: ${word ?? 'rank ' + rank}`);
      stick(0, 0);
      if (bar) {
        assert.equal(hud.rightIndex, 0);
        if (hud.right.length > 1) {
          step(1);
          step(-1);
        }
        for (let i = 0; i < slot; i++) step(1);
      } else if (rightAxis) {
        const angle = slot * Math.PI / 4;
        stick(Math.sin(angle),Math.cos(angle));
        assert.equal(hud.selected, choice.text);
        assert.deepEqual(actions, []);
        stick(0,0);
      } else {
        tilt(slot);
        assert.equal(hud.selected, choice.text);
        assert.deepEqual(actions, []);
        tilt(null);
      }
      // Returning the entry stick to center must preserve the highlighted word.
      stick(0, 0);
      assert.equal(hud.right[slot % 8], choice.text);
      assert.deepEqual(actions, [], 'centering must not commit a candidate');
      assert.equal(hud.selected, choice.text);
      assert.equal(hud.composition, result.composition);
      assert.equal(hud.text, kb.state.text);
      trigger('right');
      assert.deepEqual(actions, [{ kind: 'select', index: choice.index }]);
      const selected = await ask(actions.shift());
      assert.equal(selected.commit, choice.text);
      assert.equal(selected.composition, '');
      console.log(`  select(${choice.index}) -> ${selected.commit}`);
      kb.state = { ...kb.state, text: selected.commit, composition: '', candidates: [] };
      notify();
    }
  } finally {
    done();
  }
}

const sandbox = mkdtempDisposableSync(path.join(tmpdir(), 'vrstick-rime-'));
try {
  await verify(sandbox.path);
} finally {
  sandbox.remove();
}
