// 由 src/main.ts 生成，请修改源码。
// ayano.vrstickt9/src/main.ts
import { createInput, isKeyboard } from "./input.js?v=1.0.1-1a072101aebe";
import { createDepth, trackedHands } from "./depth.js?v=1.0.1-1a072101aebe";

// ayano.vrstickt9/src/types.ts
var flags = [
  "followHands",
  "swapSticks",
  "swapButtons",
  "candidateBar",
  "showCandidateList",
  "customSymbols",
  "showKeyGuide",
  "performanceMode",
  "dualGripSend",
  "rightHoldSend",
  "instantSend",
  "splitGrips"
];
var numbers = [
  "rightHoldMs",
  "sendMs",
  "modeMs",
  "copyMs",
  "vibration",
  "size",
  "heightCm",
  "menuHeightCm",
  "offsetCm",
  "opacity",
  "leftInnerPct",
  "leftOuterPct",
  "rightInnerPct",
  "rightOuterPct"
];
var colors = ["highlightColor", "customHighlight"];
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function readConfig(raw) {
  const config = {};
  if (!isRecord(raw)) return config;
  for (const key of flags) {
    const value = raw[key];
    if (typeof value === "boolean") config[key] = value;
  }
  for (const key of numbers) {
    const value = raw[key];
    if (typeof value === "number" && Number.isFinite(value)) config[key] = value;
  }
  for (const key of colors) {
    const value = raw[key];
    if (typeof value === "string") config[key] = value;
  }
  for (const layer of [1, 2]) {
    for (let slot = 1; slot <= 8; slot++) {
      const key = `symbol${layer}Slot${slot}`;
      const value = raw[key];
      if (typeof value === "string") config[key] = value;
    }
  }
  return config;
}

// ayano.vrstickt9/src/clock.ts
var systemClock = {
  now: () => performance.now(),
  repeat(task, interval) {
    const timer = setInterval(task, interval);
    return () => clearInterval(timer);
  }
};

// ayano.vrstickt9/src/main.ts
var SET = "/actions/vrstick";
var LEFT_SET = SET + "left";
var RIGHT_SET = SET + "right";
function language(value) {
  return isRecord(value) && typeof value["id"] === "string" && (value["layoutName"] === void 0 || typeof value["layoutName"] === "string") && (value["schema"] === void 0 || typeof value["schema"] === "string");
}
function validKeyboard(value) {
  if (!isKeyboard(value)) return false;
  if (!("packs" in value)) return true;
  if (!Array.isArray(value.packs)) return false;
  for (const pack of value.packs) if (!language(pack)) return false;
  return true;
}
function keyboard(value) {
  return validKeyboard(value) ? value : null;
}
var composing = (state) => !!(state?.composition || state?.candidates?.length || state?.dictating);
function t9(state) {
  let fallback;
  for (const pack of state?.packs ?? []) {
    if (pack.layoutName !== "t9-keys") continue;
    if (pack.schema === "t9_pinyin" && pack.id === state?.lang) return pack;
    if (!fallback || fallback.schema !== "t9_pinyin" && pack.schema === "t9_pinyin") fallback = pack;
  }
  return fallback;
}
var main_default = {
  name: "ayano.vrstickt9",
  apply(ctx) {
    start(ctx, systemClock);
  }
};
function start(ctx, clock) {
  const config = readConfig(ctx.config);
  const nowMs = () => clock.now();
  const splitGrips = typeof config.dualGripSend === "boolean" ? !config.dualGripSend : config.splitGrips !== false;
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
  ctx.log?.("VRStick 1.0.1 " + JSON.stringify(controls));
  const strength = config.vibration !== void 0 ? Math.min(100, Math.max(0, config.vibration)) / 100 : 0.3;
  const kb = ctx.relay.use("keyboard");
  const panels = ctx.relay.use("panels");
  let session = null;
  let previous = null;
  let disposed = false;
  let hasT9 = false;
  let showKeyGuide = config.showKeyGuide !== false;
  function preference(key, base, restore) {
    let changed = false;
    const failed = () => ctx.log?.("VRStick: 无法读写快捷设置 " + key, "warn");
    if (ctx.storage?.get) {
      Promise.resolve(ctx.storage.get(key)).then(async (saved) => {
        if (disposed || changed || !isRecord(saved) || typeof saved["enabled"] !== "boolean") return;
        if (saved["base"] !== base) {
          await ctx.storage.delete?.(key);
          return;
        }
        restore(saved["enabled"]);
      }).catch(failed);
    }
    return (enabled) => {
      changed = true;
      Promise.resolve(ctx.storage?.set?.(key, { base, enabled })).catch(failed);
    };
  }
  const saveGuide = preference("guide", showKeyGuide, (enabled) => {
    showKeyGuide = enabled;
    session?.flow?.setKeyGuide(enabled);
  });
  const saveWheel = preference("wheel", controls.candidateBar, (enabled) => {
    controls.candidateBar = enabled;
    session?.flow?.setCandidateBar(enabled);
  });
  const savePerformance = preference("performanceMode", controls.performanceMode, (enabled) => {
    if (controls.performanceMode === enabled) return;
    if (session && !session.depth.setPerformanceMode(enabled)) return;
    controls.performanceMode = enabled;
    session?.flow?.setPerformanceMode(enabled);
  });
  ctx.bus.on("ayano.vrstickt9/menu-drawn", (ticket) => {
    if (typeof ticket === "number" && Number.isSafeInteger(ticket)) session?.depth.menuDrawn(ticket);
  });
  let dark = false;
  ctx.bus.on("ayano.vrstickt9/theme", (value) => {
    if (disposed || typeof value !== "boolean" || value === dark) return;
    dark = value;
    session?.flow?.update(keyboard(kb.state), void 0, dark);
  });
  let legacyVisible = false, legacyConnected = false;
  const legacyPanel = () => {
    const state = panels.state;
    return isRecord(state) && state["connected"] === true && !("pad" in state);
  };
  const selected = () => !disposed && (panels.state?.pad === ctx.id || legacyVisible && legacyPanel());
  function syncPanel() {
    const connected = legacyPanel();
    if (!connected) legacyVisible = false;
    const ask = connected && !legacyConnected;
    legacyConnected = connected;
    if (ask) ctx.bus.send?.("ayano.vrstickt9/read-visible");
    sync();
  }
  ctx.bus.on("ayano.vrstickt9/visible", (value) => {
    if (disposed || !legacyPanel() || typeof value !== "boolean" || value === legacyVisible) return;
    legacyVisible = value;
    sync();
  });
  let speech = null;
  function finishSpeech() {
    speech?.stopTimer?.();
    speech = null;
  }
  function observeSpeech(state) {
    const s = speech;
    if (!s) return;
    if (!state || state.canDictate === false) {
      finishSpeech();
      if (state?.dictating && s.started && !s.stopping) kb.tell("act", { kind: "dictate" });
      return;
    }
    if (state.dictating) {
      s.started = true;
      if (s.released && !s.stopping) {
        s.stopping = true;
        kb.tell("act", { kind: "dictate" });
      }
    } else if (s.started) {
      if (s.stopping && state.text === s.draft && clock.now() - s.endedAt < 1200) return;
      finishSpeech();
    }
  }
  function voice(owner, phase) {
    if (phase === "start") {
      const state = keyboard(kb.state);
      if (speech || owner !== session || !selected() || !owner.tracking || !state?.canDictate || composing(state) || state.settings?.pinMessage) return false;
      const s = { owner, draft: state.text, requested: clock.now(), endedAt: 0 };
      speech = s;
      s.stopTimer = clock.repeat(() => {
        if (speech !== s) return;
        const now = clock.now();
        if (!s.started && now - s.requested > 3e3 && !keyboard(kb.state)?.dictating) finishSpeech();
        else {
          if (!s.released && (!selected() || session !== owner || now - owner.lastFrame > 500)) {
            s.released = true;
            s.endedAt = now;
          }
          observeSpeech(keyboard(kb.state));
        }
        if (!disposed && session === owner && (!speech || s.released)) sync();
      }, 250);
      kb.tell("act", { kind: "dictate" });
      return true;
    }
    if (speech?.owner !== owner) return false;
    speech.released = true;
    speech.endedAt = clock.now();
    observeSpeech(keyboard(kb.state));
    return speech ? "pending" : true;
  }
  function publish() {
    const hud = session?.hud ? {
      ...session.hud,
      handMask: session.handMask,
      spatialHint: session.spatial && !!session.hud.layerHint,
      spatialMenu: session.spatial && !!session.hud.quick
    } : null;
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
    if (previous && state?.lang === old.target && !composing(state) && state.packs?.some((p) => p.id === previous)) kb.tell("act", { kind: "lang", lang: previous });
    previous = null;
  }
  function enter() {
    const handle = ctx.xr.acquire({ spaces: ["raw", "standing"], frames: true });
    const current = {
      handle,
      bound: false,
      tracking: false,
      lastFrame: 0,
      hud: null,
      target: null,
      depth: createDepth(ctx, handle, { ...config, performanceMode: controls.performanceMode }, nowMs),
      spatial: false,
      handMask: 0,
      compactVisible: false
    };
    session = current;
    let entrySet, menuAxis, waitForAxesUntil = 0;
    function selectAxes(quick) {
      const next = !controls.candidateBar ? SET : controls.swapSticks ? RIGHT_SET : LEFT_SET;
      const addLeft = next === RIGHT_SET && !!quick;
      if (entrySet === next && menuAxis === addLeft) return;
      const sets = [{ name: next, block: true }];
      if (addLeft) sets.push({ name: LEFT_SET, block: true });
      handle.setActionSets(sets);
      if (entrySet && entrySet !== next && current.tracking) waitForAxesUntil = clock.now() + 250;
      entrySet = next;
      menuAxis = addLeft;
    }
    selectAxes(false);
    const live = () => session === current && selected() && current.tracking;
    const flow = current.flow = createInput({
      ...controls,
      clock: nowMs,
      dark,
      showKeyGuide,
      setSetting(key, value) {
        if (!live() || typeof value !== "boolean") return false;
        if (key === "showKeyGuide") {
          saveGuide(value);
          showKeyGuide = value;
          return true;
        }
        if (key === "candidateBar") {
          saveWheel(value);
          controls.candidateBar = value;
          return true;
        }
        if (key === "performanceMode") {
          if (!current.depth.setPerformanceMode(value)) return false;
          controls.performanceMode = value;
          savePerformance(value);
          return true;
        }
        if (key === "dark") {
          ctx.bus.send("ayano.vrstickt9/set-theme", value);
          dark = value;
          return true;
        }
        if (!["showTyping", "autoSend"].includes(key) || !keyboard(kb.state)?.settings) return false;
        kb.tell("act", { kind: "settings", patch: { [key]: value } });
        return true;
      },
      leftInnerPct: config.leftInnerPct,
      leftOuterPct: config.leftOuterPct,
      rightInnerPct: config.rightInnerPct,
      rightOuterPct: config.rightOuterPct,
      voice: (phase) => voice(current, phase),
      auxiliaryPad: true,
      modeMs: config.modeMs,
      copyMs: config.copyMs,
      symbolRows: config.customSymbols === true ? [1, 2].map((layer) => Array.from({ length: 8 }, (_, i) => config[`symbol${layer}Slot${i + 1}`])) : void 0,
      copy(text) {
        const state = keyboard(kb.state);
        if (!live() || speech || state?.dictating || state?.settings?.pinMessage || !text || text !== state?.text || !ctx.app?.clipboard?.write) return false;
        ctx.app.clipboard.write(text);
        return true;
      },
      draw(hud) {
        if (session !== current) return;
        selectAxes(!!hud.quick);
        if (current.hud?.layerHint && !hud.layerHint || current.hud?.quick && !hud.quick) {
          current.depth.hide();
          current.depth.resetMenu();
          current.spatial = false;
        }
        current.hud = hud;
        publish();
      },
      act(action) {
        const state = keyboard(kb.state);
        if (!state || !live() || current.hud?.quick || speech || state.dictating || state.settings?.pinMessage) return;
        kb.tell("act", action);
      },
      slice: (from, count) => kb.call("candidateSlice", from, count),
      pulse(hand) {
        if (strength > 0 && live()) handle.pulse(hand, entrySet + "/out/Haptic", 0.023, strength);
      }
    });
    flow.binding(false);
    ctx.bus.send?.("ayano.vrstickt9/read-theme");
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
      flow.suspend({ isBound: false });
    }
    handle.onEvent((e) => {
      if (e.kind === "disconnected") lost();
    });
    handle.onFrame((frame) => {
      if (session !== current || !selected()) return;
      const mask = current.hud?.quick ? current.handMask : controls.followHands ? trackedHands(frame) : 0;
      const changedHands = current.handMask !== mask;
      current.handMask = mask;
      if (frame.session !== "tracking" || frame.dashboard || !frame.controllers?.left || !frame.controllers?.right) {
        if (current.tracking) lost(mask);
        else if (changedHands) publish();
        return;
      }
      const now = clock.now();
      if (current.tracking && now - current.lastFrame > 250) flow.suspend();
      current.tracking = true;
      current.lastFrame = now;
      const rightOnly = entrySet === RIGHT_SET;
      const stick = !rightOnly || menuAxis ? frame.actions[(entrySet === SET ? SET : LEFT_SET) + "/in/LeftStick"]?.left : null;
      const rightAction = frame.actions[entrySet + "/in/RightStick"];
      const right = rightAction?.right;
      if (now < waitForAxesUntil && !(rightOnly ? right?.bound : stick?.bound)) return;
      waitForAxesUntil = 0;
      current.bound = rightOnly || !!stick?.bound;
      flow.binding(current.bound);
      const analog = controls.swapSticks && !!right?.bound && Number.isFinite(right.x) && Number.isFinite(right.y);
      if (controls.swapSticks) {
        const source = !rightAction ? "missing" : analog ? "analog" : "unbound";
        if (source !== current.source) {
          current.source = source;
          ctx.log?.("VRStick RightStick=" + source);
        }
        flow.rightBinding(analog, !!rightAction);
      }
      if (stick?.bound) flow.left(stick.x, stick.y, now);
      if (current.bound && analog && right) flow.right(right.x, right.y, now);
      flow.tick(now);
      const visible = current.depth.frame(frame, current.hud, now);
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
    if (!session) return;
    if (state && pack && !session.target && !composing(state)) {
      session.target = pack.id;
      if (pack.id !== state.lang) {
        previous = state.lang ?? null;
        kb.tell("act", { kind: "lang", lang: pack.id });
      }
    }
    const phase = speech ? speech.released || speech.owner !== session ? "processing" : "listening" : "";
    session.flow?.update(state, phase, dark);
  }
  ctx.bus.on("ayano.vrstickt9/pad", (event) => {
    if (!selected() || !session?.tracking || clock.now() - session.lastFrame > 250) return;
    session.flow?.signal(event);
  });
  ctx.effect(() => () => {
    disposed = true;
    leave();
    if (speech) finishSpeech();
  });
  kb.watch(sync);
  panels.watch(syncPanel);
  syncPanel();
}
export {
  main_default as default,
  start
};
