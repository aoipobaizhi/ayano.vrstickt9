# Ayanoo九键输入法

![Ayanoo](ayano.vrstickt9/icon.svg)

用 VR 手柄在 FoxPanel 中输入中文和英文。中文回中录入拼音，按右扳机确认候选词。长拨打字盘正上方的 **ABC**，看到「英文」气泡后回中，先选字母组，再选字母。单轮盘和双轮盘都能用同一只手输入英文。

[🏠 FoxPanel 仓库](https://github.com/konkon-lab/FoxPanel) · [手柄操作与设置](ayano.vrstickt9/README.md) · [输入增强说明](ayano.inputassist/README.md) · [组件清单](ayano.vrstickt9/component.json) · [SteamVR 绑定](ayano.vrstickt9/vr/)

九键 `1.0.2` 可独立使用。安装同仓库的可选组件「Ayanoo 输入增强」`1.0.0` 后，可分别开启联想、个人学习和词库。两个组件都适配 FoxPanel 0.5.0-beta.1，沿用 FoxPanel 的输入引擎。

## 离线练习

使用 Node.js 24.2 或更高版本。在仓库根目录安装锁定的开发依赖并构建。

```sh
npm ci --ignore-scripts
npm run build
```

在浏览器打开生成的 `dist/VRStick-Quest.html`，按数字键 `64426` 试打“你好”，按空格确认候选词。也可以用鼠标点击轮盘、语言切换按钮和按键图标。练习页使用示例词库，可以离线运行。打开 `dist/VRStick-Quest-Assist.html` 可试用联想、学习和词库。练习记录只保存在内存中，刷新页面即清空。

## 安装到 FoxPanel

在 Windows 上运行 `npm run pack:components`，从 `dist/` 目录选择要安装的 ZIP。只构建九键安装包可使用 `npm run pack:vrstick`。

| 安装包 | 用途 |
| --- | --- |
| `AyanooT9-1.0.2-FoxPanel-0.5.zip` | 手柄九键面板，支持接收、显示和确认增强候选 |
| `AyanooInputAssist-1.0.0-FoxPanel-0.5.zip` | 可选的联想、学习和词库服务，含词库管理界面 |

1. 启用 SteamVR、输入法、九宫格键盘和九宫格拼音。在 FoxPanel 的组件页安装或更新九键。使用过一体试用版的用户可先备份并按下文迁移数据。
2. 在 SteamVR 的「手柄输入面板」中选择 `ayano.vrstickt9` 并保存。已有九键用户可以保留原来的选择。
3. 需要增强时，安装并启用「Ayanoo 输入增强」。在它的设置中选择所需功能并点 ✓ 保存。从系统托盘退出 FoxPanel，再重新打开。
4. 按住左摇杆约 0.4 秒，松开后打开输入面板。输入 `64426` 确认「你好」。出现联想时，右扳机直接将选中词写入正文。继续打字会收起联想，回到拼音候选。第一次按退格只收起联想，松开再按才删字。默认退格键是 A，交换面键后是 X。

三个开关默认开启。「联想」负责上屏续词和上下文排序。「个人学习」记住确认成功的选择，即使关闭联想也能调整候选顺序。「词库」控制自选词和已添加的词库是否参与选词。点「管理词库」可搜索公开来源、添加整库、收藏单个词或手动录入。关闭词库后仍可管理已有词条。

## 数据和升级

输入增强在 `<FoxPanel 数据目录>/ayano.inputassist/` 下保存 `habits.sqlite3` 与 `lexicons.sqlite3`。仅在需要时通过本机服务传输编码、最多四个相邻汉字，学习成功确认的词时另传该词。词库站点只收到对公开数据文件的请求，搜索在本机完成。关闭学习不会清空记录。停用插件或服务不可用时面板保留原生候选。

**升级时保留词库。** FoxPanel 自带的九宫格拼音继续使用原词库。已在使用独立「Ayanoo 输入增强」的用户可直接更新九键，无需重新导入。英文直接写入正文，不参与中文词频学习。

旧一体试用版的自选词和学习记录位于九键目录，安装新包不会主动复制。需要沿用时，先完全退出 FoxPanel，在首次启用增强组件前用 Node.js 24 在源码目录执行下面的命令。自定义数据目录请替换为实际位置。

```powershell
node tools/migrate-legacy.ts "$env:APPDATA\FoxPanel"
node tools/migrate-legacy.ts "$env:APPDATA\FoxPanel" --apply
```

第一条仅检查。第二条验证源库并复制 SQLite 快照，保留原库并跳过已存在的目标库。此工具不合并两个均有数据的库。

## 结构与贡献约定

开发遵循 [FoxPanel 贡献指南](https://github.com/konkon-lab/FoxPanel/blob/b135c865ac0e9d0f524ad29c8ca2e68e0ab61371/.github/CONTRIBUTING.md)和[组件格式](https://github.com/konkon-lab/FoxPanel/blob/b135c865ac0e9d0f524ad29c8ca2e68e0ab61371/docs/components.md)。增强组件在自己的进程运行，宿主核心和预装输入引擎保持原样。向上游提新功能前仍需按项目流程先讨论。

- `sdk/input-assist.ts` 用声明合并登记 `input-assist`。组件通过 `ctx.relay` 使用这个接口，彼此不导入实现，也不在源码或清单里指定对方的组件 ID。
- 九键直接显示原生候选。扩展只返回优先文本、附加词和续词。面板校验编码、拼音、长度、版本和输入状态，保留原生索引。用户已经选词、翻页或输入后忽略迟到的结果。
- 选择附加词时先取消当前拼音，收到正文、光标、模式均未改变的回执才插入。只有明确选词后，宿主回传的文本和光标完全匹配，才会通知学习。
- 工作线程通过 FoxPanel 的 `components/_shared/worker-link.ts` 启停。管理界面只挂到增强组件自己的详情页。数据库写入使用事务，外部数据从 `unknown` 开始校验。
- 许可与上游版本见 [OPEN_SOURCE_LICENSES.md](OPEN_SOURCE_LICENSES.md)，用户可感知的变化见 [更新日志](changelog/1.0.2.md)。

## 构建和验证

两个组件的源码分别在 `ayano.vrstickt9/src/` 和 `ayano.inputassist/src/`。`npm run build:component` 在组件目录生成 ES2023 模块，供 FoxPanel 加载。生成的 JS、练习页和安装包均保留在本机。

```powershell
npm ci --ignore-scripts
npm run check
npm run pack:components
npm run test:preview
npm run test:packages
```

`npm run check` 执行严格类型检查、ESLint、组件构建、清单和边界检查、控制器与数据库回归测试。`test:preview` 使用本机 Chrome 或 Edge 的隔离临时配置，可通过 `T9_BROWSER` 指定可执行文件。构建结果位于 `dist/`。

要验证真实键盘和 Rime，在 `FOXPANEL_APP` 中指定 FoxPanel 安装目录里的 `resources/app`。测试写入一次性目录，不连接真实手柄或外部发送目标。

```powershell
$env:FOXPANEL_APP = 'C:\FoxPanel\resources\app'
npm run test:packages
npm run test:preview
node tools/verify-vrstick-rime.ts
```

以下两项额外测试会连接公开词库，第二项用解压后的组件确认联网词条上屏、收藏和移除整库。

```powershell
npm run test:online
node tools/verify-packages.ts "$env:FOXPANEL_APP" --online
```

仍需实机核对摇杆推幅、按键映射、振动和头显中的显示效果。

## 许可证

Copyright © 2026 aoipobaizhi

采用 [MIT 许可证](LICENSE)。允许使用、修改、再分发和商用。分发软件副本或其中的实质性部分时，请保留版权声明和许可声明。
