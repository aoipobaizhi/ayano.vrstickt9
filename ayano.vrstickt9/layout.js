// 单位是米。尺寸和位置只改变 SteamVR 图层，不为偏移和缩放预留大块透明像素。
export const HAND_AT = [0, .085, -.035];
export function displayProfile(config = {}) {
  return config.performanceMode === true
    ? {width:800,height:640,scale:1,fps:45}
    : {width:1000,height:800,scale:1,fps:60};
}

// 菜单与气泡按同一比例缩放，纹理边界和 3D 高度无需随档位调整。
export function sheetProfile(config = {}) {
  const {fps} = displayProfile(config);
  const factor = config.performanceMode === true ? .75 : 1;
  return {width:1000*factor,height:716*factor,scale:1,fps};
}

function metrics(config) {
  const value = (key, fallback, min, max) => Number.isFinite(config[key])
    ? Math.min(max, Math.max(min, config[key])) : fallback;
  const follow = config.followHands === true;
  const unit = value('size',135,95,170) / 100 * .55 / 1440;
  const handUnit = unit * .715;
  return {
    follow, unit, handUnit,
    // 保留旧版最大尺寸时单轮盘的比例，双排提示下沿不会压到裁片边缘。
    singleRatio: Math.min(1,290/287 * (.312/720) / handUnit),
    dx: value('offsetCm',0,-6,6) / 100,
    // 输入框、拼音和候选框共用头显锚点。跟手时整组下移 3 厘米，轮盘独立定位。
    dy: (value('heightCm',-6,-20,8)+6-(follow ? 3 : 0)) / 100,
    menuHeight: value('menuHeightCm',4,-10,12) / 100,
    opacity: value('opacity',94,80,100) / 100
  };
}

export function compactLayout(config = {}) {
  const {width:pageWidth,height:pageHeight} = displayProfile(config);
  const {follow,unit,handUnit,singleRatio,dx,dy,opacity} = metrics(config);
  const f = pageWidth / 1000;
  // 固定轮盘用整张画布。跟手时上方容纳拼音、候选词及复制提示，下方两块给双手。
  const headHeight = follow ? 320*f : pageHeight;
  const scale = (follow ? .96 : 1.08)*f;
  const width = 800*scale, height = 716*scale;
  const left = (pageWidth-width)/2;
  const top = headHeight/2 - (follow ? 157.5 : 358)*scale;
  // 两排按键提示在轮心下方占用更多空间。把轮心上移，图层向下补偿同一距离。
  const wheelY = 507*f;
  const hand = (x,ratio) => ({x:(x*f-left)/scale,y:(wheelY-top)/scale,scale:f*ratio/scale});
  const hands = ratio => follow ? {left:hand(250,ratio),right:hand(750,ratio)} : null;
  return {
    pageWidth,pageHeight,headHeight,width,height,left,top,scale,opacity,menuTop:top,
    hands:hands(1),singleHands:hands(singleRatio),
    headMeters: pageWidth*unit/scale, handMeters: pageWidth/2*handUnit/f,
    headOffset: [dx,dy-(headHeight/2-top-60*scale)*unit/scale],
    handOffset: [0,(wheelY-(headHeight+pageHeight)/2)*handUnit/f]
  };
}

// 清单的固定裁片只用于首帧、重连、画布不足和菜单的平面回退。
// 头显在左侧，左右手在右侧上下排列。三块均保留原物理尺寸和锚点。
const HEAD_WIDTH = 462, HEAD_HEIGHT = 792;
export const HEAD_PIXEL = .672 / HEAD_WIDTH;
export const HAND_PIXEL = .2184 / 336;
export function hudPlacement(config = {}) {
  const {follow,unit,handUnit,singleRatio,dx,dy,opacity,menuHeight} = metrics(config);
  const scale = unit/HEAD_PIXEL;
  const width = 800*scale, height = 716*scale;
  const left = HEAD_WIDTH/2 + dx/HEAD_PIXEL - width/2;
  const top = HEAD_HEIGHT/2 - dy/HEAD_PIXEL - 60*scale;
  // 原生头片在视线下 6 厘米，补偿它的固定偏移。快捷设置不跟随键盘的位置调节。
  const menuLeft = HEAD_WIDTH/2 - width/2;
  const menuTop = HEAD_HEIGHT/2 - (.06+menuHeight)/HEAD_PIXEL - height/2;
  const hand = (y,ratio) => ({
    x:(730-left)/scale,y:(y-top)/scale,scale:handUnit*ratio/HAND_PIXEL/scale
  });
  const hands = ratio => follow ? {left:hand(198,ratio),right:hand(602,ratio)} : null;
  return {
    width,height,left,top,scale,menuTop,menuLeft,menuHeight,opacity,
    pageWidth:1000,pageHeight:800,headWidth:HEAD_WIDTH,headHeight:HEAD_HEIGHT,
    hands:hands(1),singleHands:hands(singleRatio)
  };
}
