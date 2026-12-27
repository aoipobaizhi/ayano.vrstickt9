import { fileURLToPath } from 'node:url';
import type { MainContext } from '@konkon-lab/foxpanel-sdk';
import { record } from '../../components/_shared/assist.ts';
import { workerLink, workerStop } from '../../components/_shared/worker-link.ts';
import { channel, isResult, readJob, resultChannel, type Job, type Result } from './book-protocol.ts';
import { schedule, type Schedule } from './clock.ts';

type Host = Pick<MainContext, 'id' | 'bus' | 'log' | 'appDir'>;

// 首次管理时启动线程，两分钟无操作后释放下载缓存。停用组件时等待线程自行关闭。
export function bookService(ctx: Host, root: string, changed: () => void, later: Schedule = schedule) {
  let closed = false;
  let active: string | undefined;
  let worker: ReturnType<typeof start> | undefined;
  let cancelTimeout: (() => void) | undefined;
  let cancelIdle: (() => void) | undefined;
  const closing = new Set<Promise<void>>();
  const send = (result: Result) => ctx.bus.send(resultChannel(ctx.id), result);

  function release() {
    const current = worker;
    worker = undefined;
    if (!current) return;
    const stop = current.life.stop().catch(() => { ctx.log('词库线程关闭失败。', 'warn'); });
    closing.add(stop);
    void stop.then(() => closing.delete(stop));
  }

  function finish(result: Result) {
    if (closed || result.id !== active) return;
    cancelTimeout?.();
    active = undefined;
    if (result.ok && result.changed) changed();
    if (worker) cancelIdle = later(release, 120_000);
    send(result);
  }

  function fail(message: string) {
    release();
    if (active) finish({ id: active, ok: false, error: message });
  }

  function start() {
    const link = workerLink<Job | null, unknown>(fileURLToPath(new URL('./book-worker.js', import.meta.url)),
      { root, appDir: ctx.appDir });
    const life = workerStop(link, {
      close: null, ms: 10_000, name: 'lexicons', log: ctx.log,
      down() {
        if (worker?.link !== link) return;
        worker = undefined;
        if (active) finish({ id: active, ok: false, error: '词库管理暂时不可用，请重试。' });
      },
    });
    link.onMessage(value => {
      if (worker?.link !== link || !active) return;
      if (isResult(value)) finish(value);
      else fail('词库返回内容不正确，已停止本次操作。');
    });
    return { link, life };
  }

  function receive(value: unknown) {
    if (closed) return;
    const job = readJob(value);
    if (!job) {
      if (record(value) && typeof value['id'] === 'string' && /^[a-z0-9-]{3,70}$/i.test(value['id'])) {
        send({ id: value['id'], ok: false, error: '请检查词条或操作参数。' });
      }
      return;
    }
    if (active) {
      send({ id: job.id, ok: false, error: '上一项操作尚未完成，请稍后再试。' });
      return;
    }
    cancelIdle?.();
    active = job.id;
    try {
      worker ??= start();
      cancelTimeout = later(() => fail('词库操作超时，请刷新后重试。'), 100_000);
      worker.link.post(job);
    } catch { fail('无法启动词库管理，请重试。'); }
  }

  const off = ctx.bus.on(channel(ctx.id), receive);
  return {
    async close() {
      if (closed) return;
      closed = true;
      off();
      cancelIdle?.();
      cancelTimeout?.();
      release();
      await Promise.all(closing);
    },
  };
}
