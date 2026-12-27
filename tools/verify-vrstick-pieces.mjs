// Run the installed panel parser and SteamVR PadView with in-memory layers only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';

const app = process.argv[2] || process.env.FOXPANEL_APP;
if (!app) throw new Error('请通过参数或 FOXPANEL_APP 指定 FoxPanel 的 resources/app 目录。');
const read = file => readFileSync(file, 'utf8');
const main = read(path.join(app, 'dist/main.js'));
const vr = read(path.join(app, 'dist/components/yanuo.steamvr/main.js'));
// 0.4.2 在 faults.ts 内记录错误时间，0.5.0 另用共享的 FaultWindow。
const faultsStart = vr.includes('// src/shared/fault-window.ts')
  ? '// src/shared/fault-window.ts' : '// components/steamvr/src/faults.ts';
const {id,panel} = JSON.parse(read(new URL('../ayano.vrstickt9/component.json', import.meta.url)));
function section(source,start,end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end,from);
  assert.ok(from >= 0 && to > from, '不支持此版 FoxPanel 的代码段 ' + start);
  return source.slice(from,to);
}

const pose = (x,y,z,angle=0) => {
  const c = Math.cos(angle), s = Math.sin(angle);
  return {pose:[c,-s,0,x, s,c,0,y, 0,0,1,z]};
};
const mounts = {head:pose(0,1.6,0),left:pose(-.25,1.25,-.52),right:pose(.25,1.23,-.58)};
// Cross the hands one at a time, roll both wrists, then move only the headset.
const left = pose(.1,1.36,-.4,1), right = pose(-.2,1.2,-.48,-1.3);
const frames = [mounts, {...mounts,left}, {...mounts,left,right}, {head:pose(.08,1.7,.05),left,right}];
const result = runInNewContext(`
  ${section(main,'var PANEL_ANCHORS =','var isFiniteNumber =')}
  ${section(main,'var PANEL_PIECES_MAX =','var FIELDS =')}
  ${section(main,'function isInnerPath(','function parseManifest(')}
  ${section(vr,'// src/shared/xr-mat.ts','var relativeTo =')}
  ${section(vr,faultsStart,'// components/steamvr/src/png.ts')}
  const {id,panel,frames} = JSON.parse(input);
  const errors = [];
  const info = {...parsePanel(panel,errors),id};
  if (errors.length) throw Error(errors.join('\\n'));
  const performance = {now:()=>0};
  const layers = new Map();
  const view = new PadView({
    open:()=>({onState(){},setPainting(){},close(){}}),
    log(message){throw Error(message);}
  });
  view.attach({layers:{
    space:'standing',
    put(item){layers.set(item.key,item);},
    patch(key,patch){layers.set(key,{...layers.get(key),...patch});},
    remove(key){layers.delete(key);}
  }});
  function step(mounts,on) {
    view.frame(info,on,0,mounts);
    return info.pieces.map((_,i)=>layers.get(pieceKey(id,i)));
  }
  const samples = frames.map(m=>step(m,true));
  const hidden = step(frames[0],false);
  view.detach();
  JSON.stringify({samples,hidden,remaining:layers.size});
`, {input:JSON.stringify({id,panel,frames})}, {timeout:1500,contextCodeGeneration:{strings:false,wasm:false}});
const {samples,hidden,remaining} = JSON.parse(result);
const {width,height,pieces} = panel;
assert.deepEqual(pieces.map(p=>p.anchor),['head','left','right']);
for (const [index,{anchor,rect:[x,y,w,h],at,meters}] of pieces.entries()) {
  for (const {rect:[a,b,c,d]} of pieces.slice(0,index))
    assert.ok(x+w<=a || a+c<=x || y+h<=b || b+d<=y, anchor + ' 裁片重叠');
  for (const [i,mount] of frames.entries()) {
    const layer = samples[i][index];
    assert.equal(layer.shown,true);
    assert.equal(layer.source.panel,id);
    assert.equal(layer.meters,meters);
    assert.deepEqual(layer.bounds,[x/width,y/height,(x+w)/width,(y+h)/height]);
    const m = layer.place.mat, device = mount[anchor].pose;
    const eye = [3,7,11].map(k=>mount.head.pose[k]-m[k]);
    for (const [j,r] of [0,4,8].entries()) {
      const expected = device[r+3] + at.reduce((v,offset,k)=>v+offset*device[r+k],0);
      assert.ok(Math.abs(m[r+3]-expected)<1e-9, anchor + ' 未跟随设备');
      assert.ok(Math.abs(m[r+2]-eye[j]/Math.hypot(...eye))<1e-9, anchor + ' 未面向头显');
    }
    assert.ok(m[5]>0 && Math.abs(m[4])<1e-9, anchor + ' 随手腕滚转');
  }
  assert.equal(hidden[index].shown,false);
}
assert.equal(remaining,0);
console.log('PASS FoxPanel parsePanel + SteamVR PadView · 三块独立裁片、交叉双手、转腕、头显移动、隐藏与释放（模拟姿态）');
