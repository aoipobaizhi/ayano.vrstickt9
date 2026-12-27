import type {
  Caller, CanvasFeed, PanelPageState, Serving, XrFrame, XrHand, XrHandle, XrLayer, XrLayerState, XrPlace, XrVec3,
} from '@konkon-lab/foxpanel-sdk';
import type { HudModel, QuickModel } from './input.ts';
import type { Config, DisplayModel, HudRelay, MainContext } from './types.ts';
import {
  compactLayout, displayProfile, hudPlacement, HAND_AT, HAND_PIXEL, HEAD_PIXEL, sheetProfile,
  type DisplayProfile, type Hands, type HudPlacement, type Offset,
} from './layout.ts';

type Layers = Pick<XrHandle, 'setLayers'>;
type Bounds = NonNullable<XrLayer['bounds']>;
type Plane = Extract<XrPlace, { space: string }>;
type Poses = XrFrame['poses'];
type Clock = () => number;

export interface Depth {
  frame(frame: XrFrame, model: HudModel | null, nowMs: number): boolean;
  update?(model: DisplayModel | null): void;
  suspend?(): void;
  readonly compactVisible?: boolean;
  hide(): false;
  resetMenu(): void;
  menuDrawn(id: unknown): void;
  setPerformanceMode(enabled: boolean): boolean;
  dispose(): void;
}

const ENTRY = 'canvas.js';
const KEY = 'symbol-layer';
const TILE = 192;
// 同一画布左侧是两个气泡，右侧是菜单。两者互斥，复用一个悬浮层。
const SHEET_W = 1000, SHEET_H = 716, MENU_X = 200;
const MENU_SCALE = .945;
const WHEEL_Y = 438;
// 气泡向头显浮出 32 毫米，长按期间保持与轮心的距离。
const BUBBLE_LIFT = .032;
const MENU_BOUNDS: Bounds = [MENU_X / SHEET_W, 0, 1, 1];
const FIRST_BOUNDS: Bounds = [0, 0, TILE / SHEET_W, TILE / SHEET_H];
const SECOND_BOUNDS: Bounds = [0, TILE / SHEET_H, TILE / SHEET_W, 2 * TILE / SHEET_H];
let nextMenu = 0;

type Matrix = readonly [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
];

// 只使用连续、数值有效的 3 × 4 姿态矩阵。
function validPose(pose: unknown): pose is { valid: true; mat: Matrix } {
  if (!pose || typeof pose !== 'object' || !('valid' in pose) || pose.valid !== true || !('mat' in pose)) return false;
  const m = pose.mat;
  if (!(Array.isArray(m) || m instanceof Float32Array || m instanceof Float64Array) || m.length !== 12) return false;
  for (const value of m) if (!Number.isFinite(value)) return false;
  return true;
}

export function trackedHands(frame: XrFrame): number {
  const poses = frame.poses?.standing ?? frame.poses?.raw;
  if (frame.session !== 'tracking' || frame.dashboard || !validPose(poses?.head)) return 0;
  return (frame.controllers?.left && validPose(poses.left) ? 1 : 0)
    | (frame.controllers?.right && validPose(poses.right) ? 2 : 0);
}

function cross(a: XrVec3, b: XrVec3): XrVec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

// 手部气泡以轮心为锚点，固定轮盘使用原生面板的物理坐标。
function bubblePlane(poses: Poses, layout: HudPlacement, centerX: number, hand: XrHand | null, wheelY: number): Plane | null {
  const dx = hand ? 0 : (layout.left + layout.width * centerX / 800 - layout.headWidth / 2) * HEAD_PIXEL;
  const dy = hand ? 0 : (layout.headHeight / 2 - layout.top - layout.height * wheelY / 716) * HEAD_PIXEL;
  return placePlane(poses, hand, [dx, dy], BUBBLE_LIFT);
}

// 先使锚点朝向双眼，再沿面片平移裁片中心。相对位置和抬升量以米计。
function placePlane(poses: Poses, hand: XrHand | null, [dx, dy]: Offset, lift = 0, menuHeight: number | null = null): Plane | null {
  const space = poses?.standing ? 'standing' : 'raw';
  const head = poses?.[space]?.head;
  const device = hand ? poses?.[space]?.[hand] : head;
  if (!validPose(head) || !validPose(device)) return null;
  const m = head.mat, d = device.mat;
  // 快捷设置独立于键盘，只缩短前方距离，保留设置里的实际高度。
  const at: XrVec3 = hand ? HAND_AT : menuHeight === null ? [0, -.06, -.74] : [0, menuHeight, -.74 * MENU_SCALE];
  const cx = d[3] - m[3] + d[0] * at[0] + d[1] * at[1] + d[2] * at[2];
  const cy = d[7] - m[7] + d[4] * at[0] + d[5] * at[1] + d[6] * at[2];
  const cz = d[11] - m[11] + d[8] * at[0] + d[9] * at[1] + d[10] * at[2];
  const distance = Math.hypot(cx, cy, cz);
  if (!Number.isFinite(distance) || distance <= Math.max(1e-6, lift)) return null;
  const z: XrVec3 = [-cx / distance, -cy / distance, -cz / distance];
  const up: XrVec3 = Math.abs(z[1]) > .999 ? [0, 0, -1] : [0, 1, 0];
  const right = cross(up, z);
  const length = Math.hypot(...right);
  const x: XrVec3 = [right[0] / length, right[1] / length, right[2] / length];
  const y = cross(z, x);
  // 沿轮心视线向双眼移动，面片保持与原面板平行。
  const rx = cx + dx * x[0] + dy * y[0];
  const ry = cy + dx * x[1] + dy * y[1];
  const rz = cz + dx * x[2] + dy * y[2];
  const ratio = lift ? 1 - lift / Math.hypot(rx, ry, rz) : 1;
  return { space, mat: [
    x[0], y[0], z[0], m[3] + ratio * rx,
    x[1], y[1], z[1], m[7] + ratio * ry,
    x[2], y[2], z[2], m[11] + ratio * rz,
  ] };
}

function samePlane(a: Plane, b: XrPlace | null): boolean {
  return !!b && 'space' in b && a.space === b.space && a.mat.every((value, i) => value === b.mat[i]);
}

// 0.4.2 没有 repaint 序号，通过恢复绘制触发重画，仍须等纹理尺寸和显示回执。
function requestRepaint(feed: CanvasFeed): number {
  if (typeof feed.repaint === 'function') return feed.repaint() ?? 0;
  if (typeof feed.setPainting === 'function') {
    feed.setPainting(false);
    feed.setPainting(true);
  }
  return 0;
}

interface CanvasStream {
  feed: CanvasFeed;
  fits(state: XrLayerState | undefined, nowMs: number): state is XrLayerState;
  change(next: DisplayProfile): boolean;
}

function matches(state: XrLayerState, size: DisplayProfile): boolean {
  return Math.abs(state.width - size.width) <= 4 && Math.abs(state.height - size.height) <= 4;
}

// 帧率上限由创建时的参数决定。性能档立即降至 45，切档时复用窗口和会话。
function canvasStream(ctx: MainContext, entry: string, profile: DisplayProfile, clock?: Clock): CanvasStream {
  const maxFps = displayProfile().fps;
  const feed = ctx.canvas.open(entry, { ...profile, fps: maxFps });
  if (profile.fps !== maxFps) {
    try { feed.setFrameRate?.(profile.fps); }
    catch (error) { feed.close(); throw error; }
  }
  let previous: DisplayProfile | null = null;
  let until = 0, lastFrame = 0;
  function apply(next: DisplayProfile) {
    feed.setFrameRate(next.fps);
    feed.resize(next.width, next.height);
    requestRepaint(feed);
  }
  return {
    feed,
    fits(state: XrLayerState | undefined, nowMs: number): state is XrLayerState {
      lastFrame = nowMs;
      if (!state) return false;
      if (matches(state, profile)) { previous = null; return true; }
      // 两档的比例、裁片边界相同。切换尺寸时使用上一档的最后一帧，最多一秒。
      return !!previous && (clock?.() ?? nowMs) < until && matches(state, previous);
    },
    change(next) {
      if (profile.width === next.width) return true;
      if (!feed.resize || !feed.setFrameRate) return false;
      try { apply(next); }
      catch {
        try { apply(profile); } catch { /* 断线时由原生面板接管 */ }
        return false;
      }
      previous = profile;
      until = (clock?.() ?? lastFrame) + 1000;
      profile = next;
      return true;
    },
  };
}

function createSpatial(ctx: MainContext, handle: Layers, config: Partial<Config>, clock?: Clock): Depth {
  const sheet = sheetProfile(config);
  const layout = hudPlacement(config);
  const diameter = (hands: Hands | null) => 112 * layout.scale * (hands ? hands.left.scale * HAND_PIXEL : HEAD_PIXEL);
  const singleMeters = diameter(layout.singleHands) * .85 / .9;
  const layer = {
    key: KEY, source: { canvas: ENTRY }, meters: diameter(layout.hands),
    sort: 21, standby: true, everyFrame: false,
  };
  const hidden = { ...layer, shown: false, place: null };
  let stream: CanvasStream | undefined;
  let ready = false, repaint = 0, hadTexture = false, disposed = false;
  let waitingSince: number | null = null;
  let active = '', lastPose: Plane | null = null;
  let ticket = 0, lastMenu: QuickModel | null = null, menuReady = false, retryAt = Infinity;

  function dispose() {
    if (disposed) return;
    disposed = true;
    try { handle.setLayers([]); } catch { /* XR 已断开 */ }
    try { stream?.feed.close(); } catch { /* 页面已回收 */ }
  }
  function hide(): false {
    if (disposed || !active) return false;
    active = '';
    lastPose = null;
    try { handle.setLayers([hidden]); } catch { dispose(); }
    return false;
  }
  function redraw() {
    if (!stream) return;
    hadTexture = false;
    try { repaint = requestRepaint(stream.feed); } catch { dispose(); }
  }
  function onState(state: PanelPageState) {
    if (disposed) return;
    if (state === 'failed' || state === 'gone') return dispose();
    ready = state === 'ready';
    resetMenu();
    waitingSince = null;
    // 静态画布只需请求一次重画，等显卡完成复制再接管。
    if (ready) redraw();
    else hide();
  }
  function resetMenu() {
    ticket = 0;
    lastMenu = null;
    retryAt = Infinity;
    menuReady = false;
  }
  function menuDrawn(id: unknown) {
    if (disposed || !ready || !ticket || id !== ticket || menuReady) return;
    menuReady = true;
    redraw();
  }
  // shown 来自上一帧。切换内容后，等显示回执再隐藏平面提示。
  function showLayer(id: string, place: Plane | null, meters: number, bounds: Bounds, state: XrLayerState): boolean {
    if (!place) return hide();
    const visible = active === id && state.shown === true;
    if (id !== active || !samePlane(place, lastPose)) {
      try { handle.setLayers([{ ...layer, place, meters, bounds, shown: true }]); }
      catch { dispose(); return false; }
      active = id;
      lastPose = place;
    }
    return visible;
  }
  function frame(snapshot: XrFrame, vm: HudModel | null, nowMs: number): boolean {
    if (disposed || !stream) return false;
    const state = snapshot?.layers?.[KEY];
    if (!ready || snapshot?.session !== 'tracking' || snapshot.dashboard) {
      waitingSince = null;
      resetMenu();
      return hide();
    }
    if (vm?.quick) {
      // 页面刚挂载时可能尚未订阅总线。补发一次，旧页面的迟到回执不能接管。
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
        // 正文、拼音和候选词只留在原页面。
        ctx.bus?.send?.('ayano.vrstickt9/menu', { ticket, quick: vm.quick, dark: vm.dark, swapButtons: vm.swapButtons });
      }
      if (!menuReady) return hide();
    } else if (ticket) {
      resetMenu();
      hide();
    }
    // SteamVR 重连会销毁纹理，静态画布本身没有变化，需要再请求一帧。
    if (hadTexture && state?.width === 0 && state.height === 0) redraw();
    if (!stream.fits(state, nowMs) || (state.repaint ?? 0) < repaint) {
      if (Number.isFinite(nowMs)) {
        waitingSince ??= nowMs;
        if (nowMs - waitingSince >= 1000) {
          waitingSince = Infinity; // 本轮连续等待只重试一次
          redraw();
        }
      }
      return hide();
    }
    waitingSince = null;
    hadTexture = true;
    if (vm?.quick) {
      const place = placePlane(snapshot.poses, null, [0, 0], 0, layout.menuHeight);
      return showLayer('menu/' + ticket, place, layout.width * HEAD_PIXEL * MENU_SCALE, MENU_BOUNDS, state);
    }
    const hint = vm?.layerHint;
    if (!vm || !hint || !['symbols', 'symbols2'].includes(hint.target) || !['entry', 'choices'].includes(hint.wheel) ||
        (vm.candidateBar && hint.wheel !== 'entry')) return hide();

    const left = (hint.wheel === 'entry') !== !!vm.swapSticks;
    const hand = layout.hands ? (left ? 'left' : 'right') : null;
    if (hand && !snapshot.controllers?.[hand]) return hide();
    const centerX = vm.candidateBar ? 400 : left ? 204 : 596;
    const id = [hand ?? centerX, !!vm.candidateBar, hint.slot, hint.target].join('/');
    const place = bubblePlane(snapshot.poses, layout, centerX, hand, vm.candidateBar ? 427 : WHEEL_Y);
    const bounds = hint.target === 'symbols2' ? SECOND_BOUNDS : FIRST_BOUNDS;
    return showLayer(id, place, vm.candidateBar ? singleMeters : layer.meters, bounds, state);
  }

  if (!ctx.canvas?.open || !handle?.setLayers) disposed = true;
  else try {
    stream = canvasStream(ctx, ENTRY, sheet, clock);
    // 隐藏时保留纹理，首次长按无需再开页面。
    handle.setLayers([hidden]);
    stream.feed.onState(onState);
    if (stream.feed.state && !ready) onState(stream.feed.state);
  } catch { dispose(); }
  return {
    frame, hide, dispose, menuDrawn, resetMenu,
    setPerformanceMode(performanceMode) {
      return !disposed && !!stream && stream.change(sheetProfile({ performanceMode }));
    },
  };
}

// 两档按相同比例裁切，变更像素密度时保持物理位置。
const BODY = 'panel.js';
function bodyPiece(key: string, meters: number, bounds: Bounds): XrLayer {
  return {
    key, source: { canvas: BODY }, meters, bounds, sort: 20, standby: true, everyFrame: false,
    shown: false, place: null,
  };
}
let nextDisplay = 0;

export function createDepth(ctx: MainContext, handle: Layers, config: Partial<Config> = {}, clock?: Clock): Depth {
  if (!ctx.canvas?.open || !ctx.relay?.serve || !handle?.setLayers) {
    return createSpatial(ctx, handle, config, clock);
  }
  let profile = displayProfile(config);
  const layout = compactLayout(config);
  const split = layout.headHeight / profile.height;
  const head = bodyPiece('t9-head', layout.headMeters, [0, 0, 1, split]);
  const hands: [XrHand, XrLayer][] = layout.hands ? [
    ['left', bodyPiece('t9-left', layout.handMeters, [0, split, .5, 1])],
    ['right', bodyPiece('t9-right', layout.handMeters, [.5, split, 1, 1])],
  ] : [];
  // setLayers 每次替换全部图层，菜单、气泡与输入面板一起提交。
  let overlay: readonly XrLayer[] = [], body: readonly XrLayer[] = [];
  let batching = false, dirty = false;
  function flush() {
    if (batching || !dirty) return;
    dirty = false;
    handle.setLayers([...overlay, ...body]);
  }
  function replace(layers: readonly XrLayer[]) {
    if (layers.length === body.length && layers.every((p, i) => {
      const prev = body[i];
      return p === prev || (p.key === prev?.key && p.place && 'space' in p.place && samePlane(p.place, prev.place));
    })) return;
    body = layers;
    dirty = true;
    flush();
  }
  let service: Serving<HudRelay['state']> | undefined;
  let stream: CanvasStream | undefined;
  let hud: DisplayModel | null = null;
  let ticket = 0, revision = 0, repaint: number | null = null;
  let closed = false, visible = false, hadTexture = false;
  function stop(failed = false) {
    if (closed) return;
    closed = true;
    visible = false;
    hud = null;
    if (failed) ctx.log?.('AyanooT9: 输入画布不可用，暂用原生面板', 'warn');
    try { replace([]); } catch { /* XR 已断开 */ }
    try { stream?.feed.close(); } catch { /* 画布已回收 */ }
    service?.close();
  }
  function redraw() {
    if (!stream) return;
    hadTexture = false;
    try { repaint = requestRepaint(stream.feed); } catch { stop(true); }
  }
  function update(model: DisplayModel | null) {
    if (closed) return;
    hud = model;
    // 只公开更新序号。正文、拼音和候选词仅由宿主验证过的本组件画布读取。
    if (ticket && hud) service?.publish({ ticket, revision: ++revision });
  }
  function onState(state: PanelPageState) {
    if (closed) return;
    if (state === 'failed' || state === 'gone') return stop(true);
    ticket = state === 'ready' ? ++nextDisplay : 0;
    repaint = null;
    visible = false;
    replace([head]);
    if (ticket) update(hud);
  }
  function own(caller: Caller, id: unknown): boolean {
    return !closed && ticket !== 0 && id === ticket && caller?.where === 'canvas' && caller.component === ctx.id;
  }
  try {
    service = ctx.relay.serve('vrstickt9-hud', {
      read(caller, id) { return own(caller, id) ? hud : null; },
      drawn(caller, id) { if (own(caller, id) && repaint === null) redraw(); },
      failed(caller, id) { if (own(caller, id)) stop(true); },
    });
    stream = canvasStream(ctx, BODY, profile, clock);
    stream.feed.onState(onState);
    onState(stream.feed.state);
  } catch { stop(true); }

  // 输入画布优先。没有第二张画布时，快捷设置可在原生面板上显示。
  const spatial = createSpatial(ctx, {
    setLayers(layers) {
      overlay = layers;
      dirty = true;
      flush();
    },
  }, config, clock);

  function suspend() {
    visible = false;
    if (closed) return;
    try { replace([head]); } catch { stop(true); }
  }
  function position(frame: XrFrame, vm: HudModel | null, spatialShown: boolean, nowMs: number) {
    if (closed || !stream) return;
    const state = frame.layers?.[head.key];
    if (hadTexture && (!state?.width || !state.height)) redraw();
    if (!vm || repaint === null || frame.session !== 'tracking' || frame.dashboard ||
        (vm.quick && !spatialShown) || !stream.fits(state, nowMs) || (state.repaint ?? 0) < repaint) return suspend();
    hadTexture = true;
    const plane = placePlane(frame.poses, null, layout.headOffset);
    if (!plane) return suspend();
    const pieces: XrLayer[] = [{ ...head, place: plane, shown: true }];
    if (layout.hands && !vm.quick) {
      for (const [hand, piece] of hands) {
        if (!frame.controllers?.[hand] || (vm.candidateBar && (hand === 'right') !== !!vm.swapSticks)) continue;
        const place = placePlane(frame.poses, hand, layout.handOffset);
        if (place) pieces.push({ ...piece, place, shown: true });
      }
    }
    // 从菜单返回或恢复追踪时，只恢复手上的裁片，避免整个面板闪回。
    visible = !!body[0]?.shown && state.shown === true &&
      (visible || pieces.every(p => frame.layers[p.key]?.shown === true));
    replace(pieces);
  }
  return {
    ...spatial, update, suspend,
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
    get compactVisible() { return visible; },
    frame(frame, vm, now) {
      batching = true;
      try {
        const shown = spatial.frame(frame, vm, now);
        position(frame, vm, shown, now);
        return shown;
      } finally {
        batching = false;
        try { flush(); } catch { stop(true); }
      }
    },
    dispose() {
      batching = true;
      stop();
      spatial.dispose();
      batching = false;
      try { flush(); } catch { /* XR 已断开 */ }
    },
  };
}
