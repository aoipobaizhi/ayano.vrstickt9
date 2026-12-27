// 兼容旧版命令行。
process.argv.push('--legacy');
await import('./pack-component.mjs');
