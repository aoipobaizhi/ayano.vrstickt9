import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { MainContext } from '@konkon-lab/foxpanel-sdk';
import type { AssistState } from '@ayano/input-assist';
import { bookReader } from './book-db.ts';
import { bookService } from './book-service.ts';
import { openClover } from './clover.ts';
import { createEngine, switches } from './engine.ts';
import { openHabits } from './habits.ts';

export default {
  name: 'ayano.inputassist',
  apply(ctx: MainContext) {
    const root = join(ctx.dataDir, ctx.id);
    const state: AssistState = { protocol: 1, revision: randomUUID(), ...switches(ctx.config) };
    const books = state.lexicons ? bookReader(root, () => ctx.log('扩展词库不可用，已保留原文件。', 'warn')) : undefined;
    const engine = createEngine(state, {
      history: state.learning ? openHabits(root, () => ctx.log('个人记录不可用，本次仅在内存中学习。', 'warn')) : undefined,
      dictionary: state.context ? openClover(ctx.appDir) : undefined,
      books,
    });
    let closed = false;
    const serving = ctx.relay.serve('input-assist', {
      query(caller, input) {
        return !closed && caller.where === 'process' ? engine.query(input) : null;
      },
      confirm(caller, input) {
        if (!closed && caller.where === 'process') engine.confirm(input);
      },
    });
    // 不发布任何词条。库有变更时旧请求的版本随即失效。
    const publish = () => serving.publish({ ...state, lexicons: !!books?.active });
    const manager = bookService(ctx, root, () => {
      if (!books || closed) return;
      books.reload();
      state.revision = randomUUID();
      publish();
    });
    ctx.effect(() => async () => {
      closed = true;
      serving.close();
      engine.close();
      books?.close();
      await manager.close();
    });
    publish();
  },
};
