import assert from 'node:assert/strict';
import { isHudModel, isQuickModel } from '../ayano.vrstickt9/src/display-guards.ts';
import { isRecord } from '../ayano.vrstickt9/src/types.ts';
import type { QuickModel } from '../ayano.vrstickt9/src/input.ts';

// 用简单的节点记录 Vue 的渲染结果，保留宿主面板和画布的实际订阅逻辑。
interface Rendered {
  dark: boolean;
  quick: QuickModel | null;
  text?: string;
}

export class Stage {
  ownerDocument = { createElement: () => new Stage() };
  style: { width?: string; height?: string; cssText?: string; transform?: string } = {};
  hidden = false;
  bubble?: boolean;
  private element?: Stage;
  private model?: Rendered;

  stop() {
    assert.fail('未注册销毁回调');
  }
  append(node: Stage) {
    this.element = node;
  }
  remove() {
    this.hidden = true;
  }
  get stage(): Stage {
    assert.ok(this.element, '缺少子节点');
    return this.element;
  }
  set rendered(value: Rendered) {
    this.model = value;
  }
  get rendered(): Rendered {
    assert.ok(this.model, '未收到绘制结果');
    return this.model;
  }
}

export function mountHud(stage: Stage) {
  return {
    render(value: unknown) {
      if (isHudModel(value)) {
        stage.rendered = value;
        return;
      }
      assert.ok(isRecord(value));
      const { dark, quick, text } = value;
      assert.ok(typeof dark === 'boolean' && isQuickModel(quick));
      assert.equal(text, undefined, '快捷设置不应收到用户输入');
      stage.rendered = { dark, quick };
    },
    dispose() {},
  };
}

export function mountBubbleSheet(root: Stage) {
  return {
    theme(dark: boolean) {
      root.bubble = dark;
    },
    dispose() {},
  };
}

// 同一逻辑帧内注册的新回调到下一帧才执行，避免依赖机器负载和固定等待时长。
export function installFrames() {
  let serial = 0,
    time = 0;
  const pending = new Map<number, FrameRequestCallback>();
  globalThis.requestAnimationFrame = (fn) => {
    pending.set(++serial, fn);
    return serial;
  };
  globalThis.cancelAnimationFrame = (id) => {
    pending.delete(id);
  };
  return () => {
    time += 1000 / 60;
    for (const id of Array.from(pending.keys())) {
      const fn = pending.get(id);
      pending.delete(id);
      fn?.(time);
    }
  };
}
