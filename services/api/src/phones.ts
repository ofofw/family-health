// 手机号归一化（DEC-035）：去掉 +86/86 前缀、空格与连字符后必须是 11 位、以 1 开头的大陆手机号。
const MAINLAND = /^1\d{10}$/;

/** 返回归一化后的手机号；不是大陆手机号时返回 null（调用方按 422 phone invalid 处理）。 */
export function normalizePhone(raw: string): string | null {
  const compact = raw.replace(/[\s-]+/g, '');
  const candidates = [compact];
  if (compact.startsWith('+86')) candidates.push(compact.slice(3));
  else if (compact.startsWith('86')) candidates.push(compact.slice(2));
  return candidates.find(c => MAINLAND.test(c)) ?? null;
}
