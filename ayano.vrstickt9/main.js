// FoxPanel refreshes the main entry URL on upgrade but caches relative imports.
import { createInput } from './input.js?v=1.0.1-138e26dfce8d';
import { createDepth, trackedHands } from './depth.js?v=1.0.1-138e26dfce8d';

const SET = '/actions/vrstick';
const LEFT_SET = SET+'left', RIGHT_SET = SET+'right';
const composing = state => !!(state?.composition || state?.candidates?.length || state?.dictating);
const t9 = state => state?.packs?.find(pack => pack.id === 'yanuo.lang-t9') ??
  state?.packs?.find(pack => pack.layoutName === 't9-keys');

// Only SteamVR's active controller panel may capture input. The desktop trainer
// has no authority to start a VR session or issue keyboard actions.
export default {
  name: 'ayano.vrstickt9',
  apply(ctx) {
    const config = ctx.config ?? {};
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
    ctx.log?.('VRStick 1.0.1 ' + JSON.stringify(controls));
    const strength = Number.isFinite(config.vibration)
      ? Math.min(100, Math.max(0, config.vibration)) / 100 : .3;
    const kb = ctx.relay.use('keyboard');
    const panels = ctx.relay.use('panels');
    let session, previous, disposed = false;
    // 桌面组件设置是只读的。记住头显里的选择，桌面默认值改变后优先采用新值。
    let showKeyGuide = config.showKeyGuide !== false;
    function preference(key,base,restore) {
      let changed = false;
      const failed = () => ctx.log?.('VRStick: 无法读写快捷设置 '+key,'warn');
      if (ctx.storage?.get) {
        Promise.resolve(ctx.storage.get(key)).then(saved => {
          if (disposed || changed || typeof saved?.enabled !== 'boolean') return;
          if (saved.base !== base) return ctx.storage.delete?.(key);
          restore(saved.enabled);
        }).catch(failed);
      }
      return enabled => {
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
    ctx.bus.on('ayano.vrstickt9/menu-drawn', ticket => session?.depth.menuDrawn(ticket));
    // 统一以 FoxPanel 键盘的主题为准。外部切换只刷新显示，不写回旧的本地偏好。
    let dark = false;
    ctx.bus.on('ayano.vrstickt9/theme', value => {
      if (disposed || typeof value !== 'boolean' || value === dark) return;
      dark = value;
      session?.flow?.update(kb.state, undefined, dark);
    });
    const selected = () => !disposed && panels.state?.pad === ctx.id;
    // FoxPanel 的 dictate 是开关。先等待本次启动的回执，防止快按或外部停止时反向开麦。
    let speech = null;
    function finishSpeech() {
      clearInterval(speech.timer);
      speech = null;
    }
    function observeSpeech(state) {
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
        if (s.stopping && state.text === s.draft && performance.now()-s.endedAt < 1200) return;
        finishSpeech();
      }
    }
    function voice(owner, phase) {
      if (phase === 'start') {
        const state = kb.state;
        if (speech || owner !== session || !selected() || !owner.tracking ||
            !state?.canDictate || composing(state) || state.settings?.pinMessage) return false;
        const s = speech = {owner, draft:state.text, requested:performance.now()};
        // 如果整个帧流消失、没有收到松开事件，也要结束本次听写。
        s.timer = setInterval(() => {
          if (speech !== s) return;
          const now = performance.now();
          if (!s.started && now-s.requested > 3000 && !kb.state?.dictating) finishSpeech();
          else {
            if (!s.released && (!selected() || session !== owner || now-owner.lastFrame > 500)) {
              s.released = true;
              s.endedAt = now;
            }
            observeSpeech(kb.state);
          }
          if (!disposed && session === owner && (!speech || s.released)) sync();
        }, 250);
        kb.tell('act', {kind:'dictate'});
        return true;
      }
      if (speech?.owner !== owner) return false;
      speech.released = true;
      speech.endedAt = performance.now();
      observeSpeech(kb.state);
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
        t9: !!t9(kb.state),
        bound: !!session?.bound,
        compactVisible: !!session?.compactVisible,
        hud
      });
    }
    function leave() {
      const old = session;
      session = null;
      if (!old) return;
      old.flow.dispose();
      old.depth.dispose();
      old.handle.release();
      const state = kb.state;
      if (previous && state?.lang === old.target && !composing(state) &&
          state.packs.some(p => p.id === previous)) kb.tell('act',{kind:'lang',lang:previous});
      previous = null;
    }
    function enter() {
      const handle = ctx.xr.acquire({spaces:['raw','standing'],frames:true});
      const current = { handle, bound:false, tracking:false, lastFrame:0, hud:null, target:null,
        depth:createDepth(ctx,handle,{...config,performanceMode:controls.performanceMode}),spatial:false,handMask:0,compactVisible:false };
      session = current;
      // SteamVR grants priority per action set. In row mode request only the
      // typing axis, adding the left axis temporarily for menu navigation.
      let entrySet, menuAxis, waitForAxesUntil = 0;
      function selectAxes(quick) {
        const next = !controls.candidateBar ? SET : controls.swapSticks ? RIGHT_SET : LEFT_SET;
        const addLeft = next === RIGHT_SET && !!quick;
        if (entrySet === next && menuAxis === addLeft) return;
        const sets = [{name:next,block:true}];
        if (addLeft) sets.push({name:LEFT_SET,block:true});
        handle.setActionSets(sets);
        // 切换时 SteamVR 可能仍返回上一组的帧，不能把这几帧当掉线清空选词。
        if (entrySet && entrySet !== next && current.tracking) waitForAxesUntil = performance.now()+250;
        entrySet = next;
        menuAxis = addLeft;
      }
      selectAxes(false);
      const live = () => session === current && selected() && current.tracking;
      const flow = current.flow = createInput({
        ...controls,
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
          if (!['showTyping','autoSend'].includes(key) || !kb.state?.settings) return false;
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
          Array.from({length:8}, (_, i) => config['symbol' + layer + 'Slot' + (i+1)])) : undefined,
        copy(text) {
          const state = kb.state;
          if (!live() || speech || state?.dictating || state?.settings?.pinMessage ||
              !text || text !== state?.text || !ctx.app?.clipboard?.write) return false;
          // 内置 copy 优先选区。直接写入完整草稿，保留选区、光标和待选拼音。
          ctx.app.clipboard.write(text);
          return true;
        },
        draw(hud) {
          if (session !== current) return;
          selectAxes(hud.quick);
          if ((current.hud?.layerHint && !hud.layerHint) || (current.hud?.quick && !hud.quick)) {
            current.depth.hide();
            current.depth.resetMenu();
            current.spatial = false;
          }
          current.hud = hud;
          publish();
        },
        act(action) {
          if (!live() || current.hud?.quick || speech || kb.state?.dictating || kb.state?.settings?.pinMessage) return;
          kb.tell('act',action);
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
        const now = performance.now();
        if (current.tracking && now-current.lastFrame > 250) flow.suspend();
        current.tracking = true;
        current.lastFrame = now;
        const rightOnly = entrySet === RIGHT_SET;
        const stick = (!rightOnly || menuAxis)
          ? frame.actions[(entrySet === SET ? SET : LEFT_SET)+'/in/LeftStick']?.left : null;
        const rightAction = frame.actions[entrySet+'/in/RightStick'];
        const right = rightAction?.right;
        if (now < waitForAxesUntil && !(rightOnly ? right?.bound : stick?.bound)) return;
        waitForAxesUntil = 0;
        // The pad relay also delivers discrete right tilt if analog is unavailable.
        current.bound = rightOnly || !!stick?.bound;
        flow.binding(current.bound);
        const analog = controls.swapSticks && !!right?.bound &&
          Number.isFinite(right.x) && Number.isFinite(right.y);
        if (controls.swapSticks) {
          // A hot-reloaded component can outlive the XR worker's old manifest.
          // Report capability changes only, never typed text or controller values.
          const source = !rightAction ? 'missing' : analog ? 'analog' : 'unbound';
          if (source !== current.source) {
            current.source = source;
            ctx.log?.('VRStick RightStick=' + source);
          }
          flow.rightBinding(analog, !!rightAction);
        }
        if (stick?.bound) flow.left(stick.x,stick.y,now);
        if (current.bound && analog) flow.right(right.x,right.y,now);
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
      observeSpeech(kb.state);
      if (!selected()) {
        leave();
        publish();
        return;
      }
      if (!session) enter();
      const state = kb.state;
      const pack = t9(state);
      // Never discard a composition just to switch languages.
      if (pack && !session.target && !composing(state)) {
        session.target = pack.id;
        if (pack.id !== state.lang) {
          previous = state.lang;
          kb.tell('act',{kind:'lang',lang:pack.id});
        }
      }
      const phase = speech ? (speech.released || speech.owner !== session ? 'processing' : 'listening') : '';
      session.flow.update(state, phase, dark);
    }
    ctx.bus.on('ayano.vrstickt9/pad', event => {
      if (!selected() || !session?.tracking || performance.now()-session.lastFrame > 250) return;
      session.flow.signal(event);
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
};
