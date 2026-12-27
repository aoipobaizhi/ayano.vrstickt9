import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDepth} from '../ayano.vrstickt9/depth.js';
import {hudPlacement,compactLayout,HEAD_PIXEL,HAND_PIXEL} from '../ayano.vrstickt9/layout.js';

const manifest = JSON.parse(readFileSync(new URL('../ayano.vrstickt9/component.json',import.meta.url)));
const caller = {component:manifest.id,where:'canvas'};
const pose = x => ({valid:true,mat:[1,0,0,x,0,1,0,1.6,0,0,1,0]});
function fixture(config) {
  const opened = {}, service = {}, packets = [], layers = [], messages = [];
  const ctx = {
    id:manifest.id,
    bus:{send:(...v) => messages.push(v)},
    relay:{serve(name,api) {
      assert.ok(manifest.provides[name] && manifest.requires[name].optional);
      Object.assign(service,api);
      return {publish:v=>packets.push(v),close:()=>service.closed=true};
    }},
    canvas:{open(name,spec) {
      const page = opened[name] = {spec:{...spec},requests:0,closed:0};
      return {state:'loading',onState:fn=>page.notify=fn,repaint:()=>++page.requests,close:()=>++page.closed,
        setFrameRate(fps){page.spec.fps=Math.min(spec.fps,fps);},
        resize(width,height){Object.assign(page.spec,{width,height});}
      };
    }}
  };
  const depth = createDepth(ctx,{setLayers:v=>layers.push(v)},config);
  const poses = {head:pose(0),left:pose(-.3),right:pose(.3)};
  const head = {...opened['panel.js'].spec,repaint:1,shown:false};
  const menu = {...opened['canvas.js'].spec,repaint:1,shown:false};
  const frame = {session:'tracking',controllers:{left:{},right:{}},poses:{standing:poses},
    layers:{'t9-head':head,'symbol-layer':menu,'t9-left':{shown:true},'t9-right':{shown:true}}};
  const vm = {text:'仅本组件可见',swapSticks:true,candidateBar:false};
  const step = () => depth.frame(frame,vm,100);
  const layer = key => layers.at(-1).find(l=>l.key===key);
  return {opened,service,packets,messages,layers,depth,poses,head,menu,frame,vm,step,layer};
}

test('普通模式默认 1000 × 800、60 FPS，性能模式同时缩小输入和快捷设置画布',()=>{
  const option = manifest.config.list[0].dict.performanceMode;
  assert.equal(option.type,'boolean');
  assert.equal(option.meta.default,false);
  assert.deepEqual([manifest.panel.width,manifest.panel.height,manifest.panel.fps],[1000,800,60]);
  for (const config of [{},{performanceMode:false},{performanceMode:true}]) {
    const {depth,opened} = fixture(config);
    assert.deepEqual(Object.keys(opened),['panel.js','canvas.js']);
    assert.deepEqual(opened['panel.js'].spec,config.performanceMode ?
      {width:800,height:640,scale:1,fps:45} : {width:1000,height:800,scale:1,fps:60});
    assert.deepEqual(opened['canvas.js'].spec,config.performanceMode ?
      {width:750,height:537,scale:1,fps:45} : {width:1000,height:716,scale:1,fps:60});
    depth.dispose();
  }
});

test('普通、性能和原生面板的米制位置、轮盘和按键提示大小一致',()=>{
  for (const size of [95,135,170]) for (const offsetCm of [-6,0,6]) for (const heightCm of [-20,-6,8])
  for (const followHands of [false,true]) for(const performanceMode of [false,true]) {
    const config = {size,offsetCm,heightCm,followHands,performanceMode};
    const a = hudPlacement(config), b = compactLayout(config);
    const near = (x,y) => assert.ok(Math.abs(x-y)<1e-8);
    const px = b.headMeters/b.pageWidth;
    near(a.scale*HEAD_PIXEL,b.scale*px);
    near((a.left + a.width/2 - a.headWidth/2)*HEAD_PIXEL,b.headOffset[0]);
    near((a.headHeight/2-a.top)*HEAD_PIXEL,b.headOffset[1]+(b.headHeight/2-b.top)*px);
    if (!followHands) continue;
    const handPixel=b.handMeters/(b.pageWidth/2);
    for (const k of ['hands','singleHands']) {
      near(a[k].left.scale*a.scale*HAND_PIXEL,b[k].left.scale*b.scale*handPixel);
      near(b.handOffset[1]+((b.pageHeight+b.headHeight)/2-b.top-b[k].left.y*b.scale)*handPixel,0);
    }
  }
});

test('关闭性能模式后两个画布均为 60 FPS，收到绘制和纹理回执后才接管',()=>{
  const {depth,opened,packets,vm,service,step,head,layer,layers,poses,messages} = fixture({performanceMode:false,followHands:true});
  const page = opened['panel.js'];
  assert.deepEqual(page.spec,{width:1000,height:800,scale:1,fps:60});
  assert.equal(opened['canvas.js'].spec.fps,60);
  depth.update(vm);
  page.notify('ready');
  const {ticket} = packets.at(-1);
  assert.deepEqual(Object.keys(packets[0]),['ticket','revision']);
  assert.equal(service.read({...caller,component:'other'},ticket),null);
  assert.equal(service.read({...caller,where:'process'},ticket),null);
  assert.equal(service.read(caller,ticket-1),null);
  assert.equal(service.read(caller,ticket).text,vm.text);
  service.drawn(caller,ticket-1);
  step();
  assert.equal(page.requests,0);
  assert.equal(layer('t9-head').shown,false);
  service.drawn(caller,ticket);
  head.repaint = 0;
  step();
  assert.equal(layer('t9-head').shown,false);
  head.repaint = 1;
  step();
  assert.equal(depth.compactVisible,false);
  head.shown = true;
  step();
  assert.equal(depth.compactVisible,true);
  assert.deepEqual(layer('t9-head').bounds,[0,0,1,.4]);
  assert.deepEqual(layer('t9-left').bounds,[0,.4,.5,1]);
  assert.deepEqual(layer('t9-right').bounds,[.5,.4,1,1]);
  const unit = 135*11/1440*.0005;
  assert.ok(Math.abs(layer('t9-left').meters-500*unit*.715)<1e-9);
  assert.ok(Math.abs(layer('t9-head').meters-1000*unit/.96)<1e-9);
  const handX = () => {
    const m=layer('t9-right').place.mat;
    return m[3]+m[1]*53*unit*.715;
  };
  assert.ok(Math.abs(handX()-.3)<1e-9);
  const count = layers.length;
  step();
  assert.equal(layers.length,count);
  poses.right.mat[3] = -.45;
  step();
  assert.ok(Math.abs(handX()+.45)<1e-9);
  vm.candidateBar = true;
  step();
  assert.equal(layer('t9-left'),undefined);
  assert.equal(layer('t9-right').shown,true);
  assert.equal(JSON.stringify([packets,messages]).includes(vm.text),false);
  depth.dispose();
  assert.deepEqual(layers.at(-1),[]);
  assert.equal(page.closed,1);
  assert.equal(service.closed,true);
  assert.equal(service.read(caller,ticket),null);
});

test('菜单保持打开并保留选中行，切换两档时旧帧可过渡，动态画布不重建',()=>{
  const {depth,opened,packets,vm,service,step,head,layer,menu,messages} = fixture({performanceMode:true,followHands:true});
  const page = opened['panel.js'], sheet = opened['canvas.js'];
  page.notify('ready'); sheet.notify('ready');
  vm.quick={index:5,performanceMode:true};
  depth.update(vm);
  service.drawn(caller,packets.at(-1).ticket);
  step();
  const ticket=messages.at(-1)[1].ticket;
  depth.menuDrawn(ticket);
  menu.repaint=2;
  step(); menu.shown=true; step(); head.shown=true; step();
  assert.equal(depth.compactVisible,true);
  const center=layer('symbol-layer').place.mat;
  for(const enabled of [false,true,false]){
    assert.equal(depth.setPerformanceMode(enabled),true);
    vm.quick={index:5,performanceMode:enabled};depth.update(vm);
    assert.equal(step(),true,'旧尺寸的有效帧应留在屏幕上');
    assert.equal(depth.compactVisible,true);
    assert.equal(messages.at(-1)[1].ticket,ticket);
    assert.equal(messages.at(-1)[1].quick.performanceMode,enabled);
    assert.equal(messages.at(-1)[1].quick.index,5);
    assert.equal(page.spec.fps,enabled?45:60);
    assert.equal(sheet.spec.fps,enabled?45:60);
    assert.equal(page.spec.width,enabled?800:1000);
    assert.equal(sheet.spec.width,enabled?750:1000);
    Object.assign(menu,sheet.spec,{repaint:sheet.requests});
    Object.assign(head,page.spec,{repaint:page.requests});
    assert.equal(step(),true);
    assert.equal(depth.compactVisible,true);
    assert.deepEqual(layer('symbol-layer').place.mat,center);
    assert.equal(page.closed+sheet.closed,0);
  }
  depth.dispose();
});

for (const performanceMode of [false,true]) test('快捷设置、重连、回退和关闭，性能模式 '+performanceMode,()=>{
  const {depth,opened,packets,vm,service,step,head,layer,layers,menu,messages} = fixture({performanceMode});
  const page = opened['panel.js'];
  page.notify('ready');
  opened['canvas.js'].notify('ready');
  depth.update(vm);
  service.drawn(caller,packets.at(-1).ticket);
  step(); head.shown = true; step();
  vm.quick = {index:1};
  step();
  depth.menuDrawn(messages.at(-1)[1].ticket);
  menu.repaint = 2;
  step(); menu.shown = true;
  assert.equal(step(),true);
  assert.ok(layer('symbol-layer').sort>layer('t9-head').sort);
  step(); // 输入层在空间菜单完成接管后重新获得 shown 回执
  assert.equal(depth.compactVisible,true);
  head.width=0;
  step();
  assert.equal(page.requests,2);
  assert.equal(depth.compactVisible,false);
  head.width=page.spec.width; head.repaint=2;
  step(); step();
  assert.equal(depth.compactVisible,true);
  page.notify('gone');
  assert.equal(depth.compactVisible,false);
  assert.equal(layer('t9-head'),undefined);
  assert.equal(step(),true);
  assert.equal(layer('symbol-layer').shown,true);
  depth.dispose();
  assert.deepEqual(layers.at(-1),[]);
  assert.equal(page.closed,1);
  assert.equal(opened['canvas.js'].closed,1);
});
