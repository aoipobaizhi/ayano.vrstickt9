# 第三方依赖和许可

- [FoxPanel 0.5.0-beta.1 公开类型](https://github.com/konkon-lab/FoxPanel/tree/b135c865ac0e9d0f524ad29c8ca2e68e0ab61371/sdk)采用 [MIT 许可证](vendor/foxpanel/LICENSE)。仓库保留 SDK 与它引用的公开类型，供类型检查使用。
- 运行时由 FoxPanel 提供 [Vue](https://github.com/vuejs/core) 和 [Cordis](https://github.com/cordiverse/cordis)，均采用 MIT 许可证。
- 开发工具包括 [TypeScript](https://github.com/microsoft/TypeScript)（Apache-2.0）、[esbuild](https://github.com/evanw/esbuild)、[ESLint](https://github.com/eslint/eslint)、[typescript-eslint](https://github.com/typescript-eslint/typescript-eslint)、[globals](https://github.com/sindresorhus/globals) 和 [Node.js 类型](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/node)。除 TypeScript 外均采用 MIT 许可证。

直接和间接依赖版本见 [package-lock.json](package-lock.json)。开发依赖和 SDK 文件不随安装包分发。

## 组件和词表

- [FoxPanel 的工作线程连接](https://github.com/konkon-lab/FoxPanel/blob/b135c865ac0e9d0f524ad29c8ca2e68e0ab61371/components/_shared/worker-link.ts)和[清单解析器](https://github.com/konkon-lab/FoxPanel/blob/b135c865ac0e9d0f524ad29c8ca2e68e0ab61371/src/shared/manifest.ts)来自 0.5.0-beta.1，采用 MIT 许可证。仅线程连接内联到输入增强，包内附 `FoxPanel-LICENSE`。
- 网络目录指向[雾凇拼音](https://github.com/iDvel/rime-ice)和[万象拼音数据](https://github.com/amzxyz/rime-wanxiang-data)。词表按操作下载，不随组件或源码包分发。各词表的来源与许可见对应仓库和所选文件的头部。
- 组件在本机按需读取 FoxPanel 自带的 Clover 和搜狗新词快照，未复制引擎、语言包或宿主词表。
