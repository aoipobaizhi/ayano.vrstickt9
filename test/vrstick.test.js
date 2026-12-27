import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import plugin from '../ayano.vrstickt9/main.js';
import { createInput } from '../ayano.vrstickt9/input.js';
import { hudPlacement } from '../ayano.vrstickt9/layout.js';

const dir = new URL('../ayano.vrstickt9/', import.meta.url);
const json = name => JSON.parse(readFileSync(new URL(name,dir),'utf8'));
const t9 = {id:'yanuo.lang-t9',layoutName:'t9-keys',schema:'t9_pinyin'};
const base = {text:'',composition:'',status:'ready',pack:t9,lang:t9.id,packs:[t9],candidates:[],settings:{}};
const words = (...list) => list.map((text,i)=>({index:10+i*2,text}));
function mock(kb={},slice=async()=>({items:[],next:null})) {
  const actions=[];
  let vm;
  const flow=createInput({draw:state=>{vm=state;},act:a=>actions.push(a),slice});
  flow.update({...base,...kb});
  flow.left(0,0,0);
  return {flow,actions,view:()=>vm,
    pad:(hand,key,down,t)=>flow.signal({kind:'key',hand,key,down},t),
    tilt:slot=>flow.signal({kind:'tilt',slot})};
}

test('FoxPanel 授权字段、分片和 Quest 左轴声明齐全',async ()=>{
  const m=json('component.json');
  assert.equal(m.id,plugin.name);
  assert.equal(m.id,'ayano.vrstickt9');
  assert.equal(m.name['zh-Hans'],'Ayanoo九键输入法');
  assert.equal(m.name.en,'Ayanoo T9 IME');
  assert.match(m.version,/^\d+\.\d+\.\d+$/);
  for(const page of ['panel.js','canvas.js']) {
    assert.equal((await import(new URL(page,dir).href)).default.name, m.id, page);
  }
  for(const field of ['author','license','sdk']) assert.match(m[field],/\S/);
  assert.equal('window' in m, false);
  for(const name of [m.main,m.panel.page,m.icon]) assert.ok(statSync(new URL(name,dir)).isFile());
  const {panel}=m, layout=hudPlacement();
  assert.deepEqual([layout.pageWidth,layout.pageHeight],[panel.width,panel.height]);
  assert.deepEqual(panel.pieces[0].rect,[0,0,layout.headWidth,layout.headHeight]);
  assert.equal(panel.fps,60);
  assert.ok(panel.width*panel.height < 1440*2896*.57);
  const density=panel.pieces.slice(1).map(p=>p.rect[2]/p.meters);
  for(const px of density) assert.ok(Math.abs(px-336/.2184)<1e-6);
  assert.deepEqual(m.panel.pieces.map(p=>p.anchor),['head','left','right']);
  assert.ok(m.panel.width*m.panel.height<=4194304);
  const action=json('vr/actions.json').actions.find(a=>a.type==='vector2');
  const stick=json('vr/bindings_oculus_touch.json').bindings['/actions/vrstick'].sources[0];
  assert.equal(stick.path,'/user/hand/left/input/joystick');
  assert.equal(stick.inputs.position.output,action.name.toLowerCase());
});

test('功能开关集中在调整项前，握把模式只显示对应的发送设置', () => {
  const {list} = json('component.json').config;
  const options = Object.assign({}, ...list.map(s => s.dict));
  assert.ok(list.slice(0,2).every(s => Object.values(s.dict).every(o => o.type === 'boolean')));
  assert.ok(list.slice(2).every(s => Object.values(s.dict).every(o => o.type !== 'boolean')));
  assert.equal('fiveColor' in options, false);
  assert.equal(options.rightHoldSend.meta.default, false);
  const {min,max,step,default:ms} = options.rightHoldMs.meta;
  assert.deepEqual([min,max,step,ms], [300,2400,100,500]);
  const visible = state => ['rightHoldSend','instantSend','rightHoldMs','sendMs'].filter(name =>
    Object.entries(options[name].meta.visible).every(([k,v]) => state[k] === v));
  assert.deepEqual(visible({dualGripSend:false,rightHoldSend:false,instantSend:false}), ['rightHoldSend']);
  assert.deepEqual(visible({dualGripSend:false,rightHoldSend:true,instantSend:false}), ['rightHoldSend','rightHoldMs']);
  assert.deepEqual(visible({dualGripSend:true,rightHoldSend:true,instantSend:true}), ['instantSend']);
  assert.deepEqual(visible({dualGripSend:true,rightHoldSend:true,instantSend:false}), ['instantSend','sendMs']);
  for(const [name,upper] of [['modeMs',1200],['copyMs',1500]]) {
    const {type,meta:{role,min,max,step,default:ms,visible}} = options[name];
    assert.deepEqual([type,role,min,max,step,ms,visible], ['number','slider',350,upper,50,650,undefined]);
  }
  assert.deepEqual(options.customHighlight.meta.visible, {highlightColor:'custom'});
  assert.equal(options.highlightColor.meta.default,'auto');
  assert.deepEqual(options.highlightColor.list.map(item=>item.value),
    ['auto','#222827','#245EAC','#147463','#7851A1','#FF995C','custom']);
});

test('设置分组和开关名称正确，长按与振动、轻推范围不再显示说明',()=>{
  const {list}=json('component.json').config;
  const options=Object.assign({},...list.map(group=>group.dict));
  assert.equal(list[1].meta.description,'语音与发送');
  assert.equal(options.dualGripSend.meta.description,'双握把确认发送');
  assert.equal(options.rightHoldSend.meta.description,'握把长按发送');
  assert.equal(options.showKeyGuide.meta.description,'显示按键提示');
  assert.equal(options.showCandidateList.meta.hint,'单轮盘模式，此设置项无效。');
  assert.deepEqual(options.showCandidateList.meta.visible,{candidateBar:false});
  assert.equal(options.leftInnerPct.meta.description,'左摇杆死区（%）');
  assert.equal(options.rightInnerPct.meta.description,'右摇杆死区（%）');
  for (const key of [...Object.keys(list[2].dict),...Object.keys(list[4].dict),'size','offsetCm','opacity']) {
    assert.equal('hint' in options[key].meta,false,key);
  }
  assert.equal(options.heightCm.meta.hint,'开启「轮盘跟随手柄」后，输入框和候选框额外下移 3 厘米。');
});

test('两层自定义符号默认开启，每层从上方起按顺时针排列 8 个文本框',()=>{
  const {list}=json('component.json').config;
  assert.equal(list[0].dict.customSymbols.meta.default,true);
  const directions=['上','右上','右','右下','下','左下','左','左上'];
  const defaults=[[...'，。？！、…~：'],['"','_','(',')','>_<','^_^','.','——']];
  list.slice(-2).forEach(({dict},i)=>{
    assert.deepEqual(Object.keys(dict),directions.map((_,j)=>'symbol'+(i+1)+'Slot'+(j+1)));
    Object.values(dict).forEach(({type,meta},j)=>{
      assert.equal(type,'string');
      assert.equal(meta.default,defaults[i][j]);
      assert.equal(meta.description.replace(/[\s·]/g,''),(j+1)+directions[j]);
      assert.deepEqual(meta.visible,{customSymbols:true});
    });
  });
});

test('组件按方向读取两层自定义符号，关闭后恢复默认，保留已填内容',t=>{
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const config={symbol1Slot3:'……',symbol1Slot5:'',symbol2Slot8:'👩‍💻'};
  for(const customSymbols of [false,true,false]) {
    let frame,signal,hud,stop;
    config.customSymbols=customSymbols;
    const handle={onFrame(fn){frame=fn;},onEvent(){},setActionSets(){},pulse(){},release(){}};
    const kb={state:base,watch(){},tell(){assert.fail('切换符号层时不应写入文字');}};
    const panels={state:{pad:plugin.name},watch(){}};
    plugin.apply({
      id:plugin.name,config,xr:{acquire:()=>handle},relay:{use:n=>n==='keyboard'?kb:panels},
      bus:{on(_,fn){signal=fn;}},state:{set(s){hud=s.hud;}},effect(fn){stop=fn();}
    });
    const tick=()=>frame({session:'tracking',controllers:{left:{},right:{}},
      actions:{'/actions/vrstick/in/LeftStick':{left:{x:0,y:0,bound:true}}}});
    tick();
    assert.equal(hud.right[2],customSymbols?'……':'？');
    assert.equal(hud.right[4],'、');
    signal({kind:'tilt',slot:2});
    for(let i=0;i<7;i++) {now+=100;tick();}
    signal({kind:'tilt',slot:null});
    assert.equal(hud.auxMode,'symbols2');
    assert.equal(hud.right[7],customSymbols?'👩‍💻':'——');
    stop();
  }
  assert.equal(config.symbol1Slot3,'……');
  assert.equal(config.symbol2Slot8,'👩‍💻');
});

test('默认跟手，输入框位于视线上方 5 厘米，菜单位置不动，固定盘最大尺寸下四角仍完整', () => {
  const {panel, config} = json('component.json');
  const options = Object.assign({}, ...config.list.map(section => section.dict));
  const defaults = Object.fromEntries(Object.entries(options).map(([k,v]) => [k, v.meta.default]));
  assert.equal(defaults.swapSticks, true);
  assert.equal(defaults.followHands, true);
  assert.equal(defaults.swapButtons, false);
  assert.equal(defaults.candidateBar, false);
  assert.equal(defaults.showCandidateList, true);
  assert.equal(defaults.instantSend, true);
  assert.equal(defaults.dualGripSend, false);
  assert.equal(defaults.showKeyGuide, false);
  assert.equal(defaults.size, 140);
  assert.equal(defaults.heightCm, 8);
  for (const [name,lo,hi,value] of [
    ['leftInnerPct',18,40,20],['leftOuterPct',47,75,49],
    ['rightInnerPct',18,40,20],['rightOuterPct',47,75,70]
  ]) {
    const {role,min,max,step} = options[name].meta;
    assert.deepEqual([role,min,max,step,defaults[name]],['slider',lo,hi,1,value]);
  }
  const p = hudPlacement({...defaults,followHands:false});
  assert.equal(p.left + p.width/2, p.headWidth/2);
  const h = panel.pieces[0].rect[3];
  const follow = hudPlacement(defaults);
  assert.ok(follow.hands && !p.hands);
  const cm=p.headWidth/panel.pieces[0].meters/100;
  const centerCm = layout => (h/2 - layout.top - layout.height*60/716)/cm + panel.pieces[0].at[1]*100;
  assert.ok(Math.abs(centerCm(p) - 8) < 1e-6);
  assert.ok(Math.abs(centerCm(follow) - 5) < 1e-6);
  assert.equal(follow.menuTop, p.menuTop);
  assert.deepEqual(panel.pieces[0].at,[0,-.06,-.74]);
  assert.ok(Math.abs(panel.pieces[0].meters*p.width/p.headWidth - .55*1.40*800/1440) < 1e-6);
  assert.ok(Math.abs(p.width/p.height - 800/716) < 1e-6);
  const limits = ({meta}) => [meta.min,meta.max];
  for (const heightCm of limits(options.heightCm)) for (const offsetCm of limits(options.offsetCm)) {
    const {left,top,width,height,hands} = hudPlacement({size: options.size.meta.max, heightCm, offsetCm,followHands:false});
    assert.equal(hands,null);
    assert.ok(left >= 0 && top >= 0 && left+width <= p.headWidth && top+height <= h);
    assert.ok(Math.abs(left+width/2 - p.headWidth/2 - offsetCm*cm)<1e-6);
    assert.ok(Math.abs(h/2 - top - height*60/716 - (heightCm+6)*cm) < 1e-6);
  }
});

test('外圈按方向回中一次提交，快速越过内圈不会输入 5',()=>{
  const {actions,flow}=mock();
  for(const [i,code] of ['KeyA','KeyD','KeyM','KeyW','KeyT','KeyP','KeyG'].entries()) {
    const rad=i*Math.PI/4;
    flow.left(Math.sin(rad),Math.cos(rad),100);
    flow.left(.35*Math.sin(rad),.35*Math.cos(rad),115);
    assert.equal(actions.length,0);
    flow.left(0,0,139);
    flow.left(0,0,150);
    assert.deepEqual(actions.splice(0),[{kind:'key',code,shift:false}]);
  }
  flow.left(0,.32,200);flow.left(0,.32,320);flow.left(0,0,350);
  assert.equal(actions[0].code,'KeyJ');
});

test('精简显示保留长按和异常提示，提示到期后自动隐藏',()=>{
  const {flow,view,pad} = mock({text:'测试'});
  assert.equal(view().feedback, '');
  flow.left(1,0,10);
  assert.equal(view().feedback, '');
  flow.left(0,0,20);
  pad('left','grip',true,30);
  pad('right','grip',true,40);
  assert.match(view().feedback,/提前松开取消/);
  flow.tick(1300);
  assert.match(view().feedback,/松开两侧握把发送/);
  pad('right','high',true,1301);
  assert.match(view().feedback,/已取消/);
  pad('right','high',false,1351);
  flow.tick(3000);
  assert.equal(view().feedback, '');
  flow.binding(false);
  assert.match(view().feedback,/左摇杆未绑定/);
  flow.binding(true);
  flow.left(0,0,3100);
  flow.left(-.8,.8,3110);
  assert.match(view().feedback,/短拨切换到符号.*长按.*第二层/);
});

test('传统双轮拨动只改选，回中保留，右扳机按引擎下标确认，编码变动取消旧手势',()=>{
  const {tilt,flow,actions,view,pad}=mock({candidates:words('这些','谢谢')});
  assert.equal(view().rightIndex,0);
  tilt(1); tilt(0);
  assert.equal(view().selected,'这些');
  tilt(1);
  assert.equal(view().selected,'谢谢');
  assert.equal(actions.length,0);
  tilt(null);tilt(null);
  assert.equal(view().rightIndex,1);
  assert.deepEqual(actions,[]);
  pad('right','trigger',true);pad('right','trigger',false);
  assert.deepEqual(actions,[{kind:'select',index:12}]);
  tilt(1);
  flow.update({...base,candidates:words('写','些')});
  assert.equal(view().rightIndex,0);
  assert.equal(view().selected,'写');
  tilt(0);tilt(null);
  assert.equal(actions.length,1);
});

test('B 取消不删除正文，A 退格不连发，X/Y 编辑正文',()=>{
  const {pad,flow,actions}=mock({text:'你好'});
  flow.left(1,0,10);
  pad('right','high',true);pad('right','high',false);flow.left(0,0);
  pad('right','high',true);
  pad('right','high',false);
  assert.equal(actions.length,0);
  pad('right','low',true);pad('right','low',true);
  pad('left','low',true);pad('left','high',true);
  assert.deepEqual(actions.map(a=>a.code),['Backspace','ArrowLeft','ArrowRight']);
});

test('从左上进入符号与数字盘，数字 0、9 及左扳机返回',()=>{
  const {flow,pad,actions,view}=mock();
  flow.left(-.7,.7,10);flow.left(0,0,130);
  assert.equal(view().mode,'symbols');
  flow.left(0,1,150);flow.left(0,0,200);
  assert.equal(view().mode,'t9');
  flow.left(-.7,.7,300);flow.tick(960);
  assert.ok(view().layerHint);
  flow.left(0,0,980);
  assert.equal(view().mode,'symbols2');
  pad('right','trigger',true,990);pad('right','trigger',false,991);
  assert.equal(view().mode,'digits');
  pad('left','high',true,1000);pad('left','low',true,1010);
  pad('left','trigger',true,1020);
  assert.equal(view().mode,'digits');
  pad('left','trigger',false,1050);
  assert.deepEqual(actions.map(a=>a.text),['，','0','9']);
  assert.equal(view().mode,'t9');
});

test('候选按八个分页，延迟加载不会覆盖新一轮编码',async()=>{
  let finish;
  const kb={candidates:words(...'一二三四五六七八'),candidatesNext:12};
  const {flow,view,pad}=mock(kb,async from=>{assert.equal(from,12);return new Promise(r=>{finish=r;});});
  pad('left','high',true);
  flow.update({...base,candidates:words('新词')});
  finish({items:words('旧词'),next:null});
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(view().right,['新词']);
  const page=mock(kb,async()=>({items:words('九'),next:null}));
  page.pad('left','high',true);
  await new Promise(r=>setImmediate(r));
  assert.equal(page.view().page,2);
  assert.deepEqual(page.view().right,['九']);
});

test('双握需要持续按住并主动松开，提前松开、取消和断开都不发送',()=>{
  for (const scenario of ['early','cancel','lost','send']) {
    const {pad,flow,actions}=mock({text:'本地测试'});
    pad('left','grip',true,1);pad('right','grip',true,10);
    const t=scenario==='early'?900:1215;
    flow.tick(t);
    if(scenario==='cancel') pad('right','high',true,t);
    if(scenario==='lost') flow.suspend();
    assert.equal(actions.length,0);
    pad('right','grip',false,t+5);pad('left','grip',false,t+10);
    assert.deepEqual(actions,scenario==='send'?[{kind:'send'}]:[]);
  }
});

test('自动送出时允许输入，置顶时继续保护正文，不主动改宿主设置',()=>{
  for(const flag of ['autoSend','pinMessage']) {
    const {actions,pad,flow}=mock({settings:{[flag]:true}});
    flow.left(0,1);flow.left(0,0);pad('right','trigger',true);
    assert.deepEqual(actions,flag==='autoSend'
      ? [{kind:'key',code:'KeyA',shift:false},{kind:'text',text:' '}]
      : []);
  }
});

test('只在本面板被选中时采集 XR，摇杆未回中及追踪中断时不落字',()=>{
  const calls=[];
  let frame,signal,state,release=0,stop,changed;
  const kb={state:base,watch(){},tell:(...args)=>calls.push(args)};
  const panels={state:{pad:'yanuo.pad-input'},watch(fn){changed=fn;}};
  const handle={setActionSets(sets){assert.equal(sets[0].name,'/actions/vrstick');},onFrame(fn){frame=fn;},
    pulse(){},onEvent(){},release(){release++;}};
  plugin.apply({id:plugin.name,xr:{acquire:()=>handle},bus:{on(ch,fn){signal=fn;}},
    relay:{use:n=>n==='keyboard'?kb:panels},state:{set:s=>{state=s;}},effect:fn=>{stop=fn();}});
  assert.equal(frame,undefined);
  panels.state.pad=plugin.name; changed();
  const push=x=>frame({session:'tracking',controllers:{left:{},right:{}},actions:{'/actions/vrstick/in/LeftStick':{left:{x,y:0,bound:true}}}});
  push(1);push(0);push(1);
  frame({session:'off'});push(0);
  assert.equal(calls.length,0);
  push(1);push(0);
  assert.equal(calls[0][1].code,'KeyM');
  panels.state.pad=null;changed();
  push(1);push(0);
  signal({kind:'key',key:'low',hand:'right',down:true});
  assert.equal(state.active,false);
  assert.equal(calls.length,1);
  stop();assert.equal(release,1);
});
