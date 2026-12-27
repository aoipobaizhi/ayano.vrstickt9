// 两个组件各自构建。九键入口不能捆入输入增强的实现。
import { build, type Plugin } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { refreshVrstickImports } from './vrstick-imports.ts';

const root = join(import.meta.dirname, '..');
const dir = join(root, 'ayano.vrstickt9');
const src = join(dir, 'src');
const dist = join(root, 'dist');
const entries = ['main', 'panel', 'canvas', 'input', 'hud', 'depth', 'layout'];
const component: unknown = JSON.parse(readFileSync(join(dir, 'component.json'), 'utf8'));
if (!component || typeof component !== 'object' || !('version' in component) ||
    typeof component.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(component.version)) {
  throw Error('组件版本须为 x.y.z');
}

// 主进程和页面各自加载依赖。跨入口的相对路径统一加内容版本号，以便同版本热重载。
const shared: Plugin = {
  name: 'component-modules',
  setup(builder) {
    builder.onResolve({ filter: /^\.\/[^/]+\.ts$/ }, args => {
      if (args.kind === 'entry-point' || !entries.includes(basename(args.path, '.ts'))) return;
      return { path: args.path.replace(/\.ts$/, '.js'), external: true };
    });
  },
};

const options = { target: 'es2023', charset: 'utf8', format: 'esm', bundle: true, legalComments: 'none' } as const;
const result = await build({
  ...options, absWorkingDir: root, platform: 'neutral', external: ['vue', 'cordis'], plugins: [shared],
  entryPoints: entries.map(name => join(src, name + '.ts')), outdir: dir, write: false,
});
for (const file of result.outputFiles) {
  const body = '// 由 src/' + basename(file.path, '.js') + '.ts 生成，请修改源码。\n' + file.text;
  writeFileSync(file.path, body);
}
const tag = refreshVrstickImports(dir, component.version);
console.log('AyanooT9 · ES2023 · ' + tag);

const enhancement = join(root, 'ayano.inputassist');
for (const entry of ['main', 'book-worker', 'window']) {
  await build({
    ...options, absWorkingDir: root, platform: entry === 'window' ? 'browser' : 'node',
    entryPoints: [join(enhancement, 'src', entry + '.ts')], external: ['vue', 'cordis'],
    outfile: join(enhancement, entry + '.js'),
  });
}
console.log('Ayanoo Input Assist · ES2023');

if (!process.argv.includes('--component')) {
  const output = await build({
    ...options, absWorkingDir: root, platform: 'browser', write: false,
    entryPoints: [join(root, 'tools', 'preview-base.ts')], treeShaking: false,
  });
  const script = output.outputFiles[0]?.text;
  if (!script || /<\/script/i.test(script)) throw Error('离线练习脚本无法嵌入');
  const sky = readFileSync(join(src, 'ridges.svg')).toString('base64');
  const icon = readFileSync(join(dir, 'icon.svg'), 'utf8').trim();
  const license = readFileSync(join(dir, 'LICENSE.md'), 'utf8');
  const html = readFileSync(join(src, 'preview.html'), 'utf8')
    .replace('<html lang="zh-CN">', () => '<html lang="zh-CN">\n<!--\n' + license + '-->')
    .replace('SCENE_IMAGE', 'data:image/svg+xml;base64,' + sky)
    .replace('<!-- BRAND_ICON -->', () => icon)
    .replace('/* BUNDLE */', () => script);
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, 'VRStick-Quest.html'), html);
  console.log('dist/VRStick-Quest.html');
  const practice = await build({
    ...options, absWorkingDir: root, platform: 'browser', write: false,
    entryPoints: [join(root, 'tools', 'preview-assist.ts')],
  });
  const extra = practice.outputFiles[0]?.text;
  if (!extra || /<\/script/i.test(extra)) throw Error('增强练习脚本无法嵌入');
  const styles = readFileSync(join(root, 'tools', 'practice.css'), 'utf8');
  const panel = readFileSync(join(root, 'tools', 'practice.html'), 'utf8');
  const button = '<button type="button" id="open-assist" title="联想、个人学习和词库管理" aria-haspopup="dialog">输入增强</button>';
  const enhanced = html.replace(script, () => extra)
    .replace("style-src 'unsafe-inline'", "style-src 'unsafe-inline'; connect-src https://raw.githubusercontent.com")
    .replace('</style>', () => styles + '</style>')
    .replace('<div class="switch">', () => button + '<div class="switch">')
    .replace('<div id="app"></div>', () => panel + '<div id="app"></div>');
  writeFileSync(join(dist, 'VRStick-Quest-Assist.html'), enhanced);
  console.log('dist/VRStick-Quest-Assist.html');
}
