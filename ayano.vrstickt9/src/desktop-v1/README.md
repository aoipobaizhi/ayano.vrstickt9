# 双摇杆输入台 · VRStick IME

在 FoxPanel 的组件页安装 dist/ayano.vrstickt9.zip，启用「双摇杆输入台」并在左侧导航打开「双摇杆」。需要 keyboard 服务。也可以直接用浏览器打开工作区中的 src/index.html，独立版提供复制按钮。

左摇杆推向数字，回中录入。右摇杆推向候选词，回中上屏。桌面也可以按数字键或点击按键、候选词。选择「写入 FoxPanel」将上屏文本放入输入框，未完成的编码会保留。桌面页底部显示宿主输入框的实时内容。自动送出或置顶开启时，桌面页会暂停写入。

- 键盘试用时，依次按下并松开 D、A、A、W、D，编码为 64426。按 ↑ 后松开，得到「你好」。
- 左上短推进入符号盘，长按至进度环完成再松开进入数字盘。小幅向上或向下推再回中可返回主盘，键盘用 Shift + W 或 Shift + S。
- 手柄 A 键或 Backspace 先删除编码，再删除上屏文字。调校面板可换轴、互换摇杆和修改死区。

词表沿用参考页的 RAW_LEXICON。手柄通过浏览器 Gamepad API 读取，需要运行环境能提供双摇杆轴数据。没有接入 SteamVR 原生绑定或系统输入法。

开发时修改 src/index.html 和 src/adapter.js，在工作区根目录运行 npm run pack:vrstick 重建 panel.js 和安装包。运行 node test/vrstick-browser.mjs 后用浏览器打开 dist/vrstick-test.html，模拟宿主回归成功时显示 PASS。
