// 时间单位为毫秒。测试可传入手动推进的时钟。
export interface Clock {
  now(): number;
  repeat(task: () => void, interval: number): () => void;
}

export const systemClock: Clock = {
  now: () => performance.now(),
  repeat(task, interval) {
    const timer = setInterval(task, interval);
    return () => clearInterval(timer);
  }
};
