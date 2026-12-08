/* 登录尝试限流: 进程内滑动窗口, 同一学号连续失败达到上限后暂时拒绝登录。
   目标是减缓口令猜测, 不替代账号口令策略; 多进程部署时每个进程各自计数。作者: XiKeOx */

type Bucket = { failures: number; windowStart: number; blockedUntil: number };

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const BLOCK_MS = 15 * 60 * 1000;
const MAX_KEYS = 5000;

/* 全局失败窗口: 单个学号计数达到容量上限后不再登记新键, 但所有失败仍计入全局窗口,
   超过阈值时统一暂时拒绝登录, 避免用大量无效学号把单学号计数挤出后无限猜测。 */
const GLOBAL_WINDOW_MS = 60 * 1000;
const GLOBAL_MAX_FAILURES = 120;

const buckets = new Map<string, Bucket>();
const globalBucket = { failures: 0, windowStart: 0 };

function globalGate(now: number): LoginGate {
  if (globalBucket.windowStart && now - globalBucket.windowStart <= GLOBAL_WINDOW_MS && globalBucket.failures >= GLOBAL_MAX_FAILURES) {
    const retryAfter = Math.max(1, Math.ceil((globalBucket.windowStart + GLOBAL_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSeconds: retryAfter };
  }
  return { allowed: true };
}

function recordGlobalFailure(now: number): void {
  if (!globalBucket.windowStart || now - globalBucket.windowStart > GLOBAL_WINDOW_MS) {
    globalBucket.windowStart = now;
    globalBucket.failures = 0;
  }
  globalBucket.failures += 1;
}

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
  const global = globalGate(now);
  if (!global.allowed) return global;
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
  recordGlobalFailure(now);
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
