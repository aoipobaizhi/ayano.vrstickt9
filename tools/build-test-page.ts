// 用实际构建的练习页生成测试页。发布文件不包含测试脚本。
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const root = join(import.meta.dirname, '..');
const dist = join(root, 'dist');
export const pages = ['vrstick-panel-layout', 'vrstick-hands-preview', 'vrstick-preview', 'assist-preview', 'assist-window'] as const;

async function browserModule(name: string) {
  const app = process.env['FOXPANEL_APP'];
  const { outputFiles } = await build({
    alias: app && name === 'assist-window' ? { vue: join(app, 'dist/host/lib/vue.js') } : {},
    plugins: name === 'assist-window' ? [{
      name: 'built-window',
      setup(builder) {
        builder.onResolve({ filter: /\/ayano\.inputassist\/src\/window\.ts$/ }, () =>
          ({ path: join(root, 'ayano.inputassist/window.js') }));
      },
    }] : [],
    entryPoints: [join(root, 'test', name + '.ts')],
    platform: 'browser',
    target: 'es2023',
    format: 'esm',
    bundle: true,
    write: false,
    charset: 'utf8',
  });
  const script = outputFiles[0]?.text;
  if (!script || /<\/script/i.test(script)) throw Error('测试脚本无法嵌入 ' + name);
  return '<script type="module">\n' + script + '\n</script>';
}

export async function buildTestPage(name: (typeof pages)[number]) {
  const test = await browserModule(name);
  let html: string;
  if (name === 'vrstick-panel-layout' || name === 'assist-window') {
    html = '<!doctype html><meta charset="utf-8"><main></main><output>WAIT</output>' + test;
  } else {
    const source = readFileSync(join(dist, name === 'assist-preview' ? 'VRStick-Quest-Assist.html' : 'VRStick-Quest.html'), 'utf8');
    const index = source.indexOf('<script type="module">');
    const end = source.lastIndexOf('</body>');
    if (index < 0 || end <= index) throw Error('找不到练习页入口');
    // 各模块按顺序运行，通过 DOM 交互，不依赖打包器生成的变量名。
    const clock = name === 'assist-preview' ? '' : await browserModule('virtual-frames');
    html = source.slice(0, index) + clock + source.slice(index, end) + test + source.slice(end);
  }
  writeFileSync(join(dist, name + '-test.html'), html);
}

if (import.meta.main) {
  const page = pages.find((name) => name === process.argv[2]);
  if (!page) throw Error('请选择测试页 ' + pages.join(' / '));
  await buildTestPage(page);
}
