// 无头浏览器使用虚拟时间时可能只绘制首帧。仅在离线测试页用计时器驱动长按等跨帧操作。
window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(performance.now()), 16);
window.cancelAnimationFrame = (handle) => window.clearTimeout(handle);
