// 可信认证适配器边界（DEC-005 未决：真实供应商未选）。适配器只输出已验证的内部 accountId；
// 客户端自报的 X-Account-Id 等头永远不被读取。本切片不提供任何生产适配器实现。
export interface VerifiedIdentity {
  accountId: string;
}
export interface AuthAdapter {
  /** 返回 null 表示凭证无效、过期或已撤销 → 401。 */
  verify(token: string): Promise<VerifiedIdentity | null>;
}
/** 严格解析 "Bearer <token>"；缺失、格式错误或重复的 Authorization 头一律视为无凭证。 */
export function bearerToken(header: unknown): string | undefined {
  if (typeof header !== 'string') return undefined;
  const m = /^Bearer ([A-Za-z0-9\-._~+/]+=*)$/.exec(header);
  return m ? m[1]! : undefined;
}
