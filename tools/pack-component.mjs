// 兼容旧版命令行。
process.argv.push('--component');
await import('./build.ts');
process.argv.pop();
await import('./pack-component.ts');
