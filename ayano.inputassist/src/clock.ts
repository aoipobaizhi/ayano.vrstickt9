// 定时任务统一返回取消函数，时间单位为毫秒。
export type Schedule = (task: () => void, ms: number) => () => void;

export const schedule: Schedule = (task, ms) => {
  const timer = setTimeout(task, ms);
  return () => clearTimeout(timer);
};
