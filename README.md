# Ayanoo九键输入法

![Ayanoo](ayano.vrstickt9/icon.svg)

用 VR 手柄在 FoxPanel 中输入拼音。拨动摇杆选择字母组，松杆回中录入，再用右扳机确认候选词。支持单轮盘和双轮盘两种模式。

[🏠 FoxPanel 仓库](https://github.com/konkon-lab/FoxPanel) · [手柄操作与设置](ayano.vrstickt9/README.md) · [组件清单](ayano.vrstickt9/component.json) · [SteamVR 绑定](ayano.vrstickt9/vr/)

## 离线练习

使用 Node.js 24.2 或更高版本。在仓库根目录安装锁定的开发依赖并构建。

```sh
npm ci --ignore-scripts
npm run build
```

在浏览器打开生成的 `dist/VRStick-Quest.html`，按数字键 `64426` 试打“你好”，按空格确认候选词。练习页使用示例词库，可以离线运行。

## 安装到 FoxPanel

组件版本为 `1.0.1`，为 FoxPanel 0.5 打造。0.4.2 为实验性适配。两个包只需安装一个。请先在 FoxPanel 中准备 SteamVR 组件、输入法、九宫格键盘和九宫格拼音。

在 Windows 下可使用以下命令打包。两个版本使用相同的组件 ID，配置和手柄绑定一致。

| FoxPanel 版本 | 构建命令 | 安装包 |
| --- | --- | --- |
| 0.5.0-beta.1 起的 0.5 系列 | `npm run pack:vrstick` | `dist/AyanooT9-1.0.1-FoxPanel-0.5.zip` |
| 0.4.2-beta.1（实验性） | `npm run pack:vrstick:042` | `dist/AyanooT9-1.0.1-FoxPanel-0.4.2-experimental.zip` |

1. 在 FoxPanel 组件页安装与当前版本对应的 ZIP。
2. 在 SteamVR 组件的「手柄输入面板」中选择或填写 `ayano.vrstickt9` 并保存。从系统托盘退出 FoxPanel，再重新打开。
3. 按住左摇杆约 0.4 秒，松开后打开输入面板。详细操作见[使用说明](ayano.vrstickt9/README.md)。

## 开发与测试

参照 [FoxPanel 核心贡献指南](https://github.com/konkon-lab/FoxPanel/blob/b135c865ac0e9d0f524ad29c8ca2e68e0ab61371/.github/CONTRIBUTING.md)。输入法仍作为独立组件加载。

- 运行时和离线练习源码位于 `ayano.vrstickt9/src/*.ts`，相对导入写完整的 `.ts` 扩展名。使用严格模式与可擦除语法，外部数据先检查再使用。组件只经 SDK 使用宿主服务，手柄和空间图层由 `ctx.xr` 提供。
- `npm run build:component` 用 esbuild 生成 ES2023 的 ES 模块，写入组件目录以便 FoxPanel 从文件夹加载。入口及共享模块的 JS 由脚本生成，不手改。完整构建使用 `npm run build`，同时生成离线练习页。旧桌面原型不进安装包。
- 提交前运行 `npm run check`，依次检查类型、ESLint，并运行 TypeScript 测试与现有 JS 回归用例。另用 `npm run test:preview` 在独立 Chrome 或 Edge 配置中验证页面、轮盘和手柄布局。
- [依赖及许可证](OPEN_SOURCE_LICENSES.md)记录使用的工具和 SDK 来源。[更新日志](changelog/1.0.1.md)只记录用户可感知的变化。
- 联调脚本 `tools/verify-vrstick-*.mjs` 默认使用首个参数或 `FOXPANEL_APP` 指定的 `resources/app` 目录。旧版联调的参数单独列在下方。

### 验证 FoxPanel 0.4.2-beta.1

将对应版本的 [FoxPanel 源码](https://github.com/konkon-lab/FoxPanel/tree/v0.4.2-beta.1) 放在独立目录。以下命令在临时目录试装 ZIP、核对内置服务和默认值，再模拟面板唤出、快捷设置、切换帧率与断连释放。将 `$src` 和 `$app` 分别设为源码根目录和发行版的 `resources/app` 目录。

```powershell
npm run pack:vrstick:042
node tools/verify-vrstick-042.mjs $src dist/AyanooT9-1.0.1-FoxPanel-0.4.2-experimental.zip $app
node tools/verify-vrstick-042-xr.mjs $src
node tools/verify-vrstick-pieces.mjs $app
node tools/verify-vrstick-rime.mjs $app
```

## 许可证

Copyright © 2026 aoipobaizhi

采用 [MIT 许可证](LICENSE)。允许使用、修改、再分发和商用。分发软件副本或其中的实质性部分时，请保留版权声明和许可声明。
