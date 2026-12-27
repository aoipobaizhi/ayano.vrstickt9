// 由 src/input.ts 生成，请修改源码。
// ayano.vrstickt9/src/clock.ts
var systemClock = {
  now: () => performance.now(),
  repeat(task, interval) {
    const timer = setInterval(task, interval);
    return () => clearInterval(timer);
  }
};

// ayano.vrstickt9/src/types.ts
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// ayano.vrstickt9/src/input.ts
var menuKeys = ["showTyping", "autoSend", "dark", "showKeyGuide", "candidateBar", "performanceMode"];
function isIndex(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function isCandidates(value) {
  if (!Array.isArray(value)) return false;
  for (let i = 0; i < value.length; i++) {
    const item = value[i];
    if (!isRecord(item) || !isIndex(item["index"]) || typeof item["text"] !== "string") return false;
  }
  return true;
}
function isSlice(value) {
  return isRecord(value) && isCandidates(value["items"]) && (value["next"] === null || isIndex(value["next"]));
}
function isKeyboard(value) {
  if (!isRecord(value) || typeof value["text"] !== "string") return false;
  const { status, pack, settings, candidates, candidatesNext, caret } = value;
  if (status !== void 0 && status !== "ready" && status !== "deploying" && status !== "failed") return false;
  if (pack !== void 0 && (!isRecord(pack) || typeof pack["layoutName"] !== "string" || pack["schema"] !== void 0 && typeof pack["schema"] !== "string")) return false;
  if (settings !== void 0 && (!isRecord(settings) || !["pinMessage", "showTyping", "autoSend"].every((key) => settings[key] === void 0 || typeof settings[key] === "boolean"))) return false;
  return (candidates === void 0 || isCandidates(candidates)) && (candidatesNext == null || isIndex(candidatesNext)) && (caret === void 0 || isIndex(caret)) && ["lang", "composition", "dictation"].every((key) => value[key] === void 0 || typeof value[key] === "string") && ["ready", "dictating", "canDictate"].every((key) => value[key] === void 0 || typeof value[key] === "boolean");
}
function isPadInput(value) {
  if (!isRecord(value)) return false;
  const { kind, hand, key, down, slot } = value;
  if (kind === "tilt") return slot === null || isIndex(slot) && slot < 8;
  return kind === "key" && (hand === "left" || hand === "right") && typeof down === "boolean" && (key === "trigger" || key === "grip" || key === "low" || key === "high" || key === "stick");
}
var defaults = {
  t9: ["2", "3", "6", "9", "8", "7", "4", "1"],
  symbols: ["，", "。", "？", "！", "、", "…", "～", "："],
  symbols2: ["“", "”", "（", "）", "《", "》", "；", "——"],
  digits: ["1", "2", "3", "4", "5", "6", "7", "8"]
};
var symbolPage = (name) => name === "symbols" || name === "symbols2";
var codes = ["KeyA", "KeyD", "KeyG", "KeyJ", "KeyM", "KeyP", "KeyT", "KeyW"];
var keyAction = (code) => ({ kind: "key", code, shift: false });
var duration = (value, min, max, fallback) => typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
var axisRatio = (value, min, max, fallback) => (typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback) / 100;
function createInput({
  draw,
  act,
  slice,
  pulse = () => {
  },
  swapSticks = false,
  swapButtons = false,
  modeMs: modeDelay,
  sendMs: sendDelay,
  leftInnerPct,
  leftOuterPct,
  rightInnerPct,
  rightOuterPct,
  initialMode = "t9",
  candidateBar = false,
  instantSend = false,
  auxiliaryPad = false,
  initialAuxMode = "symbols",
  splitGrips = false,
  voice,
  symbolRows,
  copy,
  copyMs: copyDelay,
  setSetting,
  dark = false,
  showKeyGuide = true,
  performanceMode = false,
  clock = systemClock.now
}) {
  const interval = () => 1e3 / (performanceMode ? 45 : 60) - 0.5;
  function row(name, layer) {
    return defaults[name].map((fallback, i) => {
      const value = symbolRows?.[layer]?.[i];
      return typeof value === "string" && value.length ? value : fallback;
    });
  }
  const wheels = { ...defaults, symbols: row("symbols", 0), symbols2: row("symbols2", 1) };
  const copyMs = duration(copyDelay, 350, 1500, 650);
  const modeMs = duration(modeDelay, 350, 1200, 650);
  const inner = axisRatio(swapSticks ? rightInnerPct : leftInnerPct, 18, 40, swapSticks ? 22 : 26);
  const outer = axisRatio(swapSticks ? rightOuterPct : leftOuterPct, 47, 75, swapSticks ? 60 : 47);
  const sendMs = splitGrips ? duration(sendDelay, 300, 2400, 800) : duration(sendDelay, 800, 2400, 1200);
  const entryHand = swapSticks ? "right" : "left";
  const candidateHand = swapSticks ? "left" : "right";
  const editHand = swapButtons ? "left" : "right";
  const pageHand = swapButtons ? "right" : "left";
  const [cancelKey, prevKey, nextKey] = swapButtons ? ["Y", "A", "B"] : ["B", "X", "Y"];
  let dual = auxiliaryPad && !candidateBar;
  let rightOnly = candidateBar && swapSticks;
  let mode = !dual && Object.hasOwn(wheels, initialMode) ? initialMode : "t9";
  let auxPage = initialAuxMode === "digits" || initialAuxMode === "symbols2" ? initialAuxMode : "symbols";
  let kb = null;
  let leftIndex = null, auxIndex = null, primed = false;
  let candidateSlot = null, candidateCentered = false, entryHeld = false;
  let rightAnalog = false, rightPrimed = false, rightDeclared = null;
  let leftNeutral = false, gripLatched = false;
  const leftReady = () => rightOnly || leftNeutral;
  let rightHeld = false, rightBlocked = false, confirmedWhileHeld = false, centerAt = null;
  let now = 0, stopped = false, bound = true;
  let sendHold = null;
  let version = 0, page = 0, cursor = 0, choices = [], next = null, loading = false;
  let message = "", until = 0, lastProgress = 0, lastPaintAt = -Infinity;
  let layerHold = null;
  let triggerHold = null;
  let copyNote = "";
  let voicePhase = "";
  const held = /* @__PURE__ */ new Set();
  const gripping = () => held.has("left/grip") || held.has("right/grip");
  const composing = () => !!kb?.composition || choices.length > 0;
  const auxiliary = () => dual && !composing() ? auxPage : "candidates";
  const engineReady = () => kb?.status === void 0 ? kb?.ready === true : kb.status === "ready";
  const ready = () => engineReady() && kb?.pack?.layoutName === "t9-keys" && !voicePhase && !kb.dictating && !kb.settings?.pinMessage;
  const more = () => (page + 1) * 8 < choices.length || next != null;
  const current = () => choices.slice(page * 8, page * 8 + 8);
  function setPerformanceMode(value) {
    if (stopped || typeof value !== "boolean" || performanceMode === value) return;
    performanceMode = value;
    paint();
  }
  function setKeyGuide(value) {
    if (stopped || typeof value !== "boolean" || value === showKeyGuide) return;
    showKeyGuide = value;
    paint();
  }
  function setCandidateBar(value) {
    if (stopped || typeof value !== "boolean" || value === candidateBar) return;
    cancel();
    candidateBar = value;
    dual = auxiliaryPad && !candidateBar;
    rightOnly = candidateBar && swapSticks;
    mode = "t9";
    auxPage = "symbols";
    message = "";
    if (candidateBar && !swapSticks) physicalTilt = null;
    resumeEditing();
    paint();
  }
  const menuKey = editHand + "/high";
  let quick = null, draining = false;
  let menuHold = null;
  let physicalTilt = null, leftRest = true, navLeft = false;
  const editing = () => !(quick || menuHold || draining);
  function openQuick() {
    menuHold = null;
    cancel();
    version++;
    loading = false;
    message = "";
    quick = { index: 0, confirm: false, note: "" };
    navLeft = !rightOnly && leftRest;
    if (voicePhase === "listening") endVoice("cancel");
    pulse(editHand);
    paint();
  }
  function closeQuick() {
    quick = null;
    draining = held.size > 0;
    pulse(editHand);
    if (!draining) resumeEditing();
    paint();
  }
  function resumeEditing() {
    primed = rightPrimed = candidateCentered = leftNeutral = false;
    candidateSlot = null;
    rightHeld = rightBlocked = entryHeld = confirmedWhileHeld = false;
    if (physicalTilt != null) {
      if (swapSticks && !rightAnalog) entryHeld = true;
      else if (!swapSticks && !candidateBar) rightHeld = rightBlocked = true;
    }
  }
  function point(index) {
    if (stopped || !quick) return;
    const close = index === "close";
    const row2 = isIndex(index) && index < menuKeys.length ? index : quick.index;
    if (!!quick.close === close && quick.index === row2) return;
    quick.close = close;
    quick.index = row2;
    quick.confirm = false;
    quick.note = "";
    paint();
  }
  function navigate(delta, hand) {
    if (!quick) return;
    quick.close = false;
    quick.index = (quick.index + delta + menuKeys.length) % menuKeys.length;
    quick.confirm = false;
    quick.note = "";
    pulse(hand);
    paint();
  }
  function switchSetting() {
    if (!quick) return;
    if (quick.close) return closeQuick();
    const key = menuKeys[quick.index];
    if (!key) return;
    const states = {
      dark,
      showKeyGuide,
      candidateBar,
      performanceMode,
      showTyping: kb?.settings?.showTyping !== false,
      autoSend: kb?.settings?.autoSend === true
    };
    const value = !states[key];
    quick.note = "";
    if (key === "autoSend" && value && !quick.confirm) {
      quick.confirm = true;
      pulse("right");
      return paint();
    }
    quick.confirm = false;
    let applied = false;
    try {
      applied = setSetting?.(key, value) === true;
    } catch {
    }
    if (!applied) quick.note = "设置未生效，请重试";
    else {
      if (key === "dark") dark = value;
      if (key === "showKeyGuide") showKeyGuide = value;
      pulse("right");
      if (key === "candidateBar") return setCandidateBar(value);
      if (key === "performanceMode") return setPerformanceMode(value);
    }
    paint();
  }
  function menuButton(id, down) {
    if (held.has(id) === down) return;
    if (down) held.add(id);
    else held.delete(id);
    if (!gripping()) gripLatched = false;
    if (draining) {
      draining = held.size > 0;
      if (!draining) {
        resumeEditing();
        paint();
      }
      return;
    }
    if (quick) {
      if (down && id === menuKey) closeQuick();
      else if (down && (id === "right/low" || id === "right/trigger")) {
        if (!(held.has("right/low") && held.has("right/trigger"))) switchSetting();
      }
      return;
    }
    if (down && id === menuKey) {
      const moving = leftIndex != null || centerAt != null || entryHeld || rightHeld || sendHold || triggerHold;
      menuHold = { start: now, short: ready(), moving: !!moving };
      if (gripping()) gripLatched = true;
      cancel();
      if (moving) notice("已取消本次操作");
    } else if (!down && id === menuKey && menuHold) {
      const hold = menuHold;
      if (now - hold.start >= 600) return openQuick();
      menuHold = null;
      if (hold.short && ready()) {
        if (hold.moving) cursor = 0;
        else press(id);
      }
    } else if (!down && id === "left/grip" && voicePhase === "listening") endVoice("stop");
    paint();
  }
  function beginLayerHold(wheel, slot, from) {
    layerHold = !composing() && symbolPage(from) && slot < 8 ? { wheel, slot, start: now, target: from === "symbols2" ? "symbols" : "symbols2", armed: false } : null;
  }
  function releaseLayer(wheel) {
    if (layerHold?.wheel !== wheel) return null;
    const hold = layerHold;
    layerHold = null;
    return !composing() && now - hold.start >= modeMs ? hold.target : null;
  }
  const progress = () => sendHold ? Math.min(1, (now - sendHold.start) / sendMs) : triggerHold ? triggerHold.copied ? 0 : Math.min(1, (now - triggerHold.start) / copyMs) : layerHold ? Math.min(1, (now - layerHold.start) / modeMs) : 0;
  function notice(text) {
    message = text;
    until = now + 1350;
  }
  function copyDraft() {
    if (!triggerHold) return;
    triggerHold.copied = true;
    const text = kb?.text;
    if (!text?.trim()) copyNote = "没有可复制的文字";
    else {
      try {
        const result = copy?.(text);
        copyNote = typeof result === "string" ? result : result === true ? "已复制全文" : "复制失败";
        if (result) pulse("left");
      } catch {
        copyNote = "复制失败";
      }
    }
    notice(copyNote);
  }
  function releaseTrigger() {
    if (!triggerHold) return;
    if (!triggerHold.copied && ready() && bound) {
      if (now - triggerHold.start >= copyMs) copyDraft();
      else commit(8, "left");
    }
    triggerHold = null;
  }
  function hint(auxMode) {
    if (quick) return `L摇杆  ↑↓      A 确定      ${cancelKey}退出`;
    if (kb?.settings?.pinMessage) return "请关闭置顶后再输入";
    if (voicePhase === "processing") return "正在识别…";
    if (voicePhase === "listening") return "语音输入中 · 松开左握把结束";
    if (kb?.dictating) return "语音输入中";
    if (kb?.status === "failed") return "输入引擎不可用，请检查 FoxPanel";
    if (kb?.pack?.layoutName !== "t9-keys") return "请检查九宫格拼音语言包是否已启用";
    if (!ready()) return "正在准备拼音词库…";
    if (sendHold) {
      const gripName = splitGrips ? "右握把" : "两侧握把";
      return sendHold.armed ? `松开${gripName}发送 · ${cancelKey} 取消` : `按住${gripName} ${sendMs / 1e3} 秒 · 提前松开取消`;
    }
    if (!bound) return "左摇杆未绑定，请检查 SteamVR 控制器设置";
    if (mode === "t9" && leftIndex === 7) {
      if (composing()) return "请先确认候选词或取消拼音";
      const short = !dual || auxPage === "digits" ? "符号" : "数字";
      return `短拨切换到${short} · 长按进入${auxPage === "symbols2" ? "第一层" : "第二层"}`;
    }
    if (leftIndex != null) return leftIndex === 8 ? mode === "t9" ? "回中输入 5" : "回中返回拼音" : `回中输入 ${wheels[mode][leftIndex]}   ·   ${cancelKey} 取消`;
    if (auxMode !== "candidates" && auxIndex != null) return `回中输入 ${wheels[auxMode][auxIndex]}   ·   ${cancelKey} 取消`;
    if (loading) return "正在加载候选词…";
    if (message) return message;
    if (mode === "digits") return `${prevKey} 输入 9   ·   ${nextKey} 输入 0   ·   左扳机返回`;
    if (symbolPage(mode)) return "短拨输入符号 · 长按换层 · 右扳机切换到数字";
    if (composing() && candidateBar) return `${prevKey} / ${nextKey} 逐词选择   ·   右扳机确认`;
    if (composing()) return `${swapSticks ? "左杆" : "右杆"}选词   ·   右扳机确认   ·   ${prevKey} / ${nextKey} 翻页`;
    if (dual) return auxPage === "digits" ? `${prevKey} 输入 9   ·   ${nextKey} 输入 0   ·   左上切回符号` : `${swapSticks ? "右杆拼音   ·   左杆符号" : "左杆拼音   ·   右杆符号"}   ·   左上切换数字`;
    return (swapSticks ? "右杆" : "左杆") + "输入   ·   左扳机输入 5   ·   左上角打开符号盘";
  }
  function paint() {
    if (stopped) return;
    lastPaintAt = now;
    const auxMode = auxiliary();
    const list = auxMode === "candidates" ? current().map((c) => c.text) : wheels[auxMode];
    lastProgress = Math.max(0, progress());
    const help = hint(auxMode);
    const needsAttention = !ready() || !bound || sendHold || loading || message || mode === "t9" && leftIndex === 7 && !layerHold?.armed;
    const feedback = needsAttention ? help : mode === "digits" ? `${prevKey} 输入 9　 ${nextKey} 输入 0` : "";
    const index = auxMode === "candidates" ? list.length ? cursor : null : auxIndex;
    const layerHint = layerHold?.armed ? { wheel: layerHold.wheel, slot: layerHold.slot, target: layerHold.target } : null;
    draw({
      mode,
      auxMode,
      dark,
      showKeyGuide,
      quick: quick && {
        ...quick,
        guide: help,
        showKeyGuide,
        candidateBar,
        performanceMode,
        showTyping: kb?.settings?.showTyping !== false,
        autoSend: kb?.settings?.autoSend === true
      },
      layerHint,
      layerWheel: layerHold?.wheel,
      copyNote: message === copyNote ? copyNote : "",
      swapSticks,
      swapButtons,
      candidateBar,
      instantSend,
      rightAnalog,
      rightDeclared,
      splitGrips,
      voicePhase,
      dictation: kb?.dictating ? kb.dictation ?? "" : "",
      innerPending: centerAt != null && leftIndex == null,
      heldKeys: Array.from(held, (id) => id.replace("/", "-")),
      left: wheels[mode],
      center: mode === "t9" ? "5" : "返回",
      leftIndex,
      right: list,
      rightIndex: index,
      page: page + 1,
      more: more(),
      text: kb?.text ?? "",
      caret: kb?.caret ?? 0,
      composition: kb?.composition ?? "",
      hint: candidateBar ? feedback : help,
      feedback,
      ready: !!ready(),
      progress: lastProgress,
      selected: auxMode === "candidates" ? list[index ?? 0] ?? "" : ""
    });
  }
  function blockRight() {
    if (layerHold?.wheel === "choices") layerHold = null;
    rightBlocked = rightHeld;
    auxIndex = null;
  }
  function cancel() {
    if (leftIndex != null || centerAt != null || entryHeld || !swapSticks && !leftNeutral) primed = false;
    leftIndex = null;
    centerAt = null;
    blockRight();
    sendHold = null;
    layerHold = triggerHold = null;
  }
  function suspend({ isBound = bound } = {}) {
    bound = isBound;
    menuHold = null;
    draining = false;
    if (quick) {
      quick.confirm = quick.close = false;
      navLeft = false;
    }
    physicalTilt = null;
    if (voicePhase === "listening") endVoice("cancel");
    cancel();
    cursor = 0;
    version++;
    loading = false;
    primed = false;
    leftNeutral = false;
    rightPrimed = false;
    candidateSlot = null;
    candidateCentered = false;
    entryHeld = false;
    if ((instantSend === true || splitGrips) && gripping()) {
      gripLatched = true;
      for (const id of held) if (!id.endsWith("/grip")) held.delete(id);
    } else held.clear();
    rightHeld = rightBlocked = confirmedWhileHeld = false;
    mode = "t9";
    auxPage = "symbols";
    message = "";
    paint();
  }
  function update(source, phase = voicePhase, theme = dark) {
    if (stopped) return;
    const state = isKeyboard(source) ? source : null;
    voicePhase = phase;
    dark = theme === true;
    if (quick && kb?.settings?.autoSend !== state?.settings?.autoSend) quick.confirm = false;
    const items = state?.candidates ?? [];
    const previous = kb?.candidates ?? [];
    const changed = !kb || state?.composition !== kb.composition || state?.text !== kb.text || state?.lang !== kb.lang || state?.candidatesNext !== kb.candidatesNext || items.length !== previous.length || items.some((item, i) => item.index !== choices[i]?.index || item.text !== choices[i]?.text);
    if (changed) {
      version++;
      loading = false;
      choices = [...items];
      next = state?.candidatesNext ?? null;
      page = 0;
      cursor = 0;
      blockRight();
      sendHold = null;
    }
    kb = state;
    if (composing()) {
      auxPage = "symbols";
      layerHold = null;
    }
    if (quick || menuHold) paint();
    else if (voicePhase && engineReady() && !kb?.settings?.pinMessage) paint();
    else if (!ready()) suspend();
    else paint();
  }
  function action(a) {
    if (!ready() || stopped || !editing()) return;
    blockRight();
    version++;
    loading = false;
    message = "";
    act(a);
  }
  function confirmCandidate() {
    const item = current()[cursor];
    if (item) {
      confirmedWhileHeld = rightHeld;
      action({ kind: "select", index: item.index });
      pulse("right");
    }
  }
  async function moveTo(target, hand) {
    blockRight();
    if (loading) return;
    const end = candidateBar ? "已是最后一个候选词" : "已是最后一页";
    if (target < 0) return notice(candidateBar ? "已是第一个候选词" : "已是第一页");
    if (target >= choices.length && next == null) return notice(end);
    const fetchPage = target >= choices.length;
    if (fetchPage) {
      const token = version;
      loading = true;
      try {
        while (target >= choices.length && next != null) {
          const result = await slice?.(next, 32);
          if (token !== version || stopped) return;
          if (!isSlice(result)) throw new Error("候选页内容无效");
          choices.push(...result.items);
          next = result.next !== null && result.next > next ? result.next : null;
          if (!result.items.length) break;
        }
      } catch {
        if (token !== version || stopped) return;
        notice("候选词加载失败，请重试");
      } finally {
        if (token === version) loading = false;
      }
    }
    if (!stopped && target < choices.length) {
      blockRight();
      page = Math.floor(target / 8);
      cursor = target % 8;
      pulse(hand);
    } else if (!message) notice(end);
    if (fetchPage) paint();
  }
  function commit(i, hand = entryHand) {
    const label = wheels[mode][i];
    if (i === 8 && mode !== "t9") mode = "t9";
    else if (mode !== "t9") {
      if (label === void 0) return;
      if (symbolPage(mode)) mode = "t9";
      action({ kind: "text", text: label });
    } else if (i === 7) {
      if (composing()) notice("请先确认候选词或取消拼音");
      else if (dual) auxPage = auxPage === "digits" ? "symbols" : "digits";
      else mode = "symbols";
    } else {
      const code = codes[Number(i === 8 ? "5" : label) - 2];
      if (!code) return;
      action(keyAction(code));
    }
    pulse(hand);
  }
  function mark(index) {
    if (index === leftIndex) return;
    leftIndex = index;
    blockRight();
    const source = mode === "t9" && index === 7 ? dual && auxPage === "symbols2" ? "symbols2" : "symbols" : mode;
    beginLayerHold("entry", index, source);
    message = "";
    paint();
  }
  function centerEntry() {
    const picked = leftIndex;
    leftIndex = null;
    centerAt = null;
    if (picked != null && !sendHold) {
      const target = releaseLayer("entry");
      if (target) {
        if (dual) auxPage = target;
        else mode = target;
      } else commit(picked);
      paint();
    }
  }
  function candidateAxis(x, y, mag) {
    candidateCentered = mag < 0.35;
    if (candidateCentered && !entryHeld) primed = true;
    const slot = mag < (candidateSlot == null ? 0.6 : 0.35) ? null : (Math.round(Math.atan2(x, y) * 4 / Math.PI) + 8) % 8;
    if (slot === candidateSlot) return;
    candidateSlot = slot;
    tilt(slot);
    paint();
  }
  function left(x, y, time = clock()) {
    if (stopped || !bound || x === void 0 || y === void 0 || !Number.isFinite(x) || !Number.isFinite(y)) return;
    now = time;
    const mag = Math.hypot(x, y);
    leftRest = mag < 0.3;
    if (quick) {
      if (leftRest) navLeft = true;
      else if (navLeft && Math.abs(y) >= 0.58 && Math.abs(y) > Math.abs(x)) {
        navLeft = false;
        navigate(y > 0 ? -1 : 1, "left");
      }
      return;
    }
    if (rightOnly || !editing() || !ready()) return;
    leftNeutral = mag < (swapSticks ? 0.35 : 0.18);
    if (swapSticks) return candidateAxis(x, y, mag);
    entryAxis(x, y, mag);
  }
  function rightBinding(value, declared = true) {
    if (!swapSticks || stopped) return;
    const tiltReady = rightOnly && !value && bound && editing() && ready() && physicalTilt == null;
    if (rightAnalog === value) {
      if (tiltReady && !entryHeld) primed = true;
      if (rightDeclared !== declared) {
        rightDeclared = declared;
        paint();
      }
      return;
    }
    rightDeclared = declared;
    rightAnalog = value;
    rightPrimed = false;
    cancel();
    primed = tiltReady;
    entryHeld = false;
    paint();
  }
  function right(x, y, time = clock()) {
    if (!swapSticks || stopped || !bound || !editing() || !ready() || x === void 0 || y === void 0 || !Number.isFinite(x) || !Number.isFinite(y)) return;
    now = time;
    rightBinding(true);
    const mag = Math.hypot(x, y);
    entryHeld = mag >= 0.18;
    if (!entryHeld) rightPrimed = true;
    if (rightPrimed) entryAxis(x, y, mag);
  }
  function entryAxis(x, y, mag) {
    if (mag < 0.18) {
      if (!swapSticks || rightOnly || candidateCentered) primed = true;
      const pending = centerAt != null && leftIndex == null;
      centerEntry();
      if (pending) paint();
      return;
    }
    if (!primed || sendHold || triggerHold || mag < inner) {
      const pending = centerAt != null && leftIndex == null;
      centerAt = null;
      if (pending) paint();
      return;
    }
    if (mag < outer) {
      if (leftIndex == null) {
        if (centerAt == null) {
          centerAt = now;
          if (dual) blockRight();
          paint();
        }
        if (now - centerAt >= 110) mark(8);
      }
      return;
    }
    centerAt = null;
    const angle = (Math.atan2(x, y) * 4 / Math.PI + 8) % 8;
    let idx = Math.round(angle) % 8;
    if (leftIndex != null && leftIndex < 8 && Math.abs((angle - leftIndex + 12) % 8 - 4) < 0.61) idx = leftIndex;
    mark(idx);
  }
  function entryTilt(slot) {
    if (slot !== null && (!Number.isInteger(slot) || slot < 0 || slot > 7)) return;
    entryHeld = slot !== null;
    if (slot === null) {
      if (rightOnly || candidateCentered) primed = true;
      centerEntry();
      return;
    }
    if (bound && primed && !sendHold && !triggerHold) mark(slot);
  }
  function tilt(slot) {
    const auxMode = auxiliary();
    if (slot === null) {
      const i = auxIndex;
      rightHeld = rightBlocked = confirmedWhileHeld = false;
      auxIndex = null;
      const target = releaseLayer("choices");
      if (target) auxPage = target;
      else if (auxMode !== "candidates" && i != null && !sendHold) {
        const text = wheels[auxMode][i];
        if (text === void 0) return;
        action({ kind: "text", text });
        pulse(candidateHand);
      }
    } else if (Number.isInteger(slot) && slot >= 0 && slot < 8) {
      rightHeld = true;
      if (leftIndex != null || dual && centerAt != null || sendHold || triggerHold || !primed || mode !== "t9") rightBlocked = true;
      if (rightBlocked || loading) return;
      if (auxMode !== "candidates") {
        if (auxIndex !== slot) beginLayerHold("choices", slot, auxMode);
        auxIndex = slot;
      } else if (current()[slot] && cursor !== slot) {
        cursor = slot;
        pulse(candidateHand);
      }
      message = "";
    }
  }
  function endVoice(reason) {
    voicePhase = "processing";
    if (voice?.(reason) !== "pending") voicePhase = "";
  }
  function startVoice() {
    if (!voice || kb?.canDictate === false) return notice("请在 FoxPanel 启用语音输入和识别服务");
    if (composing() || !primed || !bound || !leftReady() || entryHeld || rightHeld || leftIndex != null || centerAt != null || sendHold || held.has("right/grip")) {
      if (composing()) return notice("请先确认候选词或取消拼音");
      return notice(candidateBar ? "请松开打字摇杆和右握把" : "请松开两个摇杆和右握把");
    }
    cancel();
    message = "";
    voicePhase = "listening";
    if (!voice("start")) {
      voicePhase = "";
      notice("语音输入不可用，请检查 FoxPanel 语音设置");
    } else pulse("left");
  }
  function grip(hand, down) {
    if (down && triggerHold) {
      triggerHold = null;
      return;
    }
    if (splitGrips && hand === "left") {
      if (down && sendHold) {
        sendHold = null;
        return notice("已取消发送");
      }
      if (!down && !gripping()) gripLatched = false;
      if (!down && voicePhase === "listening") endVoice("stop");
      else if (down && ready()) startVoice();
      return;
    }
    if (!down) {
      if (!gripping()) gripLatched = false;
      const sent = sendHold;
      sendHold = null;
      if (!sent) return;
      if (sent.armed && now - sent.start >= sendMs && sent.text === kb?.text && !composing() && bound && primed && leftReady() && !entryHeld && !rightHeld) {
        action({ kind: "send" });
      } else notice("已取消发送");
      return;
    }
    if (!kb || !ready() || !held.has("right/grip")) return;
    const leftDown = held.has("left/grip");
    if (splitGrips ? leftDown : !leftDown) return;
    if (instantSend === true) {
      if (gripLatched) return;
      gripLatched = true;
    }
    if (!kb.text?.trim() && !composing()) return notice("没有可发送的文字");
    if (!bound || !primed || !leftReady() || entryHeld || composing() || leftIndex != null || rightHeld || mode !== "t9") {
      if (composing()) notice("请先确认候选词或取消拼音");
      else if (mode !== "t9") notice("短按左扳机返回拼音盘后再发送");
      else notice(candidateBar ? "请让打字摇杆回中后再发送" : "请让两个摇杆回中后再发送");
      return;
    }
    if (instantSend === true) {
      action({ kind: "send" });
      pulse("right");
      return;
    }
    sendHold = { start: now, text: kb.text, armed: false };
  }
  function press(id) {
    const moving = leftIndex != null || centerAt != null || entryHeld || rightHeld || sendHold || triggerHold;
    if (instantSend === true && gripping()) gripLatched = true;
    cancel();
    message = "";
    if (id === editHand + "/high") {
      cursor = 0;
      if (moving) notice("已取消本次操作");
      else if (mode !== "t9") mode = "t9";
      else if (auxiliary() === "digits" || auxiliary() === "symbols2") auxPage = "symbols";
      else if (kb?.composition && kb.pack?.schema === "t9_pinyin") action(keyAction("Delete"));
      else notice("当前没有可取消的操作");
    } else if (id === editHand + "/low") action(keyAction("Backspace"));
    else if (id === "left/trigger") triggerHold = { start: now, copied: false };
    else if (id === "right/trigger") {
      if (loading || confirmedWhileHeld) return;
      if (composing()) confirmCandidate();
      else if (symbolPage(mode)) mode = "digits";
      else action({ kind: "text", text: " " });
    } else if (id === pageHand + "/low" || id === pageHand + "/high") {
      const forward = id === pageHand + "/high";
      if (mode === "digits" || auxiliary() === "digits") action({ kind: "text", text: forward ? "0" : "9" });
      else if (composing()) {
        const step = forward ? 1 : -1;
        void moveTo(candidateBar ? page * 8 + cursor + step : (page + step) * 8, pageHand);
      } else action(keyAction(forward ? "ArrowRight" : "ArrowLeft"));
    }
  }
  function signal(event, time = clock()) {
    if (stopped || !isPadInput(event)) return;
    now = time;
    if (event.kind === "tilt") {
      if (candidateBar && !swapSticks) return;
      physicalTilt = event.slot;
    }
    if (event.kind === "key") {
      const id = event.hand + "/" + event.key;
      if (id === menuKey || !editing()) return menuButton(id, event.down);
    }
    if (!editing()) return;
    if (!ready() && !(splitGrips && event.kind === "key" && event.down === false)) return;
    if (event.kind === "tilt" && swapSticks) {
      if (!rightAnalog) entryTilt(event.slot);
      return;
    }
    if (event.kind === "tilt") tilt(event.slot);
    else if (event.kind === "key") {
      const id = event.hand + "/" + event.key;
      if (held.has(id) === event.down) return;
      if (event.down) held.add(id);
      else held.delete(id);
      if (event.key === "grip") grip(event.hand, event.down);
      else if (!event.down && id === "left/trigger") releaseTrigger();
      else if (event.down && ["low", "high", "trigger"].includes(event.key)) press(id);
    }
    paint();
  }
  function tick(time = clock()) {
    if (stopped) return;
    now = time;
    if (menuHold && now - menuHold.start >= 600) return openQuick();
    if (quick || draining) return;
    const expired = message && now >= until;
    if (expired) message = "";
    const copied = triggerHold && !triggerHold.copied && now - triggerHold.start >= copyMs;
    if (copied && ready() && bound) copyDraft();
    const p = progress();
    if (p >= 1 && sendHold && !sendHold.armed) {
      sendHold.armed = true;
      pulse("right");
    } else if (p >= 1 && layerHold && !layerHold.armed) {
      layerHold.armed = true;
      pulse(layerHold.wheel === "entry" ? entryHand : candidateHand);
      paint();
      return;
    }
    const progressChanged = now - lastPaintAt >= interval() && Math.abs(p - lastProgress) >= 0.035;
    if (copied || expired || progressChanged || p === 1 && lastProgress !== 1) paint();
  }
  function binding(value) {
    if (bound !== value) suspend({ isBound: value });
  }
  function dispose() {
    stopped = true;
    if (voicePhase === "listening") endVoice("cancel");
    version++;
    held.clear();
  }
  return { update, left, right, rightBinding, signal, tick, binding, suspend, dispose, point, setKeyGuide, setCandidateBar, setPerformanceMode };
}
export {
  createInput,
  isKeyboard,
  isPadInput
};
