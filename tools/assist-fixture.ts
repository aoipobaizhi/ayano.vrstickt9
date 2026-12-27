import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { BusService, Caller } from '@konkon-lab/foxpanel-sdk';
import type { AssistState } from '@ayano/input-assist';
import { record } from '../components/_shared/assist.ts';
import { bookRemote } from '../ayano.inputassist/src/window.ts';

interface Plugin { name: string; apply(ctx: object): unknown }
function plugin(value: unknown): value is Plugin {
  return record(value) && typeof value['name'] === 'string' && typeof value['apply'] === 'function';
}

export async function loadPlugin(dir: string) {
  const module: unknown = await import(pathToFileURL(join(dir, 'main.js')).href);
  assert.ok(record(module) && plugin(module['default']), '无效的组件入口 ' + dir);
  return module['default'];
}

type Action = (caller: Caller, input: unknown) => unknown;
interface Service { query: Action; confirm: Action }
function service(value: unknown): value is Service {
  return record(value) && typeof value['query'] === 'function' && typeof value['confirm'] === 'function';
}

// 用真实构建入口在临时目录运行。总线和远程服务交界处都复制数据，避免共享对象掩盖问题。
export async function createExtension(dataDir: string, appDir: string, config: Record<string, unknown> = {},
  dir = join(process.env['AYANO_TEST_COMPONENTS'] ?? join(import.meta.dirname, '..'), 'ayano.inputassist')) {
  const extension = await loadPlugin(dir);
  const caller: Caller = { where: 'process', component: 'ayano.vrstickt9' };
  const handlers = new Map<string, (value: unknown) => void>();
  const subscribers = new Set<(value: unknown) => void>();
  const logs: string[] = [];
  const bus: BusService = {
    on(key, fn) {
      handlers.set(key, fn);
      return () => { handlers.delete(key); };
    },
    send(key, value) { handlers.get(key)?.(structuredClone(value)); },
  };
  let state: AssistState | null = null;
  let api: Service | undefined;
  let dispose: (() => Promise<void>) | undefined;
  function set(value: AssistState | null) {
    state = structuredClone(value);
    for (const fn of subscribers) fn(state);
  }
  const remote = {
    get state() { return state; },
    watch(fn: (value: unknown) => void) {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    async call(method: string, value: unknown) {
      assert.equal(method, 'query');
      assert.ok(api);
      return structuredClone(await api.query(caller, structuredClone(value)));
    },
    tell(method: string, value: unknown) {
      assert.equal(method, 'confirm');
      assert.ok(api);
      api.confirm(caller, structuredClone(value));
    },
  };
  await extension.apply({
    id: extension.name, config, dataDir, appDir, bus,
    log(message: string) { logs.push(message); },
    effect(fn: () => () => Promise<void>) { dispose = fn(); },
    relay: {
      serve(name: string, impl: unknown) {
        assert.equal(name, 'input-assist');
        assert.ok(service(impl));
        api = impl;
        return { publish: set, close() { set(null); api = undefined; } };
      },
    },
  });
  const window = bookRemote(bus, extension.name);
  return {
    remote, bus, logs, request: window.request, root: join(dataDir, extension.name),
    get api() { assert.ok(api); return api; },
    async close() {
      window.dispose();
      await dispose?.();
      subscribers.clear();
    },
    async [Symbol.asyncDispose]() { await this.close(); },
  };
}
