import type { MainContext, XrHandle } from '@konkon-lab/foxpanel-sdk';
import { createInput, isKeyboard } from './input.ts';
import { connectAssist, sameCandidates, sameDraft } from './adapter.ts';
import type { InputAction } from './input.ts';
import type { InputFlow, InputKeyboard, HudModel, VoiceCommand } from './input.ts';
import { createDepth, trackedHands } from './depth.ts';
import { readConfig, isRecord } from './types.ts';
import { systemClock, type Clock } from './clock.ts';

const SET = '/actions/vrstick';
const LEFT_SET = SET + 'left', RIGHT_SET = SET + 'right';

interface Session {
  handle: XrHandle;
  depth: ReturnType<typeof createDepth>;
  flow?: InputFlow;
  hud: HudModel | null;
  target: string | null;
  bound: boolean;
  tracking: boolean;
  lastFrame: number;
  spatial: boolean;
  handMask: number;
  compactVisible: boolean;
  source?: 'missing' | 'analog' | 'unbound';
  replacing?: { before: Keyboard; text: string; when: number; queue: InputAction[] };
}

interface Speech {
  owner: Session;
  draft: string;
  requested: number;
  endedAt: number;
  stopTimer?: () => void;
  started?: boolean;
  released?: boolean;
  stopping?: boolean;
}

interface Language { id: string; layoutName?: string; schema?: string }
type Keyboard = InputKeyboard & { packs?: Language[] };

function language(value: unknown): value is Language {
  return isRecord(value) && typeof value['id'] === 'string' &&
    (value['layoutName'] === undefined || typeof value['layoutName'] === 'string') &&
    (value['schema'] === undefined || typeof value['schema'] === 'string');
}

function validKeyboard(value: unknown): value is Keyboard {
  if (!isKeyboard(value)) return false;
  if (!('packs' in value)) return true;
  if (!Array.isArray(value.packs)) return false;
  for (const pack of value.packs) if (!language(pack)) return false;
  return true;
}

function keyboard(value: unknown): Keyboard | null {
  return validKeyboard(value) ? value : null;
}

const composing = (state: Keyboard | null) => !!(state?.composition || state?.candidates?.length || state?.dictating);

// 按布局和输入方案识别九宫格，兼容提供同类布局的其他语言包。
function t9(state: Keyboard | null): Language | undefined {
  let fallback: Language | undefined;
  for (const pack of state?.packs ?? []) {
    if (pack.layoutName !== 't9-keys') continue;
    if (pack.schema === 't9_pinyin' && pack.id === state?.lang) return pack;
    if (!fallback || (fallback.schema !== 't9_pinyin' && pack.schema === 't9_pinyin')) fallback = pack;
  }
  return fallback;
}

// 只有 SteamVR 选中的面板能接管手柄。
export default {
  name: 'ayano.vrstickt9',
  apply(ctx: MainContext) { start(ctx, systemClock); }
};

export function start(ctx: MainContext, clock: Clock): void {
  const config = readConfig(ctx.config);
  const nowMs = () => clock.now();
  // 旧版开关开启时为左握语音，新开关开启时为双握发送。
  const splitGrips = typeof config.dualGripSend === 'boolean'
    ? !config.dualGripSend : config.splitGrips !== false;
  const controls = {
    performanceMode: config.performanceMode === true,
    followHands: config.followHands === true,
    swapSticks: config.swapSticks === true,
    swapButtons: config.swapButtons === true,
    candidateBar: config.candidateBar === true,
    splitGrips,
    instantSend: splitGrips ? config.rightHoldSend !== true : config.instantSend !== false,
    sendMs: splitGrips ? config.rightHoldMs : config.sendMs
  };
  ctx.log?.('VRStick 1.0.2 ' + JSON.stringify(controls));
  const strength = config.vibration !== undefined
    ? Math.min(100, Math.max(0, config.vibration)) / 100 : .3;
  const kb = ctx.relay.use('keyboard');
  const panels = ctx.relay.use('panels');
  let session: Session | null = null;
  const assist = connectAssist(ctx.relay.use('input-assist'), () => {
    if (!session) return;
    delete session.replacing;
    session.flow?.refreshAssist();
  });
  let previous: string | null = null;
  let disposed = false;
  let hasT9 = false;
  // 桌面组件设置是只读的。记住头显里的选择，桌面默认值改变后优先采用新值。
  let showKeyGuide = config.showKeyGuide !== false;
  function preference(key: string, base: boolean, restore: (enabled: boolean) => void) {
    let changed = false;
    const failed = () => ctx.log?.('VRStick: 无法读写快捷设置 '+key,'warn');
    if (ctx.storage?.get) {
      Promise.resolve(ctx.storage.get(key)).then(async saved => {
        if (disposed || changed || !isRecord(saved) || typeof saved['enabled'] !== 'boolean') return;
        if (saved['base'] !== base) {
          await ctx.storage.delete?.(key);
          return;
        }
        restore(saved['enabled']);
      }).catch(failed);
    }
    return (enabled: boolean) => {
      changed = true;
      Promise.resolve(ctx.storage?.set?.(key,{base,enabled})).catch(failed);
    };
  }
  const saveGuide = preference('guide',showKeyGuide,enabled => {
    showKeyGuide = enabled;
    session?.flow?.setKeyGuide(enabled);
  });
  const saveWheel = preference('wheel',controls.candidateBar,enabled => {
    controls.candidateBar = enabled;
    session?.flow?.setCandidateBar(enabled);
  });
  const savePerformance = preference('performanceMode',controls.performanceMode,enabled => {
    if (controls.performanceMode === enabled) return;
    if (session && !session.depth.setPerformanceMode(enabled)) return;
    controls.performanceMode = enabled;
    session?.flow?.setPerformanceMode(enabled);
  });
  ctx.bus.on('ayano.vrstickt9/menu-drawn', ticket => { if (typeof ticket === 'number' && Number.isSafeInteger(ticket)) session?.depth.menuDrawn(ticket); });
  // 统一以 FoxPanel 键盘的主题为准。外部切换只刷新显示，不写回旧的本地偏好。
  let dark = false;
  ctx.bus.on('ayano.vrstickt9/theme', value => {
    if (disposed || typeof value !== 'boolean' || value === dark) return;
    dark = value;
    session?.flow?.update(keyboard(kb.state), undefined, dark);
  });
  const selected = () => !disposed && panels.state?.pad === ctx.id;
  // FoxPanel 的 dictate 是开关。先等待本次启动的回执，防止快按或外部停止时反向开麦。
  let speech: Speech | null = null;
  function finishSpeech() {
    speech?.stopTimer?.();
    speech = null;
  }
  function observeSpeech(state: Keyboard | null) {
    const s = speech;
    if (!s) return;
    if (!state || state.canDictate === false) {
      finishSpeech();
      if (state?.dictating && s.started && !s.stopping) kb.tell('act', {kind:'dictate'});
      return;
    }
    if (state.dictating) {
      s.started = true;
      if (s.released && !s.stopping) {
        s.stopping = true;
        kb.tell('act', {kind:'dictate'});
      }
    } else if (s.started) {
      // 本地识别可能在关麦后才写回。结果只由 IME 插入一次。
      if (s.stopping && state.text === s.draft && clock.now()-s.endedAt < 1200) return;
      finishSpeech();
    }
  }
  function voice(owner: Session, phase: VoiceCommand): boolean | 'pending' {
    if (phase === 'start') {
      const state = keyboard(kb.state);
      if (speech || owner !== session || !selected() || !owner.tracking ||
          !state?.canDictate || composing(state) || state.settings?.pinMessage) return false;
      const s: Speech = {owner, draft: state.text, requested: clock.now(), endedAt: 0};
      speech = s;
      // 如果整个帧流消失、没有收到松开事件，也要结束本次语音输入。
      s.stopTimer = clock.repeat(() => {
        if (speech !== s) return;
        const now = clock.now();
        if (!s.started && now-s.requested > 3000 && !keyboard(kb.state)?.dictating) finishSpeech();
        else {
          if (!s.released && (!selected() || session !== owner || now-owner.lastFrame > 500)) {
            s.released = true;
            s.endedAt = now;
          }
          observeSpeech(keyboard(kb.state));
        }
        if (!disposed && session === owner && (!speech || s.released)) sync();
      }, 250);
      kb.tell('act', {kind:'dictate'});
      return true;
    }
    if (speech?.owner !== owner) return false;
    speech.released = true;
    speech.endedAt = clock.now();
    observeSpeech(keyboard(kb.state));
    return speech ? 'pending' : true;
  }
  function publish() {
    const hud = session?.hud ? {...session.hud,
      handMask:session.handMask,
      spatialHint:session.spatial && !!session.hud.layerHint,
      spatialMenu:session.spatial && !!session.hud.quick} : null;
    session?.depth.update?.(hud);
    ctx.state.set({
      active: !!session,
      connected: !!panels.state?.connected,
      t9: hasT9,
      bound: !!session?.bound,
      compactVisible: !!session?.compactVisible,
      hud
    });
  }
  function leave() {
    const old = session;
    session = null;
    if (!old) return;
    old.flow?.dispose();
    old.depth.dispose();
    old.handle.release();
    const state = keyboard(kb.state);
    if (previous && state?.lang === old.target && !composing(state) &&
        state.packs?.some(p => p.id === previous)) kb.tell('act',{kind:'lang',lang:previous});
    previous = null;
  }
  function enter() {
    const handle = ctx.xr.acquire({spaces:['raw','standing'],frames:true});
    const current: Session = { handle, bound:false, tracking:false, lastFrame:0, hud:null, target:null,
      depth:createDepth(ctx,handle,{...config,performanceMode:controls.performanceMode}, nowMs),spatial:false,handMask:0,compactVisible:false };
    session = current;
    // 单轮盘只接管打字杆，打开菜单后再临时申请左杆。
    let entrySet: string | undefined, menuAxis: boolean | undefined, waitForAxesUntil = 0;
    function selectAxes(quick: boolean) {
      const next = !controls.candidateBar ? SET : controls.swapSticks ? RIGHT_SET : LEFT_SET;
      const addLeft = next === RIGHT_SET && !!quick;
      if (entrySet === next && menuAxis === addLeft) return;
      const sets = [{name:next,block:true}];
      if (addLeft) sets.push({name:LEFT_SET,block:true});
      handle.setActionSets(sets);
      // 切换时 SteamVR 可能仍返回上一组的帧，不能把这几帧当掉线清空选词。
      if (entrySet && entrySet !== next && current.tracking) waitForAxesUntil = clock.now()+250;
      entrySet = next;
      menuAxis = addLeft;
    }
    selectAxes(false);
    const live = () => session === current && selected() && current.tracking;
    const flow = current.flow = createInput({
      ...controls,
      assist,
      clock: nowMs,
      dark, showKeyGuide,
      setSetting(key,value) {
        if (!live() || typeof value !== 'boolean') return false;
        if (key === 'showKeyGuide') {
          saveGuide(value);
          showKeyGuide = value;
          return true;
        }
        if (key === 'candidateBar') {
          saveWheel(value);
          controls.candidateBar = value;
          return true;
        }
        if (key === 'performanceMode') {
          if (!current.depth.setPerformanceMode(value)) return false;
          controls.performanceMode = value;
          savePerformance(value);
          return true;
        }
        if (key === 'dark') {
          ctx.bus.send('ayano.vrstickt9/set-theme',value);
          dark = value;
          return true;
        }
        if (!['showTyping','autoSend'].includes(key) || !keyboard(kb.state)?.settings) return false;
        kb.tell('act',{kind:'settings',patch:{[key]:value}});
        return true;
      },
      leftInnerPct: config.leftInnerPct,
      leftOuterPct: config.leftOuterPct,
      rightInnerPct: config.rightInnerPct,
      rightOuterPct: config.rightOuterPct,
      voice: phase => voice(current, phase),
      auxiliaryPad: true,
      modeMs: config.modeMs,
      copyMs: config.copyMs,
      symbolRows: config.customSymbols === true ? [1,2].map(layer =>
        Array.from({length:8}, (_, i) => config[`symbol${layer}Slot${i+1}`])) : undefined,
      copy(text) {
        const state = keyboard(kb.state);
        if (!live() || speech || state?.dictating || state?.settings?.pinMessage ||
            !text || text !== state?.text || !ctx.app?.clipboard?.write) return false;
        // 内置 copy 优先选区。直接写入完整草稿，保留选区、光标和待选拼音。
        ctx.app.clipboard.write(text);
        return true;
      },
      draw(hud) {
        if (session !== current) return;
        selectAxes(!!hud.quick);
        if ((current.hud?.layerHint && !hud.layerHint) || (current.hud?.quick && !hud.quick)) {
          current.depth.hide();
          current.depth.resetMenu();
          current.spatial = false;
        }
        current.hud = hud;
        publish();
      },
      act(action, snapshot, replace) {
        const state = keyboard(kb.state);
        if (!state || !live() || current.hud?.quick || speech || state.dictating || state.settings?.pinMessage) return false;
        if (current.replacing && clock.now() - current.replacing.when >= 1500) delete current.replacing;
        if (current.replacing) {
          const { queue } = current.replacing;
          if (action.kind === 'key' && /^Key[ADGJMPTW]$/.test(action.code) && queue.length < 36) {
            queue.push(action);
            return true;
          }
          if (action.kind === 'key' && (action.code === 'Backspace' || action.code === 'Delete')) delete current.replacing;
          return false;
        }
        if (snapshot && (!assist.state || state.status !== 'ready' || !sameDraft(state, snapshot) ||
            !sameCandidates(state, snapshot))) return false;
        if (replace) {
          // 外部词没有引擎下标。先取消这一段拼音，等宿主确认正文不变再插入。
          if (!snapshot || action.kind !== 'text' || !assist.state?.lexicons || !state.composition) return false;
          current.replacing = { before: state, text: action.text, when: clock.now(), queue: [] };
          kb.tell('act', { kind: 'key', code: 'Delete', shift: false });
          return true;
        }
        // 宿主可能已经开始拼音输入，但面板尚未收到更新。
        if ((snapshot || current.hud?.english) && action.kind === 'text' && composing(state)) return false;
        kb.tell('act',action);
        return true;
      },
      slice: (from,count) => kb.call('candidateSlice',from,count),
      pulse(hand) {
        if (strength > 0 && live()) handle.pulse(hand,entrySet+'/out/Haptic',.023,strength);
      }
    });
    flow.binding(false);
    ctx.bus.send?.('ayano.vrstickt9/read-theme');
    function lost(mask = 0) {
      if (session !== current) return;
      waitForAxesUntil = 0;
      current.handMask = mask;
      current.tracking = current.bound = false;
      delete current.replacing;
      current.depth.suspend?.();
      current.compactVisible = false;
      current.depth.hide();
      current.depth.resetMenu();
      current.spatial = false;
      // 断连时一次清空绑定和待提交手势，即使摇杆原本未绑定也需要重置。
      flow.suspend({isBound:false});
    }
    handle.onEvent(e => { if (e.kind === 'disconnected') lost(); });
    handle.onFrame(frame => {
      if (session !== current || !selected()) return;
      // FoxPanel 丢失追踪时保留上一帧位置。只在有效性改变时更新页面，避免留下悬空轮盘。
      // 快捷设置只读取按键和摇杆，轮盘隐藏时不再追踪手部图层。
      const mask = current.hud?.quick ? current.handMask : controls.followHands ? trackedHands(frame) : 0;
      const changedHands = current.handMask !== mask;
      current.handMask = mask;
      if (frame.session !== 'tracking' || frame.dashboard ||
          !frame.controllers?.left || !frame.controllers?.right) {
        if (current.tracking) lost(mask);
        else if (changedHands) publish();
        return;
      }
      const now = clock.now();
      if (current.tracking && now-current.lastFrame > 250) {
        delete current.replacing;
        flow.suspend();
      }
      current.tracking = true;
      current.lastFrame = now;
      const rightOnly = entrySet === RIGHT_SET;
      const stick = (!rightOnly || menuAxis)
        ? frame.actions[(entrySet === SET ? SET : LEFT_SET)+'/in/LeftStick']?.left : null;
      const rightAction = frame.actions[entrySet+'/in/RightStick'];
      const right = rightAction?.right;
      if (now < waitForAxesUntil && !(rightOnly ? right?.bound : stick?.bound)) return;
      waitForAxesUntil = 0;
      // 推幅读数缺失时仍接收宿主的右杆方向事件。
      current.bound = rightOnly || !!stick?.bound;
      flow.binding(current.bound);
      const analog = controls.swapSticks && !!right?.bound &&
        Number.isFinite(right.x) && Number.isFinite(right.y);
      if (controls.swapSticks) {
        // 热重载后动作清单可能尚未刷新。只记录绑定状态变化。
        const source = !rightAction ? 'missing' : analog ? 'analog' : 'unbound';
        if (source !== current.source) {
          current.source = source;
          ctx.log?.('VRStick RightStick=' + source);
        }
        flow.rightBinding(analog, !!rightAction);
      }
      if (stick?.bound) flow.left(stick.x,stick.y,now);
      if (current.bound && analog && right) flow.right(right.x,right.y,now);
      flow.tick(now);
      const visible = current.depth.frame(frame,current.hud,now);
      const compact = !!current.depth.compactVisible;
      if (changedHands || visible !== current.spatial || compact !== current.compactVisible) {
        current.compactVisible = compact;
        current.spatial = visible;
        publish();
      }
    });
  }
  function sync() {
    if (disposed) return;
    const state = keyboard(kb.state);
    const pack = t9(state);
    hasT9 = !!pack;
    observeSpeech(state);
    if (!selected()) {
      leave();
      publish();
      return;
    }
    if (!session) enter();
    const pending = session?.replacing;
    if (session && pending) {
      const { before, text, when, queue } = pending;
      const same = state && clock.now() - when < 1500 && session.tracking && session.bound &&
        !session.hud?.quick && !speech && assist.state?.lexicons && sameDraft(state, before);
      if (same && state && sameCandidates(state, before)) return;
      delete session.replacing;
      if (same && !composing(state)) {
        kb.tell('act', { kind: 'text', text });
        for (const digit of queue) kb.tell('act', digit);
        return;
      }
    }
    // 等待用户确认当前输入，再切换到九宫格。
    if (!session) return;
    if (state && pack && !session.target && !composing(state)) {
      session.target = pack.id;
      if (pack.id !== state.lang) {
        previous = state.lang ?? null;
        kb.tell('act',{kind:'lang',lang:pack.id});
      }
    }
    const phase = speech ? (speech.released || speech.owner !== session ? 'processing' : 'listening') : '';
    session.flow?.update(state, phase, dark);
  }
  ctx.bus.on('ayano.vrstickt9/pad', event => {
    if (!selected() || !session?.tracking || clock.now()-session.lastFrame > 250) return;
    session.flow?.signal(event);
  });
  ctx.effect(() => () => {
    disposed = true;
    leave();
    if (speech) finishSpeech();
  });
  kb.watch(sync);
  panels.watch(sync);
  sync();
}
