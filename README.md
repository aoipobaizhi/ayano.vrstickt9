# Ayanoo九键输入法

![Ayanoo](ayano.vrstickt9/icon.svg)

用 VR 手柄在 FoxPanel 中输入拼音。拨动摇杆选择字母组，松杆回中录入，再用右扳机确认候选词。支持单轮盘和双轮盘两种模式。

[🏠 FoxPanel 仓库](https://github.com/konkon-lab/FoxPanel) · [手柄操作与设置](ayano.vrstickt9/README.md) · [组件清单](ayano.vrstickt9/component.json) · [SteamVR 绑定](ayano.vrstickt9/vr/)

## 离线练习

使用 Node.js 24.2 或更高版本。在仓库根目录运行以下命令，无需安装额外的 npm 依赖。

```sh
npm run build
```

在浏览器打开生成的 `dist/VRStick-Quest.html`，按数字键 `64426` 试打“你好”，按空格确认候选词。练习页使用示例词库，可以离线运行。

## 安装到 FoxPanel

组件版本为 `1.0.1`，SDK 要求为 `^0.5.0-beta.1`。请先在 FoxPanel 中准备 SteamVR 组件、输入法、九宫格键盘和九宫格拼音。

在 Windows 下运行以下命令。打包脚本使用系统自带的 `tar.exe`。

```powershell
npm run pack:vrstick
```

1. 在 FoxPanel 组件页安装生成的 `dist/ayano.vrstickt9.zip`。
2. 在 SteamVR 组件的「手柄输入面板」中选择 `ayano.vrstickt9` 并保存。
3. 按住左摇杆约 0.4 秒，松开后打开输入面板。详细操作见[使用说明](ayano.vrstickt9/README.md)。

## 开发与测试

- `ayano.vrstickt9/` 包含运行时代码、组件清单和 SteamVR 绑定。其下的 `src/` 包含练习页源码和早期桌面原型，打包时会排除。
- 在仓库根目录执行 `npm test`，运行输入逻辑、手柄绑定、布局和同版本重载等测试。
- `tools/` 包含构建、打包和宿主联调脚本。运行 `verify-vrstick-*.mjs` 时，通过首个参数或 `FOXPANEL_APP` 指定本机 FoxPanel 的 `resources/app` 目录。XR 检查脚本也能尝试识别运行中的 FoxPanel。

## 许可证

Copyright © 2026 aoipobaizhi

采用 [MIT 许可证](LICENSE)。允许使用、修改、再分发和商用。分发软件副本或其中的实质性部分时，请保留版权声明和许可声明。
