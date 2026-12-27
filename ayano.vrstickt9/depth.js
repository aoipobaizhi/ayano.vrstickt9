// 由 src/depth.ts 生成，请修改源码。
// ayano.vrstickt9/src/depth.ts
import {
  compactLayout,
  displayProfile,
  hudPlacement,
  HAND_AT,
  HAND_PIXEL,
  HEAD_PIXEL,
  sheetProfile
} from "./layout.js?v=1.0.1-1a072101aebe";
var ENTRY = "canvas.js";
var KEY = "symbol-layer";
var TILE = 192;
var SHEET_W = 1e3;
var SHEET_H = 716;
var MENU_X = 200;
var MENU_SCALE = 0.945;
var WHEEL_Y = 438;
var BUBBLE_LIFT = 0.032;
var MENU_BOUNDS = [MENU_X / SHEET_W, 0, 1, 1];
var FIRST_BOUNDS = [0, 0, TILE / SHEET_W, TILE / SHEET_H];
var SECOND_BOUNDS = [0, TILE / SHEET_H, TILE / SHEET_W, 2 * TILE / SHEET_H];
var nextMenu = 0;
function validPose(pose) {
  if (!pose || typeof pose !== "object" || !("valid" in pose) || pose.valid !== true || !("mat" in pose)) return false;
  const m = pose.mat;
  if (!(Array.isArray(m) || m instanceof Float32Array || m instanceof Float64Array) || m.length !== 12) return false;
  for (const value of m) if (!Number.isFinite(value)) return false;
  return true;
}
function trackedHands(frame) {
  const poses = frame.poses?.standing ?? frame.poses?.raw;
  if (frame.session !== "tracking" || frame.dashboard || !validPose(poses?.head)) return 0;
  return (frame.controllers?.left && validPose(poses.left) ? 1 : 0) | (frame.controllers?.right && validPose(poses.right) ? 2 : 0);
}
function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}
function bubblePlane(poses, layout, centerX, hand, wheelY) {
  const dx = hand ? 0 : (layout.left + layout.width * centerX / 800 - layout.headWidth / 2) * HEAD_PIXEL;
  const dy = hand ? 0 : (layout.headHeight / 2 - layout.top - layout.height * wheelY / 716) * HEAD_PIXEL;
  return placePlane(poses, hand, [dx, dy], BUBBLE_LIFT);
}
function placePlane(poses, hand, [dx, dy], lift = 0, menuHeight = null) {
  const space = poses?.standing ? "standing" : "raw";
  const head = poses?.[space]?.head;
  const device = hand ? poses?.[space]?.[hand] : head;
  if (!validPose(head) || !validPose(device)) return null;
  const m = head.mat, d = device.mat;
  const at = hand ? HAND_AT : menuHeight === null ? [0, -0.06, -0.74] : [0, menuHeight, -0.74 * MENU_SCALE];
  const cx = d[3] - m[3] + d[0] * at[0] + d[1] * at[1] + d[2] * at[2];
  const cy = d[7] - m[7] + d[4] * at[0] + d[5] * at[1] + d[6] * at[2];
  const cz = d[11] - m[11] + d[8] * at[0] + d[9] * at[1] + d[10] * at[2];
  const distance = Math.hypot(cx, cy, cz);
  if (!Number.isFinite(distance) || distance <= Math.max(1e-6, lift)) return null;
  const z = [-cx / distance, -cy / distance, -cz / distance];
  const up = Math.abs(z[1]) > 0.999 ? [0, 0, -1] : [0, 1, 0];
  const right = cross(up, z);
  const length = Math.hypot(...right);
  const x = [right[0] / length, right[1] / length, right[2] / length];
  const y = cross(z, x);
  const rx = cx + dx * x[0] + dy * y[0];
  const ry = cy + dx * x[1] + dy * y[1];
  const rz = cz + dx * x[2] + dy * y[2];
  const ratio = lift ? 1 - lift / Math.hypot(rx, ry, rz) : 1;
  return { space, mat: [
    x[0],
    y[0],
    z[0],
    m[3] + ratio * rx,
    x[1],
    y[1],
    z[1],
    m[7] + ratio * ry,
    x[2],
    y[2],
    z[2],
    m[11] + ratio * rz
  ] };
}
function samePlane(a, b) {
  return !!b && "space" in b && a.space === b.space && a.mat.every((value, i) => value === b.mat[i]);
}
function requestRepaint(feed) {
  if (typeof feed.repaint === "function") return feed.repaint() ?? 0;
  if (typeof feed.setPainting === "function") {
    feed.setPainting(false);
    feed.setPainting(true);
  }
  return 0;
}
function matches(state, size) {
  return Math.abs(state.width - size.width) <= 4 && Math.abs(state.height - size.height) <= 4;
}
function canvasStream(ctx, entry, profile, clock) {
  const maxFps = displayProfile().fps;
  const feed = ctx.canvas.open(entry, { ...profile, fps: maxFps });
  if (profile.fps !== maxFps) {
    try {
      feed.setFrameRate?.(profile.fps);
    } catch (error) {
      feed.close();
      throw error;
    }
  }
  let previous = null;
  let until = 0, lastFrame = 0;
  function apply(next) {
    feed.setFrameRate(next.fps);
    feed.resize(next.width, next.height);
    requestRepaint(feed);
  }
  return {
    feed,
    fits(state, nowMs) {
      lastFrame = nowMs;
      if (!state) return false;
      if (matches(state, profile)) {
        previous = null;
        return true;
      }
      return !!previous && (clock?.() ?? nowMs) < until && matches(state, previous);
    },
    change(next) {
      if (profile.width === next.width) return true;
      if (!feed.resize || !feed.setFrameRate) return false;
      try {
        apply(next);
      } catch {
        try {
          apply(profile);
        } catch {
        }
        return false;
      }
      previous = profile;
      until = (clock?.() ?? lastFrame) + 1e3;
      profile = next;
      return true;
    }
  };
}
function createSpatial(ctx, handle, config, clock) {
  const sheet = sheetProfile(config);
  const layout = hudPlacement(config);
  const diameter = (hands) => 112 * layout.scale * (hands ? hands.left.scale * HAND_PIXEL : HEAD_PIXEL);
  const singleMeters = diameter(layout.singleHands) * 0.85 / 0.9;
  const layer = {
    key: KEY,
    source: { canvas: ENTRY },
    meters: diameter(layout.hands),
    sort: 21,
    standby: true,
    everyFrame: false
  };
  const hidden = { ...layer, shown: false, place: null };
  let stream;
  let ready = false, repaint = 0, hadTexture = false, disposed = false;
  let waitingSince = null;
  let active = "", lastPose = null;
  let ticket = 0, lastMenu = null, menuReady = false, retryAt = Infinity;
  function dispose() {
    if (disposed) return;
    disposed = true;
    try {
      handle.setLayers([]);
    } catch {
    }
    try {
      stream?.feed.close();
    } catch {
    }
  }
  function hide() {
    if (disposed || !active) return false;
    active = "";
    lastPose = null;
    try {
      handle.setLayers([hidden]);
    } catch {
      dispose();
    }
    return false;
  }
  function redraw() {
    if (!stream) return;
    hadTexture = false;
    try {
      repaint = requestRepaint(stream.feed);
    } catch {
      dispose();
    }
  }
  function onState(state) {
    if (disposed) return;
    if (state === "failed" || state === "gone") return dispose();
    ready = state === "ready";
    resetMenu();
    waitingSince = null;
    if (ready) redraw();
    else hide();
  }
  function resetMenu() {
    ticket = 0;
    lastMenu = null;
    retryAt = Infinity;
    menuReady = false;
  }
  function menuDrawn(id) {
    if (disposed || !ready || !ticket || id !== ticket || menuReady) return;
    menuReady = true;
    redraw();
  }
  function showLayer(id, place, meters, bounds, state) {
    if (!place) return hide();
    const visible = active === id && state.shown === true;
    if (id !== active || !samePlane(place, lastPose)) {
      try {
        handle.setLayers([{ ...layer, place, meters, bounds, shown: true }]);
      } catch {
        dispose();
        return false;
      }
      active = id;
      lastPose = place;
    }
    return visible;
  }
  function frame(snapshot, vm, nowMs) {
    if (disposed || !stream) return false;
    const state = snapshot?.layers?.[KEY];
    if (!ready || snapshot?.session !== "tracking" || snapshot.dashboard) {
      waitingSince = null;
      resetMenu();
      return hide();
    }
    if (vm?.quick) {
      if (!ticket) {
        ticket = ++nextMenu;
        retryAt = nowMs + 700;
      } else if (!menuReady && nowMs >= retryAt) {
        ticket = ++nextMenu;
        retryAt = Infinity;
        lastMenu = null;
      }
      if (vm.quick !== lastMenu) {
        lastMenu = vm.quick;
        ctx.bus?.send?.("ayano.vrstickt9/menu", { ticket, quick: vm.quick, dark: vm.dark, swapButtons: vm.swapButtons });
      }
      if (!menuReady) return hide();
    } else if (ticket) {
      resetMenu();
      hide();
    }
    if (hadTexture && state?.width === 0 && state.height === 0) redraw();
    if (!stream.fits(state, nowMs) || (state.repaint ?? 0) < repaint) {
      if (Number.isFinite(nowMs)) {
        waitingSince ??= nowMs;
        if (nowMs - waitingSince >= 1e3) {
          waitingSince = Infinity;
          redraw();
        }
      }
      return hide();
    }
    waitingSince = null;
    hadTexture = true;
    if (vm?.quick) {
      const place2 = placePlane(snapshot.poses, null, [0, 0], 0, layout.menuHeight);
      return showLayer("menu/" + ticket, place2, layout.width * HEAD_PIXEL * MENU_SCALE, MENU_BOUNDS, state);
    }
    const hint = vm?.layerHint;
    if (!vm || !hint || !["symbols", "symbols2"].includes(hint.target) || !["entry", "choices"].includes(hint.wheel) || vm.candidateBar && hint.wheel !== "entry") return hide();
    const left = hint.wheel === "entry" !== !!vm.swapSticks;
    const hand = layout.hands ? left ? "left" : "right" : null;
    if (hand && !snapshot.controllers?.[hand]) return hide();
    const centerX = vm.candidateBar ? 400 : left ? 204 : 596;
    const id = [hand ?? centerX, !!vm.candidateBar, hint.slot, hint.target].join("/");
    const place = bubblePlane(snapshot.poses, layout, centerX, hand, vm.candidateBar ? 427 : WHEEL_Y);
    const bounds = hint.target === "symbols2" ? SECOND_BOUNDS : FIRST_BOUNDS;
    return showLayer(id, place, vm.candidateBar ? singleMeters : layer.meters, bounds, state);
  }
  if (!ctx.canvas?.open || !handle?.setLayers) disposed = true;
  else try {
    stream = canvasStream(ctx, ENTRY, sheet, clock);
    handle.setLayers([hidden]);
    stream.feed.onState(onState);
    if (stream.feed.state && !ready) onState(stream.feed.state);
  } catch {
    dispose();
  }
  return {
    frame,
    hide,
    dispose,
    menuDrawn,
    resetMenu,
    setPerformanceMode(performanceMode) {
      return !disposed && !!stream && stream.change(sheetProfile({ performanceMode }));
    }
  };
}
var BODY = "panel.js";
function bodyPiece(key, meters, bounds) {
  return {
    key,
    source: { canvas: BODY },
    meters,
    bounds,
    sort: 20,
    standby: true,
    everyFrame: false,
    shown: false,
    place: null
  };
}
var nextDisplay = 0;
function createDepth(ctx, handle, config = {}, clock) {
  if (!ctx.canvas?.open || !ctx.relay?.serve || !handle?.setLayers) {
    return createSpatial(ctx, handle, config, clock);
  }
  let profile = displayProfile(config);
  const layout = compactLayout(config);
  const split = layout.headHeight / profile.height;
  const head = bodyPiece("t9-head", layout.headMeters, [0, 0, 1, split]);
  const hands = layout.hands ? [
    ["left", bodyPiece("t9-left", layout.handMeters, [0, split, 0.5, 1])],
    ["right", bodyPiece("t9-right", layout.handMeters, [0.5, split, 1, 1])]
  ] : [];
  let overlay = [], body = [];
  let batching = false, dirty = false;
  function flush() {
    if (batching || !dirty) return;
    dirty = false;
    handle.setLayers([...overlay, ...body]);
  }
  function replace(layers) {
    if (layers.length === body.length && layers.every((p, i) => {
      const prev = body[i];
      return p === prev || p.key === prev?.key && p.place && "space" in p.place && samePlane(p.place, prev.place);
    })) return;
    body = layers;
    dirty = true;
    flush();
  }
  let service;
  let stream;
  let hud = null;
  let ticket = 0, revision = 0, repaint = null;
  let closed = false, visible = false, hadTexture = false;
  function stop(failed = false) {
    if (closed) return;
    closed = true;
    visible = false;
    hud = null;
    if (failed) ctx.log?.("AyanooT9: 输入画布不可用，暂用原生面板", "warn");
    try {
      replace([]);
    } catch {
    }
    try {
      stream?.feed.close();
    } catch {
    }
    service?.close();
  }
  function redraw() {
    if (!stream) return;
    hadTexture = false;
    try {
      repaint = requestRepaint(stream.feed);
    } catch {
      stop(true);
    }
  }
  function update(model) {
    if (closed) return;
    hud = model;
    if (ticket && hud) service?.publish({ ticket, revision: ++revision });
  }
  function onState(state) {
    if (closed) return;
    if (state === "failed" || state === "gone") return stop(true);
    ticket = state === "ready" ? ++nextDisplay : 0;
    repaint = null;
    visible = false;
    replace([head]);
    if (ticket) update(hud);
  }
  function own(caller, id) {
    return !closed && ticket !== 0 && id === ticket && caller?.where === "canvas" && caller.component === ctx.id;
  }
  try {
    service = ctx.relay.serve("vrstickt9-hud", {
      read(caller, id) {
        return own(caller, id) ? hud : null;
      },
      drawn(caller, id) {
        if (own(caller, id) && repaint === null) redraw();
      },
      failed(caller, id) {
        if (own(caller, id)) stop(true);
      }
    });
    stream = canvasStream(ctx, BODY, profile, clock);
    stream.feed.onState(onState);
    onState(stream.feed.state);
  } catch {
    stop(true);
  }
  const spatial = createSpatial(ctx, {
    setLayers(layers) {
      overlay = layers;
      dirty = true;
      flush();
    }
  }, config, clock);
  function suspend() {
    visible = false;
    if (closed) return;
    try {
      replace([head]);
    } catch {
      stop(true);
    }
  }
  function position(frame, vm, spatialShown, nowMs) {
    if (closed || !stream) return;
    const state = frame.layers?.[head.key];
    if (hadTexture && (!state?.width || !state.height)) redraw();
    if (!vm || repaint === null || frame.session !== "tracking" || frame.dashboard || vm.quick && !spatialShown || !stream.fits(state, nowMs) || (state.repaint ?? 0) < repaint) return suspend();
    hadTexture = true;
    const plane = placePlane(frame.poses, null, layout.headOffset);
    if (!plane) return suspend();
    const pieces = [{ ...head, place: plane, shown: true }];
    if (layout.hands && !vm.quick) {
      for (const [hand, piece] of hands) {
        if (!frame.controllers?.[hand] || vm.candidateBar && hand === "right" !== !!vm.swapSticks) continue;
        const place = placePlane(frame.poses, hand, layout.handOffset);
        if (place) pieces.push({ ...piece, place, shown: true });
      }
    }
    visible = !!body[0]?.shown && state.shown === true && (visible || pieces.every((p) => frame.layers[p.key]?.shown === true));
    replace(pieces);
  }
  return {
    ...spatial,
    update,
    suspend,
    setPerformanceMode(performanceMode) {
      if (closed || !stream) return spatial.setPerformanceMode(performanceMode);
      const next = displayProfile({ performanceMode });
      if (!stream.change(next)) return false;
      if (!spatial.setPerformanceMode(performanceMode)) {
        stream.change(profile);
        return false;
      }
      profile = next;
      return true;
    },
    get compactVisible() {
      return visible;
    },
    frame(frame, vm, now) {
      batching = true;
      try {
        const shown = spatial.frame(frame, vm, now);
        position(frame, vm, shown, now);
        return shown;
      } finally {
        batching = false;
        try {
          flush();
        } catch {
          stop(true);
        }
      }
    },
    dispose() {
      batching = true;
      stop();
      spatial.dispose();
      batching = false;
      try {
        flush();
      } catch {
      }
    }
  };
}
export {
  createDepth,
  trackedHands
};
