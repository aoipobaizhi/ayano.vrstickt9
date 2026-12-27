// 由 src/panel.ts 生成，请修改源码。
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

// ayano.vrstickt9/src/display-guards.ts
var flags2 = [
  "dark",
  "showKeyGuide",
  "swapSticks",
  "swapButtons",
  "candidateBar",
  "instantSend",
  "rightAnalog",
  "splitGrips",
  "innerPending",
  "more",
  "ready"
];
var texts = [
  "copyNote",
  "dictation",
  "center",
  "text",
  "composition",
  "hint",
  "feedback",
  "selected"
];
function integer(value, max) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max;
}
function strings(value, max) {
  if (!Array.isArray(value) || value.length > max) return false;
  for (const item of value) if (typeof item !== "string") return false;
  return true;
}
function isWheel(value) {
  return value === "entry" || value === "choices";
}
function isLayerHint(value) {
  return isRecord(value) && isWheel(value["wheel"]) && integer(value["slot"], 7) && (value["target"] === "symbols" || value["target"] === "symbols2");
}
function isQuickModel(value) {
  return isRecord(value) && integer(value["index"], 5) && typeof value["confirm"] === "boolean" && typeof value["note"] === "string" && typeof value["guide"] === "string" && (value["close"] === void 0 || typeof value["close"] === "boolean") && typeof value["showKeyGuide"] === "boolean" && typeof value["candidateBar"] === "boolean" && typeof value["performanceMode"] === "boolean" && typeof value["showTyping"] === "boolean" && typeof value["autoSend"] === "boolean";
}
function isHudModel(value) {
  if (!isRecord(value)) return false;
  for (const key of flags2) if (typeof value[key] !== "boolean") return false;
  for (const key of texts) if (typeof value[key] !== "string") return false;
  const mode = value["mode"], aux = value["auxMode"], voice = value["voicePhase"];
  const page = value["page"], progress = value["progress"];
  return (mode === "t9" || mode === "symbols" || mode === "symbols2" || mode === "digits") && (aux === "candidates" || aux === "symbols" || aux === "symbols2" || aux === "digits") && (voice === "" || voice === "listening" || voice === "processing") && (value["rightDeclared"] === null || typeof value["rightDeclared"] === "boolean") && (value["quick"] === null || isQuickModel(value["quick"])) && (value["layerHint"] === null || isLayerHint(value["layerHint"])) && (value["layerWheel"] === void 0 || isWheel(value["layerWheel"])) && strings(value["heldKeys"], 10) && strings(value["left"], 8) && strings(value["right"], 8) && (value["leftIndex"] === null || integer(value["leftIndex"], 8)) && (value["rightIndex"] === null || integer(value["rightIndex"], 7)) && typeof page === "number" && Number.isSafeInteger(page) && page >= 1 && integer(value["caret"], Number.MAX_SAFE_INTEGER) && typeof progress === "number" && progress >= 0 && progress <= 1 && (value["spatialHint"] === void 0 || typeof value["spatialHint"] === "boolean") && (value["spatialMenu"] === void 0 || typeof value["spatialMenu"] === "boolean") && (value["handMask"] === void 0 || integer(value["handMask"], 3));
}

// ayano.vrstickt9/src/panel.ts
import { isPadInput } from "./input.js?v=1.0.1-1a072101aebe";
import { watchEffect } from "vue";
import { mountHud } from "./hud.js?v=1.0.1-1a072101aebe";
import { hudPlacement, compactLayout } from "./layout.js?v=1.0.1-1a072101aebe";
function compactView(ctx, stage, hud) {
  const source = ctx.relay.use("vrstickt9-hud");
  let closed = false, reading = false, pending = false, frame = 0, drawn = 0;
  stage.hidden = true;
  const current = (id) => !closed && source.provider === ctx.id && typeof id === "number" && Number.isSafeInteger(id) && id > 0 && id === source.state?.ticket;
  const defaults = readConfig(ctx.config);
  async function refresh() {
    if (closed) return;
    if (reading) {
      pending = true;
      return;
    }
    const id = source.state?.ticket;
    if (!current(id)) {
      stage.hidden = true;
      drawn = 0;
      return;
    }
    reading = true;
    pending = false;
    try {
      const model = await source.call("read", id);
      if (!current(id)) return;
      if (!isHudModel(model)) {
        stage.hidden = true;
        source.tell("failed", id);
        return;
      }
      stage.hidden = false;
      hud.setKeyGuide?.(model.showKeyGuide ?? defaults.showKeyGuide ?? true);
      hud.render(model.quick && !model.spatialMenu ? { ...model, spatialMenu: true } : model);
      if (drawn === id) return;
      drawn = id;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (current(id)) source.tell("drawn", id);
        });
      });
    } catch {
      if (current(id)) source.tell("failed", id);
    } finally {
      reading = false;
      if (pending) void refresh();
    }
  }
  const stop = source.watch(() => {
    void refresh();
  });
  void refresh();
  return () => {
    closed = true;
    stop();
    cancelAnimationFrame(frame);
    hud.dispose();
    stage.remove();
  };
}
var panel_default = {
  name: "ayano.vrstickt9",
  apply(ctx) {
    ctx.effect(() => ctx.slot.mount((root) => {
      const config = readConfig(ctx.config);
      const native = "panel" in ctx;
      const layout = native ? hudPlacement(config) : compactLayout(config);
      const stage = root.ownerDocument.createElement("div");
      Object.assign(stage.style, {
        position: "absolute",
        pointerEvents: "none",
        left: "0",
        top: "0",
        // 档位切换时 SVG viewBox 的比例不变，复用原画布和已排版的文字。
        width: native ? layout.pageWidth + "px" : "100vw",
        height: native ? layout.pageHeight + "px" : "100vh"
      });
      root.append(stage);
      const hud = mountHud(stage, {
        layout,
        opacity: layout.opacity,
        showCandidateList: config.showCandidateList,
        showKeyGuide: config.showKeyGuide,
        highlight: config.highlightColor === "custom" ? config.customHighlight : config.highlightColor
      });
      if (!native) return compactView(ctx, stage, hud);
      const reportTheme = () => ctx.bus.send("ayano.vrstickt9/theme", ctx.panel.dark);
      const readTheme = ctx.bus.on("ayano.vrstickt9/read-theme", reportTheme);
      const setTheme = ctx.bus.on("ayano.vrstickt9/set-theme", (value) => {
        if (ctx.panel.visible && !ctx.panel.preview && typeof value === "boolean" && value !== ctx.panel.dark) {
          ctx.panel.setDark(value);
        }
      });
      const stopTheme = watchEffect(reportTheme);
      const reportVisible = () => {
        if (!ctx.panel.preview) ctx.bus.send("ayano.vrstickt9/visible", ctx.panel.visible === true);
      };
      const readVisible = ctx.bus.on("ayano.vrstickt9/read-visible", reportVisible);
      const stopVisible = watchEffect(reportVisible);
      const stop = watchEffect(() => {
        const state = ctx.state.value.value;
        if (!isRecord(state) || state["active"] !== true || state["compactVisible"] === true && !ctx.panel.preview || !isHudModel(state["hud"])) {
          stage.hidden = true;
          return;
        }
        stage.hidden = false;
        const model = state["hud"];
        hud.setKeyGuide?.(model.showKeyGuide ?? config.showKeyGuide ?? true);
        hud.render({ ...model, dark: ctx.panel.dark });
      });
      const unlisten = ctx.panel.onSignal((event) => {
        if (ctx.panel.visible && isPadInput(event)) {
          ctx.bus.send("ayano.vrstickt9/pad", event);
        }
      });
      return () => {
        unlisten();
        stop();
        stopTheme();
        readTheme();
        setTheme();
        stopVisible();
        readVisible();
        if (!ctx.panel.preview) ctx.bus.send("ayano.vrstickt9/visible", false);
        hud.dispose();
        stage.remove();
      };
    }));
  }
};
export {
  panel_default as default
};
