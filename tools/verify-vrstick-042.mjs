// Run against the 0.4.2 release source, a T9 ZIP and the matching resources/app.
// This uses the real package reader, page feeds and Vue reactivity. No live IPC or device access.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,mkdtempDisposableSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {registerHooks} from 'node:module';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const [src,archive,app=process.env.FOXPANEL_APP] = process.argv.slice(2);
assert.ok(src && archive && app, '需要 FoxPanel 0.4.2 源码、兼容版 ZIP和 resources/app 三个目录');
const local = (root,file) => pathToFileURL(resolve(root,file)).href;
const read = (root,file) => readFileSync(join(root,file),'utf8');
const version = JSON.parse(read(src,'package.json')).version;
assert.match(version,/^0\.4\.2(?:-beta\.1)?$/);
assert.equal(JSON.parse(read(app,'package.json')).version,version);
const {loadPackage,missingFiles} = await import(local(src,'src/main/components/package.ts'));
const {defaultConfig} = await import(local(src,'src/shared/manifest.ts'));
const {pagesPart} = await import(local(src,'src/component-host/pages.ts'));
const {ZipComponents} = await import(local(src,'src/main/components/zip.ts'));
const {Active} = await import(local(src,'src/main/components/active.ts'));
const {readComponents} = await import(local(src,'src/main/components/settings.ts'));
using temp = mkdtempDisposableSync(join(tmpdir(),'T9-042-'));
const installer = new ZipComponents(temp.path,{packOf:()=>undefined});
const preview = installer.stage(resolve(archive));
assert.ok(preview.ok,preview.error);
assert.equal(preview.replaces,null);
assert.equal(installer.stagedId,'ayano.vrstickt9');
const dir=join(temp.path,installer.install().id);
const pack = loadPackage(dir,false);
assert.equal(pack.ok,true,pack.errors?.join('\n'));
const {manifest} = pack.items[0], {id} = manifest;
assert.equal(id,'ayano.vrstickt9');
assert.deepEqual(missingFiles(manifest,dir),[]);
assert.deepEqual(manifest.provides,['vrstickt9-hud']);
assert.equal(manifest.panel.pieces.length,3);
const config = defaultConfig(manifest.settings);
const original = JSON.parse(read(join(import.meta.dirname,'../ayano.vrstickt9'),'component.json'));
const dict = Object.assign({},...original.config.list.map(s=>s.dict));
assert.deepEqual(config,Object.fromEntries(Object.entries(dict).map(([key,d])=>[key,d.meta.default])));
const builtin = join(app,'dist/components');
const packages = readdirSync(builtin,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>{
  const part=loadPackage(join(builtin,e.name),false);
  assert.ok(part.ok,e.name+': '+part.errors?.join(','));
  return part.items[0];
});
const active=new Active([...packages,...pack.items],readComponents({},builtin));
assert.ok(active.has(id));
assert.equal(active.servingId('vrstickt9-hud'),id);
for(const service of ['keyboard','t9-keys','panels']) assert.ok(active.servingId(service),service);
console.log('PASS',version,'ZIP install, services, package, entries, three pieces and',manifest.settings.length,'settings');

const js = code => 'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
const vue = js(read(app,'dist/host/lib/vue.js'));
const {reactive,ref,nextTick} = await import(vue);
const fakeHud = js('export function mountHud(){return {render(){}, dispose(){}}}');
const hooks = registerHooks({resolve(key,ctx,next) {
  if (key==='vue') return {shortCircuit:true,url:vue};
  if (key.startsWith('./hud.js?')) return {shortCircuit:true,url:fakeHud};
  return next(key,ctx);
}});
const {default:panel} = await import(local(dir,manifest.panel.page));
const {default:main} = await import(local(dir,manifest.main));
hooks.deregister();
const messages=[], signals=new Map(), writes=[];
const pages=pagesPart({post:m=>messages.push(m),guard:(_id,_label,fn)=>fn(),logError:assert.fail});
const canvas=pages.canvasFor(id,{hold:()=>({forget(){}})});
const bus={
  on(ch,fn){signals.set(ch,fn);return ()=>signals.delete(ch);},
  send(ch,arg){signals.get(ch)?.(arg);}
};
let now=0,frame,signal,notify,update,provider,ticket,stopPanel,stopMain;
let acquired=0,released=0,menuTicket;
bus.on(id+'/menu',data=>{menuTicket=data.ticket;});
Object.defineProperty(performance,'now',{value:()=>now});
const state=ref(null);
const host=reactive({visible:true,preview:false,dark:false,onSignal(fn){signal=fn;return ()=>{signal=null;};}});
const doc={createElement:()=>({ownerDocument:doc,append(){},style:{},remove(){}})};
const pads={state:{connected:true},watch(fn){notify=fn;}};
const lang={id:'yanuo.lang-t9',layoutName:'t9-keys',schema:'t9_pinyin'};
const kb={state:{ready:false,lang:lang.id,pack:lang,packs:[lang],text:'测试',caret:2,candidates:[],settings:{}},
  watch(fn){update=fn;},tell(){assert.fail('unexpected edit during settings');}};
const cpu={id,config,bus,canvas,relay:{use:k=>k==='keyboard'?kb:pads,
  serve(_name,api){provider=api;return {publish:s=>ticket=s.ticket,close(){}};}},
  storage:{set:(k,v)=>writes.push([k,v.enabled])},state:{set:s=>{state.value=s;}},
  effect:fn=>{stopMain=fn();},xr:{acquire(){acquired++;return {onFrame:fn=>frame=fn,onEvent(){},setLayers(){},
    setActionSets(){},pulse(){},release(){released++;}};}}};
const mount=()=>panel.apply({id,config,bus,panel:host,state:{value:state},
  slot:{mount:f=>f(doc.createElement())},effect:fn=>{stopPanel=fn();}});

// A desktop preview must never acquire the controllers.
host.preview=true;
mount();
main.apply(cpu);
assert.equal(acquired,0);
stopPanel();
host.preview=false;
mount();
assert.equal(acquired,1);
assert.equal(state.value.hud.ready,false);
kb.state.ready=true;
update();
const commands=t=>messages.filter(m=>m.t===t);
assert.deepEqual(commands('pnCanvas').map(m=>m.entry),['panel.js','canvas.js']);
for(const {entry} of commands('pnCanvas')) pages.receive({t:'pnState',id:id+'/'+entry,component:id,state:'ready'});
provider.drawn({where:'canvas',component:id},ticket);
assert.deepEqual(commands('pnPaint').filter(m=>m.id.endsWith('/panel.js')).map(m=>m.on),[false,true]);
const pose={valid:true,mat:[1,0,0,0,0,1,0,0,0,0,1,0]};
const head={width:1000,height:800,shown:true},menu={width:1000,height:716,shown:true};
const stick={x:0,y:0,bound:true};
const step=(y=0,dt=25)=>{
  now+=dt;stick.y=y;
  frame({session:'tracking',dashboard:false,controllers:{left:{},right:{}},
    actions:{'/actions/vrstick/in/LeftStick':{left:stick},'/actions/vrstick/in/RightStick':{right:{bound:true,x:0,y:0}}},
    poses:{standing:{head:pose,left:pose,right:pose}},
    layers:{'t9-head':head,'symbol-layer':menu,'t9-left':{shown:true},'t9-right':{shown:true}}});
};
const key=(key,down)=>signal({hand:'right',kind:'key',key,down});
step(); step(); await nextTick();
assert.equal(state.value.hud.ready,true);
assert.equal(state.value.compactVisible,true);
assert.equal(state.value.hud.handMask,3);
key('high',true);
for(let i=0;i<7;i++) step(0,100);
key('high',false);step();
assert.ok(menuTicket);
bus.send(id+'/menu-drawn',menuTicket);
step();step();
assert.equal(state.value.hud.spatialMenu,true);
for(let i=1;i<=5;i++){step(-1);step();assert.equal(state.value.hud.quick.index,i);}
for(const enabled of [true,false]){
  key('low',true);key('low',false);step();
  assert.equal(state.value.hud.quick.performanceMode,enabled);
  const sizes=commands('pnResize').slice(-2).map(m=>[m.width,m.height]);
  assert.deepEqual(sizes,enabled?[[800,640],[750,537]]:[[1000,800],[1000,716]]);
  assert.deepEqual(commands('pnFps').slice(-2).map(m=>m.fps),enabled?[45,45]:[60,60]);
  assert.equal(state.value.hud.text,'测试');
  [head.width,head.height]=sizes[0];
  [menu.width,menu.height]=sizes[1];
  step();step();
  assert.equal(state.value.hud.spatialMenu,true);
  assert.equal(state.value.compactVisible,true);
}
assert.deepEqual(writes,[['performanceMode',true],['performanceMode',false]]);
assert.equal(commands('pnCanvas').length,2);
key('high',true);key('high',false);step();
assert.equal(state.value.hud.quick,null);
host.visible=false;await nextTick();
assert.equal(state.value.active,false);
assert.equal(released,1);
assert.equal(commands('pnClose').length,2);
host.visible=true;await nextTick();
assert.equal(acquired,2);
pads.state.connected=false;notify();
assert.equal(released,2);
pads.state.connected=true;notify();
assert.equal(acquired,3);
stopPanel();assert.equal(released,3);
pads.state.pad=null;
mount();
assert.equal(acquired,3,'a host with an explicit pad selection always wins');
stopPanel();
stopMain();
console.log('PASS native visibility, ready, hands, six settings, 60/45 FPS, hide, disconnect and unload');
