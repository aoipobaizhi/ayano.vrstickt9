// Exercise local FoxPanel code with a fake clock and an in-memory output sink. No live relay.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import path from 'node:path';
import {createInput} from '../ayano.vrstickt9/input.js';

const app = process.argv[2] || process.env.FOXPANEL_APP;
if (!app) throw new Error('请通过参数或 FOXPANEL_APP 指定 FoxPanel 的 resources/app 目录。');
const src=readFileSync(path.join(app,'dist/components/yanuo.ime/main.js'),'utf8');
function extract(start,end) {
  const i=src.indexOf(start), j=src.indexOf(end,i+1);
  assert.ok(i>=0 && j>i,'Unrecognized FoxPanel source: '+start);
  return src.slice(i,j);
}
const outbox=extract('var TYPING_OFF_MS =','// components/ime/src/sogou.ts');
const keyboard=extract('  async clean() {','  // ---------- 页面操作');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
for (const when of ['before preview','after preview','after editing preview']) {
  const events=[];
  let timer, sent;
  const {Outbox,Keyboard}=runInNewContext(outbox+'\nclass Keyboard {\n'+keyboard+'\n}\n({Outbox,Keyboard})',{
    setTimeout(fn,ms){assert.equal(ms,1500);return timer=fn;},
    clearTimeout(id){if(timer===id)timer=null;},
    clearInterval(){}
  });
  const settings={autoSend:true,pinMessage:false};
  const buf={text:'测试',clear(){this.text='';}};
  const deps={settings:()=>settings,text:()=>buf.text,hasLive:()=>true,
    translate:async s=>s,output:(entry,live)=>events.push([entry.text,live])};
  const kb=Object.assign(new Keyboard(),{buf,deps,outbox:new Outbox(deps),
    active:{commit(){},discard(){}},changed(){this.outbox.textChanged();}});
  const flow=createInput({splitGrips:true,instantSend:false,sendMs:400,swapSticks:true,
    draw(){},act(a){assert.equal(a.kind,'send');sent=kb.send();}});
  const sync=()=>flow.update({status:'ready',pack:{layoutName:'t9-keys'},text:buf.text,composition:'',candidates:[],settings});
  const grip=(down,t)=>flow.signal({kind:'key',hand:'right',key:'grip',down},t);
  kb.changed();sync();
  if(when!=='before preview') {
    timer();await flush();
    assert.deepEqual(events,[['测试',true]]);
    assert.equal(buf.text,'测试');
    if(when==='after editing preview'){buf.text+='完成';kb.changed();sync();}
  }
  const draft=buf.text;
  flow.left(0,0,0);flow.right(0,0,0);
  grip(true,1);flow.tick(401);
  assert.equal(sent,undefined);
  grip(false,420);assert.ok(sent);await sent;await flush();
  assert.equal(buf.text,'');assert.equal(timer,null);
  assert.deepEqual(events.filter(([,live])=>!live),[[draft,false]]);
  assert.equal(settings.autoSend,true);
  flow.dispose();
  console.log('PASS',when,JSON.stringify(events),'draft cleared, preview setting preserved');
}
