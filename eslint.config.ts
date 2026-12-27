import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import globals from 'globals';

const correctnessRules: Linter.RulesRecord = {
  'no-async-promise-executor': 'error',
  'no-compare-neg-zero': 'error',
  'no-cond-assign': 'error',
  'no-constant-condition': ['error', { checkLoops: false }],
  'no-dupe-else-if': 'error',
  'no-duplicate-case': 'error',
  'no-fallthrough': 'error',
  'no-new-func': 'error',
  'no-self-assign': 'error',
  'no-self-compare': 'error',
  'no-sparse-arrays': 'error',
  'no-unsafe-finally': 'error',
  'no-unsafe-optional-chaining': 'error',
  'use-isnan': 'error',
};

export default [
  { ignores: ['dist/**', 'vendor/**', 'node_modules/**'] },
  {
    files: ['**/*.ts'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.node, ...globals.browser },
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      ...correctnessRules,
      // 相对导入写完整的扩展名(Node 直接跑 .ts 时不会补)
      'no-restricted-imports': ['error', {
        paths: ['electron', 'electron-updater'],
        patterns: [{ regex: '^\\.{1,2}/.*(?<!\\.(ts|vue|css|json|svg|png))$', message: '相对导入要写完整的扩展名(.ts / .vue)' }],
      }],
      // promise 必须 await、.catch() 或用 void 标明不关心结果
      // node:test 的 test() 由测试运行器等待，不算浮空
      '@typescript-eslint/no-floating-promises': ['error', {
        allowForKnownSafeCalls: [{ from: 'package', name: 'test', package: 'node:test' }],
      }],
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['ayano.*/src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { regex: '^\\..*(?<!\\.ts)$', message: '相对导入要写完整的 .ts 扩展名。' },
          { regex: '^(?!\\./[^/]+\\.ts$|\\.\\./\\.\\./components/_shared/[^/]+\\.ts$|@ayano/input-assist$|node:|vue$|cordis$|@konkon-lab/foxpanel-sdk$)', message: '组件只导入自己的文件、共享模块、公开约定和宿主模块。' },
        ],
      }],
    },
  },
  {
    files: ['ayano.vrstickt9/src/{main,input,adapter,depth,layout}.ts',
      'ayano.inputassist/src/{main,engine,learning,book-service,book-db}.ts'],
    rules: {
      'no-restricted-globals': ['error', {
        globals: ['setTimeout', 'setInterval', 'setImmediate', 'clearTimeout', 'clearInterval', 'clearImmediate'],
        checkGlobalObject: true,
      }],
      'no-restricted-properties': ['error', ...['Date', 'performance'].map(object => ({
        object, property: 'now', message: '请使用注入的时钟。',
      }))],
    },
  },
] satisfies Linter.Config[];
