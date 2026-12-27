// 由 src/layout.ts 生成，请修改源码。
// ayano.vrstickt9/src/layout.ts
var HAND_AT = [0, 0.085, -0.035];
function displayProfile(config = {}) {
  return config.performanceMode === true ? { width: 800, height: 640, scale: 1, fps: 45 } : { width: 1e3, height: 800, scale: 1, fps: 60 };
}
function sheetProfile(config = {}) {
  const { fps } = displayProfile(config);
  const factor = config.performanceMode === true ? 0.75 : 1;
  return { width: 1e3 * factor, height: 716 * factor, scale: 1, fps };
}
function clamp(value, fallback, min, max) {
  return value !== void 0 && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}
function metrics(config) {
  const follow = config.followHands === true;
  const unit = clamp(config.size, 135, 95, 170) / 100 * 0.55 / 1440;
  const handUnit = unit * 0.715;
  return {
    follow,
    unit,
    handUnit,
    // 限制单轮盘的最大尺寸，给两排按键提示留出空间。
    singleRatio: Math.min(1, 290 / 287 * (0.312 / 720) / handUnit),
    dx: clamp(config.offsetCm, 0, -6, 6) / 100,
    // 跟手时输入框、拼音和候选框共用头显锚点，整组下移 3 厘米。
    dy: (clamp(config.heightCm, -6, -20, 8) + 6 - (follow ? 3 : 0)) / 100,
    menuHeight: clamp(config.menuHeightCm, 4, -10, 12) / 100,
    opacity: clamp(config.opacity, 94, 80, 100) / 100
  };
}
function compactLayout(config = {}) {
  const { width: pageWidth, height: pageHeight } = displayProfile(config);
  const { follow, unit, handUnit, singleRatio, dx, dy, opacity } = metrics(config);
  const f = pageWidth / 1e3;
  const headHeight = follow ? 320 * f : pageHeight;
  const scale = (follow ? 0.96 : 1.08) * f;
  const width = 800 * scale, height = 716 * scale;
  const left = (pageWidth - width) / 2;
  const top = headHeight / 2 - (follow ? 157.5 : 358) * scale;
  const wheelY = 507 * f;
  const hand = (x, ratio) => ({
    x: (x * f - left) / scale,
    y: (wheelY - top) / scale,
    scale: f * ratio / scale
  });
  const hands = (ratio) => follow ? { left: hand(250, ratio), right: hand(750, ratio) } : null;
  return {
    pageWidth,
    pageHeight,
    headHeight,
    width,
    height,
    left,
    top,
    scale,
    opacity,
    menuTop: top,
    hands: hands(1),
    singleHands: hands(singleRatio),
    headMeters: pageWidth * unit / scale,
    handMeters: pageWidth / 2 * handUnit / f,
    headOffset: [dx, dy - (headHeight / 2 - top - 60 * scale) * unit / scale],
    handOffset: [0, (wheelY - (headHeight + pageHeight) / 2) * handUnit / f]
  };
}
var HEAD_WIDTH = 462;
var HEAD_HEIGHT = 792;
var HEAD_PIXEL = 0.672 / HEAD_WIDTH;
var HAND_PIXEL = 0.2184 / 336;
function hudPlacement(config = {}) {
  const { follow, unit, handUnit, singleRatio, dx, dy, opacity, menuHeight } = metrics(config);
  const scale = unit / HEAD_PIXEL;
  const width = 800 * scale, height = 716 * scale;
  const left = HEAD_WIDTH / 2 + dx / HEAD_PIXEL - width / 2;
  const top = HEAD_HEIGHT / 2 - dy / HEAD_PIXEL - 60 * scale;
  const menuLeft = HEAD_WIDTH / 2 - width / 2;
  const menuTop = HEAD_HEIGHT / 2 - (0.06 + menuHeight) / HEAD_PIXEL - height / 2;
  const hand = (y, ratio) => ({
    x: (730 - left) / scale,
    y: (y - top) / scale,
    scale: handUnit * ratio / HAND_PIXEL / scale
  });
  const hands = (ratio) => follow ? { left: hand(198, ratio), right: hand(602, ratio) } : null;
  return {
    width,
    height,
    left,
    top,
    scale,
    menuTop,
    menuLeft,
    menuHeight,
    opacity,
    pageWidth: 1e3,
    pageHeight: 800,
    headWidth: HEAD_WIDTH,
    headHeight: HEAD_HEIGHT,
    hands: hands(1),
    singleHands: hands(singleRatio)
  };
}
export {
  HAND_AT,
  HAND_PIXEL,
  HEAD_PIXEL,
  compactLayout,
  displayProfile,
  hudPlacement,
  sheetProfile
};
