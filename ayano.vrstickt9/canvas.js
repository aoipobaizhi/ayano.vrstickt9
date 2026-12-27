// 由 src/canvas.ts 生成，请修改源码。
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
function integer(value, max) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max;
}
function isQuickModel(value) {
  return isRecord(value) && integer(value["index"], 5) && typeof value["confirm"] === "boolean" && typeof value["note"] === "string" && typeof value["guide"] === "string" && (value["close"] === void 0 || typeof value["close"] === "boolean") && typeof value["showKeyGuide"] === "boolean" && typeof value["candidateBar"] === "boolean" && typeof value["performanceMode"] === "boolean" && typeof value["showTyping"] === "boolean" && typeof value["autoSend"] === "boolean";
}

// ayano.vrstickt9/src/canvas.ts
import { mountBubbleSheet, mountHud } from "./hud.js?v=1.0.1-e539ab8c98c8";
import { sheetProfile } from "./layout.js?v=1.0.1-e539ab8c98c8";
var canvas_default = {
  name: "ayano.vrstickt9",
  apply(ctx) {
    ctx.effect(() => ctx.slot.mount((root) => {
      const config = readConfig(ctx.config);
      const color = config.highlightColor === "custom" ? config.customHighlight : config.highlightColor;
      const surface = root.ownerDocument.createElement("div");
      surface.style.cssText = "width:1000px;height:716px;transform-origin:0 0";
      root.append(surface);
      const view = root.ownerDocument.defaultView;
      const resize = () => {
        const width = root.clientWidth || view?.innerWidth || sheetProfile(config).width;
        surface.style.transform = "scale(" + width / 1e3 + ")";
      };
      resize();
      view?.addEventListener("resize", resize);
      const sheet = mountBubbleSheet(surface, color);
      const stage = root.ownerDocument.createElement("div");
      stage.style.cssText = "position:fixed;left:200px;top:0;width:800px;height:716px;pointer-events:none";
      surface.append(stage);
      const menu = mountHud(stage, { overlayOnly: true, highlight: color });
      let current = 0, frame = 0;
      const unlisten = ctx.bus.on("ayano.vrstickt9/menu", (data) => {
        if (!isRecord(data)) return;
        const { ticket, quick, dark, swapButtons } = data;
        if (typeof ticket !== "number" || !Number.isSafeInteger(ticket) || ticket <= 0 || typeof dark !== "boolean" || typeof swapButtons !== "boolean" || !isQuickModel(quick)) return;
        menu.render({ quick, dark, swapButtons });
        if (current === ticket) return;
        current = ticket;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => ctx.bus.send("ayano.vrstickt9/menu-drawn", current));
        });
      });
      const stop = ctx.bus.on("ayano.vrstickt9/theme", (dark) => {
        if (typeof dark === "boolean") sheet.theme(dark);
      });
      ctx.bus.send("ayano.vrstickt9/read-theme");
      return () => {
        cancelAnimationFrame(frame);
        unlisten();
        stop();
        menu.dispose();
        stage.remove();
        sheet.dispose();
        view?.removeEventListener("resize", resize);
        surface.remove();
      };
    }));
  }
};
export {
  canvas_default as default
};
