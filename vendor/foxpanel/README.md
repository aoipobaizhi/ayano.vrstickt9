# FoxPanel 类型声明与清单校验

取自 [FoxPanel 0.5.0-beta.1](https://github.com/konkon-lab/FoxPanel/tree/b135c865ac0e9d0f524ad29c8ca2e68e0ab61371)，保留 `sdk/` 和 `src/shared/public/` 的 TypeScript 源文件与 [MIT 许可证](LICENSE)。通过 `tsconfig.json` 解析 SDK 的类型导入。只在开发时检查，构建不会将这些文件打入组件。

同版本的 `src/shared/manifest.ts`、`entries.ts`、`schema.ts`、`util.ts` 用于测试清单。工作线程管理取自同版本的 `components/_shared/worker-link.ts`，在源码包的同名位置保存，随增强组件构建并附上原许可。
