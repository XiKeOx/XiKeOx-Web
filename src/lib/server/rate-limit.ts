/* 登录尝试限流: 进程内滑动窗口, 同一学号连续失败达到上限后暂时拒绝登录。
   目标是减缓口令猜测, 不替代账号口令策略; 多进程部署时每个进程各自计数。作者: XiKeOx */

type Bucket = { failures: number; windowStart: number; blockedUntil: number };

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const BLOCK_MS = 15 * 60 * 1000;
const MAX_KEYS = 5000;

const buckets = new Map<string, Bucket>();

/* 过期条目按时间清理, 避免长时间运行后 Map 无限增长 */
/* 只清理已经失效的条目: 仍在封禁期或仍在统计窗口内的记录不能被容量策略挤掉, 否则封禁可以被新键冲散 */
function prune(now: number): void {
  if (buckets.size < MAX_KEYS) return;
  for (const [key, bucket] of buckets) {
    if (bucket.blockedUntil <= now && now - bucket.windowStart > WINDOW_MS) buckets.delete(key);
  }
}

export type LoginGate = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export function loginGate(userId: string): LoginGate {
  const now = Date.now();
  const bucket = buckets.get(userId);
  if (!bucket) return { allowed: true };
  if (bucket.blockedUntil > now) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((bucket.blockedUntil - now) / 1000)) };
  }
  return { allowed: true };
}

export function recordLoginFailure(userId: string): void {
  const now = Date.now();
  prune(now);
  const bucket = buckets.get(userId);
  if (!bucket || now - bucket.windowStart > WINDOW_MS) {
    /* 容量已满时不再为新键建立记录, 保证内存上限, 但不影响已有封禁 */
    if (buckets.size >= MAX_KEYS) return;
    buckets.set(userId, { failures: 1, windowStart: now, blockedUntil: 0 });
    return;
  }
  bucket.failures += 1;
  if (bucket.failures >= MAX_FAILURES) {
    bucket.blockedUntil = now + BLOCK_MS;
    bucket.failures = 0;
    bucket.windowStart = now;
  }
}

export function clearLoginFailures(userId: string): void {
  buckets.delete(userId);
}

/* 供运维排查: 当前被暂时拦截的账号数量, 不返回账号本身 */
export function blockedLoginCount(): number {
  const now = Date.now();
  let count = 0;
  for (const bucket of buckets.values()) if (bucket.blockedUntil > now) count += 1;
  return count;
}
