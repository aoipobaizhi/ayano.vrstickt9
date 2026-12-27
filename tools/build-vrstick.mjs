// Self-contained local preview. No application bridge, device access or network.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { refreshVrstickImports } from './vrstick-imports.mjs';
const dir = new URL('../ayano.vrstickt9/', import.meta.url);
const out = new URL('../dist/', import.meta.url);
const read = file => readFileSync(new URL(file,dir),'utf8');
const manifest = JSON.parse(read('component.json'));
refreshVrstickImports(fileURLToPath(dir), manifest.version);
for (const file of ['main.js','panel.js','layout.js','depth.js','canvas.js','hud.js','input.js','src/trainer.js','src/preview.js']) {
  const check = spawnSync(process.execPath,['--input-type=module','--check'],{input:read(file),encoding:'utf8'});
  if (check.status !== 0) throw Error(check.stderr);
}
for (const {binding_url} of JSON.parse(read('vr/actions.json')).default_bindings) {
  const bindings = JSON.parse(read('vr/'+binding_url)).bindings['/actions/vrstick'];
  if (!bindings?.sources?.length) throw Error(binding_url);
}
if (!manifest.panel?.pieces?.length) throw Error('Missing SteamVR overlay');
function moduleBody(file, fn) {
  const code = read(file).replace(/^import .*?;\s*$/gm,'').replace(/^export function /gm, 'function ');
  return 'const '+fn+'=(()=>{\n'+code+'\nreturn '+fn+'})();\n';
}
const script = moduleBody('hud.js','mountHud') + moduleBody('input.js','createInput') +
  moduleBody('src/trainer.js','mountTrainer') + read('src/preview.js');
const sky = readFileSync(new URL('src/ridges.svg',dir)).toString('base64');
const html = read('src/preview.html')
  .replace('<html lang="zh-CN">', () => '<html lang="zh-CN">\n<!--\n'+read('LICENSE.md')+'-->')
  .replace('SCENE_IMAGE','data:image/svg+xml;base64,'+sky)
  .replace('<!-- BRAND_ICON -->',()=>read(manifest.icon).trim())
  .replace('/* BUNDLE */',()=>script);
mkdirSync(out,{recursive:true});
writeFileSync(new URL('VRStick-Quest.html',out),html);
console.log('Built dist/VRStick-Quest.html');
