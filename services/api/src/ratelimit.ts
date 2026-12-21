// 登录失败与注册被拒的限流（DEC-034）：进程内计数，按归一化手机号（10 分钟 5 次）与来源 IP（10 分钟 30 次）分别计；
// 窗口从第一次失败起固定 10 分钟；进程重启清零。时钟可注入，测试用它拨过窗口而不是等待。
export interface RateLimitPolicy {
  phoneFailures: number;
  ipFailures: number;
  windowMs: number;
}

export const DEFAULT_RATE_LIMIT: RateLimitPolicy = { phoneFailures: 5, ipFailures: 30, windowMs: 10 * 60_000 };

export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly policy: RateLimitPolicy = DEFAULT_RATE_LIMIT,
    private readonly now: () => number = Date.now,
  ) {}

  /** 已达到阈值时返回距窗口结束的毫秒数（两种计数都受限时取较晚结束者），否则 null。 */
  limited(phone: string, ip: string): number | null {
    const byPhone = this.remaining(`phone:${phone}`, this.policy.phoneFailures);
    const byIp = this.remaining(`ip:${ip}`, this.policy.ipFailures);
    if (byPhone === null && byIp === null) return null;
    return Math.max(byPhone ?? 0, byIp ?? 0);
  }

  /** 记一次失败（401 的登录、403 的注册）：两种计数各加一。 */
  record(phone: string, ip: string): void {
    const t = this.now();
    for (const key of [`phone:${phone}`, `ip:${ip}`]) {
      const list = this.live(key, t);
      list.push(t);
      this.hits.set(key, list);
    }
  }

  reset(): void {
    this.hits.clear();
  }

  private live(key: string, now: number): number[] {
    const list = (this.hits.get(key) ?? []).filter(t => now - t < this.policy.windowMs);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    return list;
  }

  private remaining(key: string, limit: number): number | null {
    const now = this.now();
    const list = this.live(key, now);
    return list.length >= limit ? list[0]! + this.policy.windowMs - now : null;
  }
}
