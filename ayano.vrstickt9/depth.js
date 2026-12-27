import { compactLayout, displayProfile, hudPlacement, HAND_AT, HAND_PIXEL, HEAD_PIXEL, sheetProfile } from './layout.js?v=1.0.1-138e26dfce8d';

const ENTRY = 'canvas.js';
const KEY = 'symbol-layer';
const TILE = 192;
// 同一画布左侧为两个气泡，右侧为菜单。两者互斥，复用一个 OpenVR 悬浮层。
const SHEET_W = 1000, SHEET_H = 716, MENU_X = 200;
const MENU_SCALE = .945;
// 气泡朝头显方向浮出 32 毫米，长按期间始终保持与轮心的距离。
const BUBBLE_LIFT = .032;
const MENU_BOUNDS = [MENU_X/SHEET_W,0,1,1];
const FIRST_BOUNDS = [0,0,TILE/SHEET_W,TILE/SHEET_H];
const SECOND_BOUNDS = [0,TILE/SHEET_H,TILE/SHEET_W,2*TILE/SHEET_H];
let nextMenu = 0;
const WHEEL_Y = 438;
const validMatrix = m => m?.length === 12 && m.every?.(Number.isFinite);
const cross = (a,b) => [
  a[1]*b[2] - a[2]*b[1],
  a[2]*b[0] - a[0]*b[2],
  a[0]*b[1] - a[1]*b[0]
];

const validPose = pose => !!pose?.valid && validMatrix(pose.mat);
export function trackedHands(frame) {
  const poses = frame.poses?.standing ?? frame.poses?.raw;
  if (frame.session !== 'tracking' || frame.dashboard || !validPose(poses?.head)) return 0;
  return (frame.controllers?.left && validPose(poses.left) ? 1 : 0)
    | (frame.controllers?.right && validPose(poses.right) ? 2 : 0);
}

// 手部气泡的锚点为轮心，固定轮盘使用原生面板的物理坐标。
function bubblePlane(poses, layout, centerX, hand, wheelY) {
  const dx = hand ? 0 : (layout.left + layout.width * centerX / 800 - layout.headWidth/2) * HEAD_PIXEL;
  const dy = hand ? 0 : (layout.headHeight/2 - layout.top - layout.height * wheelY / 716) * HEAD_PIXEL;
  return placePlane(poses,hand,[dx,dy],BUBBLE_LIFT);
}

// 与 SteamVR 的 piecePose 一致。先使原锚点朝向双眼，再沿面片平移裁片中心。
function placePlane(poses, hand, [dx,dy], lift = 0, menuHeight = null) {
  const space = poses?.standing ? 'standing' : 'raw';
  const head = poses?.[space]?.head;
  const device = hand ? poses?.[space]?.[hand] : head;
  if (!validPose(head) || !validPose(device)) return null;
  const m = head.mat, d = device.mat;
  // 菜单独立于键盘。只缩短前方距离，保留设置里的实际高度，包括 0。
  const at = hand ? HAND_AT : menuHeight === null ? [0,-.06,-.74] : [0,menuHeight,-.74*MENU_SCALE];
  const center = [0,4,8].map(i => d[i+3] - m[i+3] + d[i]*at[0] + d[i+1]*at[1] + d[i+2]*at[2]);
  const distance = Math.hypot(...center);
  if (!Number.isFinite(distance) || distance <= Math.max(1e-6,lift)) return null;
  const z = center.map(v => -v / distance);
  const up = Math.abs(z[1]) > .999 ? [0,0,-1] : [0,1,0];
  const right = cross(up,z);
  const length = Math.hypot(...right);
  const x = right.map(v => v / length);
  const y = cross(z,x);
  const ray = center.map((v,i) => v + dx*x[i] + dy*y[i]);
  // 两眼共用一个真实空间位置。沿轮心视线移动，面片保持与原面板平行。
  const ratio = lift ? 1 - lift / Math.hypot(...ray) : 1;
  const mat = ray.flatMap((v,i) => [x[i], y[i], z[i], m[i*4+3] + ratio*v]);
  return {space,mat};
}

// FoxPanel 将 setFrameRate 限制在创建时的上限内。两个档位都先声明 60，
// 性能档立即设为 45。切换时复用同一窗口、图层和输入会话。
function canvasStream(ctx,entry,profile) {
  const maxFps = displayProfile().fps;
  const feed = ctx.canvas.open(entry,{...profile,fps:maxFps});
  if (profile.fps !== maxFps) {
    try { feed.setFrameRate?.(profile.fps); }
    catch (error) { feed.close(); throw error; }
  }
  let previous, until = 0;
  const matches = (state,size) => Math.abs(state?.width-size.width) <= 4 &&
    Math.abs(state.height-size.height) <= 4;
  function apply(next) {
    feed.setFrameRate(next.fps);
    feed.resize(next.width,next.height);
    feed.repaint?.();
  }
  return {
    feed,
    fits(state) {
      if (matches(state,profile)) { previous = null; return true; }
      // 两档的比例、裁片边界相同。尺寸切换过程中继续显示最后一帧。
      return !!previous && performance.now() < until && matches(state,previous);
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
      until = performance.now()+1000;
      profile = next;
      return true;
    }
  };
}

function createSpatial(ctx, handle, config) {
  const sheet = sheetProfile(config);
  const layout = hudPlacement(config);
  const diameter = hands => 112 * layout.scale * (hands ? hands.left.scale * HAND_PIXEL : HEAD_PIXEL);
  const singleMeters = diameter(layout.singleHands) * .85/.9;
  const layer = {
    key:KEY, source:{canvas:ENTRY}, meters:diameter(layout.hands),
    sort:21, standby:true, everyFrame:false
  };
  const hidden = {...layer, shown:false, place:null};
  let stream, feed, ready = false, repaint = 0, hadTexture = false, disposed = false;
  let waitingSince = null;
  let active = '', lastPose = null;
  let ticket = 0, lastMenu = null, menuReady = false, retryAt = Infinity;

  function dispose() {
    if (disposed) return;
    disposed = true;
    try { handle.setLayers([]); } catch { /* XR 已断开 */ }
    try { feed?.close(); } catch { /* 页面已回收 */ }
  }
  function hide() {
    if (disposed || !active) return false;
    active = '';
    lastPose = null;
    try { handle.setLayers([hidden]); } catch { dispose(); }
    return false;
  }
  function redraw() {
    hadTexture = false;
    try { repaint = feed.repaint?.() ?? 0; } catch { dispose(); }
  }
  function onState(state) {
    if (disposed) return;
    if (state === 'failed' || state === 'gone') return dispose();
    ready = state === 'ready';
    resetMenu();
    waitingSince = null;
    if (!ready) return hide();
    // 静态画布只需请求一次重画。等显卡完成复制，避免把空白首帧当成可用纹理。
    redraw();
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
  // shown 来自上一帧。切换图层内容后，等显示回执再隐藏平面提示。
  function showLayer(id,place,meters,bounds,state) {
    if (!place) return hide();
    const visible = active === id && state.shown === true;
    if (id !== active || lastPose?.space !== place.space ||
        place.mat.some((v,i) => v !== lastPose.mat[i])) {
      try { handle.setLayers([{...layer,place,meters,bounds,shown:true}]); }
      catch { dispose(); return false; }
      active = id;
      lastPose = place;
    }
    return visible;
  }
  function frame(snapshot, vm, nowMs) {
    if (disposed) return false;
    const hint = vm?.layerHint;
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
        // 只把菜单状态发给空间层，正文、拼音和候选词始终保留在原页面。
        ctx.bus?.send?.('ayano.vrstickt9/menu',{ticket,quick:vm.quick,dark:vm.dark,swapButtons:vm.swapButtons});
      }
      if (!menuReady) return hide();
    } else if (ticket) {
      resetMenu();
      hide();
    }
    // SteamVR 重连会销毁原生纹理，静态画布本身没有变化，需要再请求一帧。
    if (hadTexture && state?.width === 0 && state.height === 0) redraw();
    // 非整数 DPI 会让实际纹理尺寸略有偏差。首次上传中断时，追踪恢复后补画一次。
    const sized = stream.fits(state);
    if (!sized || (state.repaint ?? 0) < repaint) {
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
      const place = placePlane(snapshot.poses,null,[0,0],0,layout.menuHeight);
      const meters = layout.width * HEAD_PIXEL * MENU_SCALE;
      return showLayer('menu/'+ticket,place,meters,MENU_BOUNDS,state);
    }
    if (!hint ||
        !['symbols','symbols2'].includes(hint.target) || !['entry','choices'].includes(hint.wheel) ||
        (vm.candidateBar && hint.wheel !== 'entry')) return hide();

    const left = (hint.wheel === 'entry') !== !!vm.swapSticks;
    const hand = layout.hands ? (left ? 'left' : 'right') : null;
    // placement 会校验头显和当前手柄的姿态，无需再遍历两只手。
    if (hand && !snapshot.controllers?.[hand]) return hide();
    const centerX = vm.candidateBar ? 400 : left ? 204 : 596;
    const id = [hand ?? centerX,!!vm.candidateBar,hint.slot,hint.target].join('/');
    const place = bubblePlane(snapshot.poses,layout,centerX,hand,vm.candidateBar ? 427 : WHEEL_Y);
    const bounds = hint.target === 'symbols2' ? SECOND_BOUNDS : FIRST_BOUNDS;
    return showLayer(id,place,vm.candidateBar ? singleMeters : layer.meters,bounds,state);
  }

  if (!ctx.canvas?.open || !handle?.setLayers) disposed = true;
  else try {
    stream = canvasStream(ctx,ENTRY,sheet);
    feed = stream.feed;
    // standby 在隐藏时保留纹理，首次长按无需再开页面。
    handle.setLayers([hidden]);
    feed.onState(onState);
    if (feed.state && !ready) onState(feed.state);
  } catch { dispose(); }
  return {frame,hide,dispose,menuDrawn,resetMenu,
    setPerformanceMode(performanceMode) {
      return !disposed && stream.change(sheetProfile({performanceMode}));
    }
  };
}

// 两档按相同比例裁切，原地变更像素密度时不改变物理位置。
const BODY = 'panel.js';
const bodyPiece = (key,meters,bounds) => ({
  key,source:{canvas:BODY},meters,bounds,sort:20,standby:true,everyFrame:false,
  shown:false,place:null
});
let nextDisplay = 0;

export function createDepth(ctx, handle, config = {}) {
  if (!ctx.canvas?.open || !ctx.relay?.serve || !handle?.setLayers) {
    return createSpatial(ctx,handle,config);
  }
  let profile = displayProfile(config);
  const layout = compactLayout(config);
  const split = layout.headHeight / profile.height;
  const head = bodyPiece('t9-head',layout.headMeters,[0,0,1,split]);
  const hands = layout.hands ? [
    ['left',bodyPiece('t9-left',layout.handMeters,[0,split,.5,1])],
    ['right',bodyPiece('t9-right',layout.handMeters,[.5,split,1,1])]
  ] : [];
  // setLayers 每次替换全部图层，将菜单、气泡与输入面板一起提交。
  let overlay = [], body = [], batching = false, dirty = false;
  function flush() {
    if (batching || !dirty) return;
    dirty = false;
    handle.setLayers([...overlay,...body]);
  }
  function replace(layers) {
    if (layers.length === body.length && layers.every((p,i) => {
      const prev = body[i];
      return p === prev || (p.key === prev.key && p.place && p.place.space === prev.place?.space &&
        p.place.mat.every((v,j) => v === prev.place.mat[j]));
    })) return;
    body = layers;
    dirty = true;
    flush();
  }
  let service, stream, feed, hud, ticket = 0, revision = 0, repaint = null;
  let closed = false, visible = false, hadTexture = false;
  function stop(failed = false) {
    if (closed) return;
    closed = true;
    visible = false;
    hud = null;
    if (failed) ctx.log?.('AyanooT9: 输入画布不可用，暂用原生面板','warn');
    try { replace([]); } catch { /* XR 已断开 */ }
    try { feed?.close(); } catch { /* 画布已回收 */ }
    service?.close();
  }
  function redraw() {
    hadTexture = false;
    try { repaint = feed.repaint(); } catch { stop(true); }
  }
  function update(model) {
    if (closed) return;
    hud = model;
    // 只公开更新序号。草稿、拼音和候选词仅由宿主验证过的本组件画布读取。
    if (ticket && hud) service.publish({ticket,revision:++revision});
  }
  function onState(state) {
    if (closed) return;
    if (state === 'failed' || state === 'gone') return stop(true);
    ticket = state === 'ready' ? ++nextDisplay : 0;
    repaint = null;
    visible = false;
    replace([head]);
    if (ticket) update(hud);
  }
  const own = caller => !closed && ticket && caller?.where === 'canvas' && caller.component === ctx.id;
  try {
    service = ctx.relay.serve('vrstickt9-hud',{
      read(caller,id) { return own(caller) && id === ticket ? hud : null; },
      drawn(caller,id) { if (own(caller) && ticket === id && repaint === null) redraw(); },
      failed(caller,id) { if (own(caller) && ticket === id) stop(true); }
    });
    stream = canvasStream(ctx,BODY,profile);
    feed = stream.feed;
    feed.onState(onState);
    onState(feed.state);
  } catch { stop(true); }

  // 优先给输入画布分配名额，快捷设置在没有第二个名额时可用原生面板显示。
  const spatial = createSpatial(ctx,{setLayers(layers) {
    overlay = layers;
    dirty = true;
    flush();
  }},config);

  function suspend() {
    visible = false;
    if (closed) return;
    try { replace([head]); } catch { stop(true); }
  }
  function position(frame,vm,spatialShown) {
    if (closed) return;
    const state = frame.layers?.[head.key];
    if (hadTexture && (!state?.width || !state.height)) redraw();
    if (!vm || repaint == null || frame.session !== 'tracking' || frame.dashboard ||
        (vm.quick && !spatialShown) ||
        !stream.fits(state) ||
        (state.repaint ?? 0) < repaint) return suspend();
    hadTexture = true;
    const plane = placePlane(frame.poses,null,layout.headOffset);
    if (!plane) return suspend();
    const pieces = [{...head,place:plane,shown:true}];
    if (layout.hands && !vm.quick) {
      for (const [hand,piece] of hands) {
        if (!frame.controllers?.[hand] || (vm.candidateBar && (hand === 'right') !== !!vm.swapSticks)) continue;
        const place = placePlane(frame.poses,hand,layout.handOffset);
        if (place) pieces.push({...piece,place,shown:true});
      }
    }
    // 从快捷设置返回或恢复一只手的跟踪时，只需恢复手上的裁片，避免整个面板闪回。
    visible = !!body[0]?.shown && state.shown === true &&
      (visible || pieces.every(p => frame.layers[p.key]?.shown === true));
    replace(pieces);
  }
  return {
    ...spatial, update, suspend,
    setPerformanceMode(performanceMode) {
      if (closed) return spatial.setPerformanceMode(performanceMode);
      const next = displayProfile({performanceMode});
      if (!stream.change(next)) return false;
      if (!spatial.setPerformanceMode(performanceMode)) {
        stream.change(profile);
        return false;
      }
      profile = next;
      return true;
    },
    get compactVisible() { return visible; },
    frame(frame,vm,now) {
      batching = true;
      try {
        const shown = spatial.frame(frame,vm,now);
        position(frame,vm,shown);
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
    }
  };
}
