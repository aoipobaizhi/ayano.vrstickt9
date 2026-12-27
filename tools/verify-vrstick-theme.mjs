// Verify both directions using the local FoxPanel Vue runtime. No live IPC or user preferences.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
const app = process.argv[2] || process.env.FOXPANEL_APP;
if (!app) throw new Error('请通过参数或 FOXPANEL_APP 指定 FoxPanel 的 resources/app 目录。');
const source=readFileSync(path.join(app,'dist/host/lib/vue.js'),'utf8');
const moduleURL=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const vueURL=moduleURL(source);
const {ref, reactive, nextTick}=await import(vueURL);
const stub=moduleURL(`
  export function mountHud(stage) {
    return {render(vm){stage.rendered=vm;},dispose(){}};
  }
  export function mountBubbleSheet(root) {
    return {theme(value){root.bubble=value;},dispose(){}};
  }`);
const hooks=registerHooks({resolve(specifier,ctx,next) {
  if (specifier==='vue') return {url:vueURL, shortCircuit:true};
  if (specifier.startsWith('./hud.js?')) return {url:stub,shortCircuit:true};
  return next(specifier,ctx);
}});
globalThis.requestAnimationFrame=fn=>setTimeout(fn,0);
globalThis.cancelAnimationFrame=clearTimeout;
const {default:panel}=await import('../ayano.vrstickt9/panel.js');
const {default:canvas}=await import('../ayano.vrstickt9/canvas.js');
hooks.deregister();
const listeners=new Map(),writes=[];
const client=()=> {
  const token={};
  return {
    on(ch,fn) {
      if(!listeners.has(ch)) listeners.set(ch,new Map());
      listeners.get(ch).set(token,fn);
      return ()=>listeners.get(ch).delete(token);
    },
    send(ch,value) {
      for (const [to,fn] of listeners.get(ch)??[]) if(to!==token)fn(value);
    }
  };
};
const main=client();
let mirrored=null;
main.on('ayano.vrstickt9/theme',v=>mirrored=v);
const look=reactive({dark:true});
const control={
  visible:true,preview:false,onSignal(){return ()=>{};},
  get dark(){return look.dark;},
  setDark(dark){writes.push(dark);look.dark=dark;}
};
// 用输入模块生成完整的面板和快捷设置状态，校验与真实手柄相同的消息格式。
const {createInput}=await import('../ayano.vrstickt9/input.js');
let hud;
const flow=createInput({draw:model=>{hud=model;},act(){assert.fail('unexpected keyboard action');}});
flow.update({status:'ready',pack:{layoutName:'t9-keys'},text:''});
flow.signal({kind:'key',hand:'right',key:'high',down:true},1);
flow.tick(601);
flow.signal({kind:'key',hand:'right',key:'high',down:false},602);
flow.point(2);
assert.equal(hud.quick.index,2);
flow.dispose();
const state=ref({active:true,compactVisible:false,hud:{...hud,handMask:3,spatialHint:false,spatialMenu:false}});
function mount(entry) {
  const doc={createElement(){return {ownerDocument:doc,style:{},remove(){},append(el){this.stage=el;}};}};
  const root=doc.createElement();
  entry.apply({panel:control,state:{value:state},slot:{mount:fn=>fn(root)},bus:client(),
    effect(fn){root.stop=fn();}});
  return root;
}
const check=value=>{
  assert.equal(control.dark,value);
  assert.equal(mirrored,value);
  assert.equal(view.stage.rendered.dark,value);
  assert.equal(sheet.stage.bubble,value);
};
const view=mount(panel);
let sheet=mount(canvas);
check(true);
const tickets=[];
main.on('ayano.vrstickt9/menu-drawn',id=>tickets.push(id));
for (const ticket of [1,2,2]) main.send('ayano.vrstickt9/menu',{ticket,quick:{...hud.quick,index:0,close:true},dark:true,swapButtons:false});
await new Promise(resolve=>setTimeout(resolve,40));
assert.deepEqual(tickets,[2]);
assert.equal(sheet.stage.stage.rendered.quick.close,true);
assert.equal(sheet.stage.stage.rendered.dark,true);
assert.equal(sheet.stage.stage.rendered.text,undefined);
assert.deepEqual(writes,[]);
main.send('ayano.vrstickt9/set-theme',false);
await nextTick();check(false);
main.send('ayano.vrstickt9/set-theme',false);
await nextTick();check(false);
look.dark=true;
await nextTick();check(true);
assert.deepEqual(writes,[false]);
sheet.stop();
sheet=mount(canvas);
check(true);
control.visible=false;
main.send('ayano.vrstickt9/set-theme',false);
await nextTick();check(true);
control.visible=true;
look.dark=false;
await nextTick();check(false);
main.send('ayano.vrstickt9/set-theme',true);
await nextTick();check(true);
assert.deepEqual(writes,[false,true]);
sheet.stop();view.stop();
main.send('ayano.vrstickt9/set-theme',false);
assert.deepEqual(writes,[false,true]);
console.log('PASS native Vue theme bridge: initial dark, VR to keyboard, keyboard to VR, late bubble, no echo, inactive, unmount');

// Exercise both render targets with one controller session. Only the native page
// receives pad signals, including when the compact canvas is shown.
const {default:plugin}=await import('../ayano.vrstickt9/main.js');
const id=plugin.name, config={performanceMode:false,followHands:true};
const caller={where:'canvas',component:id};
const pack={id:'yanuo.lang-t9',layoutName:'t9-keys',schema:'t9_pinyin'};
let tick,stopInput,provider,receive,change,padChanged,watchKeyboard;
const nativeState=ref(null);
let latest=null;
const remote={
  get provider(){return provider?id:null;},
  get state(){return latest;},
  watch(fn){change=fn;return ()=>{change=null;};},
  async call(method,...args){return structuredClone(provider[method](caller,...args));},
  tell(method,...args){provider[method](caller,...args);}
};
const kb={state:{lang:pack.id,pack,packs:[pack],status:'ready',settings:{},text:'初始',candidates:[]},
  watch(fn){watchKeyboard=fn;},tell(){assert.fail('unexpected keyboard action');}};
const pads={state:{pad:id,connected:true},watch(fn){padChanged=fn;}};
const pages={};
const handle={setLayers(){},setActionSets(){},onFrame(fn){tick=fn;},onEvent(){},release(){},pulse(){}};
plugin.apply({id,config,xr:{acquire:()=>handle},bus:client(),
  canvas:{open(name,spec){
    const feed=pages[name]={...spec,state:'loading',requests:0,onState(fn){this.notify=fn;},
      repaint(){return ++this.requests;},close(){this.closed=true;}};
    return feed;
  }},
  relay:{use:name=>name==='keyboard'?kb:pads,serve(name,api){
    assert.equal(name,'vrstickt9-hud');
    provider=api;
    return {publish(msg){latest=msg;change?.();},close(){provider=null;latest=null;change?.();}};
  }},
  effect(fn){stopInput=fn();},state:{set(s){nativeState.value=s;}}
});
function mountBody(native){
  const doc={createElement(){return {ownerDocument:doc,style:{},remove(){},append(el){this.stage=el;}};}};
  const root=doc.createElement();
  panel.apply({id,config,bus:client(),effect(fn){root.stop=fn();},slot:{mount:fn=>fn(root)},
    ...(native ? {panel:{...control,onSignal(fn){receive=fn;return ()=>{receive=null;};}},state:{value:nativeState}}
      : {relay:{use:name=>{assert.equal(name,'vrstickt9-hud');return remote;}}})});
  return root;
}
const native=mountBody(true),full=mountBody(false);
assert.equal(native.stage.style.width,'1000px');
assert.equal(full.stage.style.width,'100vw');
assert.equal(full.stage.style.height,'100vh');
assert.ok(!native.stage.hidden && full.stage.hidden);
const ready=pages['panel.js'];
ready.notify('ready');
await new Promise(resolve=>setTimeout(resolve,30));
assert.equal(ready.requests,1);
assert.equal(full.stage.rendered.text,'初始');
const pose={valid:true,mat:[1,0,0,0,0,1,0,0,0,0,1,0]};
const head={width:1000,height:800,repaint:1,shown:false};
const frame={session:'tracking',controllers:{left:{},right:{}},poses:{standing:{head:pose,left:pose,right:pose}},
  layers:{'t9-head':head,'t9-left':{shown:true},'t9-right':{shown:true}},
  actions:{'/actions/vrstick/in/LeftStick':{left:{bound:true,x:0,y:0}}}};
tick(frame); await nextTick();
assert.equal(native.stage.hidden,false);
head.shown=true;
tick(frame); await nextTick();
assert.equal(native.stage.hidden,true);
assert.equal(typeof receive,'function');
for(const text of ['新','新的','新的内容']){kb.state={...kb.state,text};watchKeyboard();}
await new Promise(resolve=>setImmediate(resolve));
assert.equal(full.stage.rendered.text,'新的内容');
assert.equal(ready.requests,1);
assert.equal(JSON.stringify(latest).includes('新的内容'),false);
ready.notify('failed');
tick(frame);await nextTick();
assert.equal(native.stage.hidden,false);
assert.equal(native.stage.rendered.text,'新的内容');
assert.ok(ready.closed && !pages['canvas.js'].closed);
pads.state.pad=null; padChanged();await nextTick();
assert.equal(native.stage.hidden,true);
assert.ok(pages['canvas.js'].closed);
stopInput();full.stop();native.stop();
assert.equal(receive,null);
assert.equal(change,null);
console.log('PASS native panel → 1000 × 800 canvas → fallback, latest draft, pad signal, cleanup');
