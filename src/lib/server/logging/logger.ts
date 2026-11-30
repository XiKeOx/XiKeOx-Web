import { AsyncLocalStorage } from "node:async_hooks";
import { isRole } from "@/lib/roles";
import {
  LEVEL_RANK,
  ROLE_WRITE_SCOPE,
  ROLE_WRITE_SCOPES,
  type LogErrorBlock,
  type LogLevel,
  type LogRecord,
  type LogScope,
} from "@/lib/logs/scopes";
import { LOG_LEVEL, LOG_MAX_MESSAGE, LOG_RING_SIZE } from "./config";
import { redactError, redactValue, sanitizePath, truncateText } from "./redact";
import { appendLogLine } from "./sink";

/* 结构化日志入口: 级别过滤, 身份层级校验, 环形缓冲与异步落盘。
   记录字段固定为 ts, scope, level, event, requestId, method, path, status, durationMs, actorId, actorRole, msg, error。作者: XiKeOx */

export type LogContext = {
  requestId?: string;
  actorId?: string | null;
  actorRole?: string | null;
  scope?: LogScope;
};

export type LogInput = {
  scope?: LogScope;
  level?: LogLevel;
  event: string;
  msg?: string;
  requestId?: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
  actorId?: string | null;
  actorRole?: string | null;
  error?: unknown;
  detail?: Record<string, unknown>;
};

type Holder = {
  __xikeoxLogContext?: AsyncLocalStorage<LogContext>;
  __xikeoxLogRing?: LogRecord[];
};

const holder = globalThis as unknown as Holder;

/* 请求上下文与环形缓冲挂在全局对象上, 避免多份服务端模块各自持有一份 */
function contextStorage(): AsyncLocalStorage<LogContext> {
  if (!holder.__xikeoxLogContext) holder.__xikeoxLogContext = new AsyncLocalStorage<LogContext>();
  return holder.__xikeoxLogContext;
}

function ring(): LogRecord[] {
  if (!holder.__xikeoxLogRing) holder.__xikeoxLogRing = [];
  return holder.__xikeoxLogRing;
}

export function runWithLogContext<T>(context: LogContext, run: () => Promise<T>): Promise<T> {
  const storage = contextStorage();
  return storage.run({ ...context }, run);
}

export function getLogContext(): LogContext {
  return { ...(contextStorage().getStore() ?? {}) };
}

/* 路由在完成鉴权后补充操作者与层级, 上下文对象按请求隔离 */
export function updateLogContext(patch: LogContext): void {
  const store = contextStorage().getStore();
  if (!store) return;
  if (patch.requestId) store.requestId = patch.requestId;
  if (patch.actorId !== undefined) store.actorId = patch.actorId;
  if (patch.actorRole !== undefined) store.actorRole = patch.actorRole;
  if (patch.scope) store.scope = patch.scope;
}

function buildRecord(input: LogInput, context: LogContext, internal: boolean): LogRecord | null {
  const level: LogLevel = input.level ?? "info";
  if (LEVEL_RANK[level] < LEVEL_RANK[LOG_LEVEL]) return null;
  const actorRole = input.actorRole ?? context.actorRole ?? null;
  const contextScope = input.scope ?? context.scope;
  let scope: LogScope = contextScope ?? "user";
  let adjusted = false;
  if (!internal && actorRole && isRole(actorRole)) {
    const allowed = ROLE_WRITE_SCOPES[actorRole];
    if (!contextScope) scope = ROLE_WRITE_SCOPE[actorRole];
    else if (!allowed.includes(contextScope)) {
      scope = ROLE_WRITE_SCOPE[actorRole];
      adjusted = true;
    }
  }
  const record: LogRecord = {
    ts: new Date().toISOString(),
    scope,
    level,
    event: truncateText(input.event, 120),
    requestId: input.requestId ?? context.requestId,
    method: input.method ? truncateText(input.method.toUpperCase(), 10) : undefined,
    path: sanitizePath(input.path),
    status: typeof input.status === "number" ? input.status : undefined,
    durationMs: typeof input.durationMs === "number" ? Math.round(input.durationMs) : undefined,
    actorId: input.actorId ?? context.actorId ?? null,
    actorRole,
    msg: input.msg ? truncateText(input.msg, LOG_MAX_MESSAGE) : undefined,
    error: redactError(input.error),
  };
  if (input.detail) record.detail = redactValue(input.detail);
  if (adjusted) record.scopeAdjusted = true;
  return record;
}

function pushRing(record: LogRecord): void {
  const items = ring();
  items.push(record);
  if (items.length > LOG_RING_SIZE) items.splice(0, items.length - LOG_RING_SIZE);
}

/* 写入一条日志: 校验层级与角色对应关系, 不匹配时按角色修正并附加标记 */
export function writeLog(input: LogInput, internal = false): void {
  try {
    const context = getLogContext();
    const record = buildRecord(input, context, internal);
    if (!record) return;
    pushRing(record);
    appendLogLine(JSON.stringify(record));
    if (record.scopeAdjusted) {
      writeLog({ scope: "system", level: "warn", event: "log.scope.mismatch", msg: "日志层级与操作角色不匹配, 已按角色修正", actorId: record.actorId ?? null, actorRole: record.actorRole ?? null, detail: { requested: input.scope, applied: record.scope, event: input.event } }, true);
    }
  } catch (error) {
    /* 日志自身故障不允许影响业务请求 */
    console.warn("[logs] 写入日志失败:", error instanceof Error ? error.message : String(error));
  }
}

export const log = {
  debug: (input: LogInput) => writeLog({ ...input, level: "debug" }),
  info: (input: LogInput) => writeLog({ ...input, level: "info" }),
  warn: (input: LogInput) => writeLog({ ...input, level: "warn" }),
  error: (input: LogInput) => writeLog({ ...input, level: "error" }),
};

/* 未捕获异常: 单独记为系统级错误, 附带请求编号与堆栈 */
export function logUnhandled(error: unknown, detail: { requestId?: string; method?: string; path?: string; status?: number } = {}): void {
  writeLog({
    scope: "system",
    level: "error",
    event: "unhandled.error",
    msg: error instanceof Error ? error.message : "未捕获异常",
    requestId: detail.requestId,
    method: detail.method,
    path: detail.path,
    status: detail.status,
    error,
  }, true);
}

/* 实时视图数据源: 返回环形缓冲内最新记录, 新到旧 */
export function getRingRecords(limit = LOG_RING_SIZE, filters?: { match?: (record: LogRecord) => boolean }): LogRecord[] {
  const items = ring();
  const output: LogRecord[] = [];
  for (let index = items.length - 1; index >= 0 && output.length < limit; index -= 1) {
    const record = items[index];
    if (filters?.match && !filters.match(record)) continue;
    output.push(record);
  }
  return output;
}

/* 供健康检查与统计使用: 环形缓冲按层级与级别聚合 */
export function ringSummary(): { size: number; capacity: number; byScope: Record<string, number>; byLevel: Record<string, number>; lastError?: LogRecord } {
  const items = ring();
  const byScope: Record<string, number> = {};
  const byLevel: Record<string, number> = {};
  let lastError: LogRecord | undefined;
  for (const record of items) {
    byScope[record.scope] = (byScope[record.scope] ?? 0) + 1;
    byLevel[record.level] = (byLevel[record.level] ?? 0) + 1;
    if (record.level === "error") lastError = record;
  }
  return { size: items.length, capacity: LOG_RING_SIZE, byScope, byLevel, lastError };
}

/* 保留类型导出, 供路由与服务层构造记录时复用 */
export type { LogErrorBlock, LogLevel, LogRecord, LogScope };
