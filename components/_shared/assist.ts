// 远程调用、数据库和界面之间的纯数据校验。
export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isWord(value: unknown): value is string {
  return typeof value === 'string' && /^[\u3400-\u9fff]{1,8}$/u.test(value);
}

export function isLeft(value: unknown): value is string {
  return typeof value === 'string' && /^[\u3400-\u9fff]{0,4}$/u.test(value);
}

export function isCode(value: unknown): value is string {
  return typeof value === 'string' && /^[2-9]{1,36}$/.test(value);
}

export function digits(spelling: string): string {
  const letters = spelling.toLowerCase().replaceAll('ü', 'v').replace(/[ '’]/g, '');
  if (/^[2-9]{1,36}$/.test(letters)) return letters;
  if (!/^[a-z]{1,36}$/.test(letters)) return '';
  return letters.replace(/[a-z]/g, c => '22233344455566677778889999'.charAt(c.charCodeAt(0) - 97));
}
