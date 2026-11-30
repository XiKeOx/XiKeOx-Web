import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Role } from "@/lib/roles";
import {
  canViewScope,
  isOwnScopeOnly,
  matchLogRecord,
  parseLevels,
  parseScopes,
  visibleScopes,
  type LogFilters,
  type LogLevel,
  type LogRecord,
  type LogScope,
} from "@/lib/logs/scopes";
import { ApiError } from "./api";
import { writeAudit } from "./audit";
import { getPool } from "./db";
import { LOG_DIR, LOG_MAX_BYTES, LOG_MAX_FILES, LOG_RETENTION_DAYS, LOG_SCAN_MAX_BYTES } from "./logging/config";
import { aggregateLogRecords, ensureLogDir, listLogFiles, logDirStats, pruneFiles, readLogFileText, scanLogRecords, sinkStatus } from "./logging/sink";
import { getRingRecords, log, ringSummary } from "./logging/logger";
import { readSettings, settingsView, type SettingsMap } from "./settings";
import type { SessionUser } from "./authz";

/* 系统服务: 分级日志查询与导出, 原始文件管理, 健康检查与指标。
   日志与业务审计分离: 本文件只处理磁盘 JSONL, audit_logs 由管理端审计页展示。作者: XiKeOx */

export type LogQueryInput = {
  scope?: string[];
  level?: string;
  from?: string;
  to?: string;
  keyword?: string;
  actorId?: string;
  path?: string;
  page?: number;
  pageSize?: number;
  source?: string;
};

export type LogQueryResult = {
  items: LogRecord[];
  page: number;
  pageSize: number;
  total: number;
  exact: boolean;
  hasMore: boolean;
  scopes: LogScope[];
  source: "live" | "history";
  degraded: boolean;
};

export type LogStatsResult = {
  scopes: LogScope[];
  total: number;
  byScope: Record<string, number>;
  byLevel: Record<string, number>;
  live: { size: number; capacity: number; byScope: Record<string, number>; byLevel: Record<string, number> };
  files: { dir: string; files: number; bytes: number } | null;
  retention: { days: number; maxFiles: number; maxBytes: number };
  degraded: boolean;
  truncated: boolean;
  scannedBytes: number;
};

export type SystemHealthResult = {
  status: "ok" | "degraded";
  version: string;
  node: string;
  runtime: string;
  startedAt: string;
  uptimeSeconds: number;
  database: { ok: boolean; latencyMs: number; error?: string };
  tables: { name: string; rows: number }[];
  logs: { dir: string; files: number; bytes: number; degraded: boolean; error?: string; ring: { size: number; capacity: number }; retention: { days: number; maxFiles: number; maxBytes: number } };
  settings: SettingsMap;
  settingsItems: { key: string; label: string; description: string; type: string; value: boolean }[];
};

export function resolveVisibleLogScopes(role: Role, requested: LogScope[]): LogScope[] {
  const allowed = visibleScopes(role);
  if (requested.length === 0) return allowed;
  const denied = requested.filter(scope => !canViewScope(role, scope));
  if (denied.length > 0) throw new ApiError(403, "无权查看所请求的日志层级");
  return requested.filter(scope => allowed.includes(scope));
}

function parseTime(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : undefined;
}

function buildFilters(user: SessionUser, input: LogQueryInput): LogFilters {
  const scopes = resolveVisibleLogScopes(user.role, parseScopes(input.scope ?? []));
  /* 普通用户强制以本人作为操作者, 不接受客户端传入的他人账号 */
  const actorId = isOwnScopeOnly(user.role) ? user.user_id : input.actorId?.trim() || undefined;
  return {
    scopes,
    levels: parseLevels([input.level]),
    from: parseTime(input.from),
    to: parseTime(input.to),
    keyword: input.keyword?.trim() || undefined,
    actorId,
    path: input.path?.trim() || undefined,
  };
}

const AUDIT_READ_INTERVAL_MS = 60_000;
const readAuditHolder = globalThis as unknown as { __xikeoxLogReadAudit?: Map<string, number> };

/* 读取日志写审计: 同一操作者一分钟内的轮询只留一条, 避免实时跟随淹没审计表 */
async function auditLogRead(user: SessionUser, action: string, detail: Record<string, unknown>): Promise<void> {
  try {
    const map = readAuditHolder.__xikeoxLogReadAudit ?? new Map<string, number>();
    readAuditHolder.__xikeoxLogReadAudit = map;
    if (action === "logs.read") {
      const key = user.user_id + "|logs.read";
      const last = map.get(key) ?? 0;
      if (Date.now() - last < AUDIT_READ_INTERVAL_MS) return;
      map.set(key, Date.now());
    }
    await writeAudit({ actorId: user.user_id, actorRole: user.role, action, targetType: "system_log", detail });
  } catch {
    /* 审计失败不阻断日志读取 */
  }
}

export async function queryLogs(user: SessionUser, input: LogQueryInput): Promise<LogQueryResult> {
  await ensureLogDir();
  const filters = buildFilters(user, input);
  const page = Math.max(Math.floor(input.page ?? 1), 1);
  const pageSize = Math.min(Math.max(Math.floor(input.pageSize ?? 50), 1), 200);
  const source: "live" | "history" = input.source === "live" ? "live" : "history";
  let result: LogQueryResult;
  if (source === "live") {
    const matched = getRingRecords(500, { match: record => matchLogRecord(record, filters) });
    const items = matched.slice((page - 1) * pageSize, page * pageSize);
    result = { items, page, pageSize, total: matched.length, exact: matched.length < 500, hasMore: matched.length > page * pageSize, scopes: filters.scopes ?? [], source, degraded: sinkStatus().degraded };
  } else {
    const scanned = await scanLogRecords(filters, { offset: (page - 1) * pageSize, limit: pageSize });
    result = { items: scanned.records, page, pageSize, total: scanned.total, exact: scanned.exact, hasMore: scanned.hasMore, scopes: filters.scopes ?? [], source, degraded: sinkStatus().degraded };
  }
  await auditLogRead(user, "logs.read", {
    scopes: result.scopes,
    level: filters.levels ?? [],
    keyword: filters.keyword ?? "",
    actorId: filters.actorId ?? "",
    path: filters.path ?? "",
    page,
    pageSize,
    source,
    count: result.items.length,
  });
  return result;
}

export async function logStats(user: SessionUser): Promise<LogStatsResult> {
  await ensureLogDir();
  const scopes = visibleScopes(user.role);
  /* 普通用户的统计同样只覆盖本人记录, 与列表口径一致 */
  const aggregate = await aggregateLogRecords({ scopes, actorId: isOwnScopeOnly(user.role) ? user.user_id : undefined }, { maxBytes: LOG_SCAN_MAX_BYTES });
  const summary = ringSummary();
  const files = user.role === "developer" ? await logDirStats() : null;
  const byScope: Record<string, number> = {};
  const byLevel: Record<string, number> = {};
  const liveByScope: Record<string, number> = {};
  const liveByLevel: Record<string, number> = {};
  for (const scope of scopes) byScope[scope] = aggregate.byScope[scope] ?? 0;
  for (const scope of scopes) liveByScope[scope] = summary.byScope[scope] ?? 0;
  for (const level of ["debug", "info", "warn", "error"] as LogLevel[]) {
    byLevel[level] = aggregate.byLevel[level] ?? 0;
    liveByLevel[level] = summary.byLevel[level] ?? 0;
  }
  return {
    scopes,
    total: aggregate.total,
    byScope,
    byLevel,
    live: { size: summary.size, capacity: summary.capacity, byScope: liveByScope, byLevel: liveByLevel },
    files,
    retention: { days: LOG_RETENTION_DAYS, maxFiles: LOG_MAX_FILES, maxBytes: LOG_MAX_BYTES },
    degraded: sinkStatus().degraded,
    truncated: aggregate.truncated,
    scannedBytes: aggregate.scannedBytes,
  };
}

export type LogExportResult = { filename: string; content: string; count: number; exact: boolean };

export async function exportLogs(user: SessionUser, input: LogQueryInput): Promise<LogExportResult> {
  await ensureLogDir();
  const filters = buildFilters(user, input);
  const scanned = await scanLogRecords(filters, { offset: 0, limit: 5000 });
  const content = scanned.records.map(record => JSON.stringify(record)).join("\n");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  await auditLogRead(user, "logs.export", {
    scopes: filters.scopes ?? [],
    level: filters.levels ?? [],
    keyword: filters.keyword ?? "",
    actorId: filters.actorId ?? "",
    path: filters.path ?? "",
    count: scanned.records.length,
    exact: scanned.exact,
  });
  return { filename: "logs-" + stamp + ".jsonl", content, count: scanned.records.length, exact: scanned.exact };
}

export type LogFileSummary = {
  dir: string;
  files: { name: string; bytes: number; modifiedAt: string }[];
  count: number;
  bytes: number;
  retention: { days: number; maxFiles: number; maxBytes: number };
  degraded: boolean;
  error?: string;
};

export async function listRawLogFiles(user: SessionUser): Promise<LogFileSummary> {
  if (user.role !== "developer") throw new ApiError(403, "仅开发者可以下载原始日志文件");
  await ensureLogDir();
  const files = await listLogFiles();
  const status = sinkStatus();
  return {
    dir: LOG_DIR,
    files,
    count: files.length,
    bytes: files.reduce((sum, file) => sum + file.bytes, 0),
    retention: { days: LOG_RETENTION_DAYS, maxFiles: LOG_MAX_FILES, maxBytes: LOG_MAX_BYTES },
    degraded: status.degraded,
    error: status.error,
  };
}

export async function readRawLogFile(user: SessionUser, name: string): Promise<{ name: string; content: string }> {
  if (user.role !== "developer") throw new ApiError(403, "仅开发者可以下载原始日志文件");
  if (!/^app-\d{4}-\d{2}-\d{2}(\.\d+)?\.log$/.test(name)) throw new ApiError(400, "日志文件名不合法");
  const content = await readLogFileText(name);
  if (content === null) throw new ApiError(404, "日志文件不存在或已过期");
  await auditLogRead(user, "logs.file.read", { name, bytes: Buffer.byteLength(content, "utf8") });
  log.info({ scope: "system", event: "logs.file.read", msg: "原始日志文件已下载", actorId: user.user_id, actorRole: user.role, detail: { name } });
  return { name, content };
}

export async function pruneRawLogs(user: SessionUser): Promise<{ removed: string[]; remaining: number }> {
  if (user.role !== "developer") throw new ApiError(403, "仅开发者可以清理日志文件");
  await ensureLogDir();
  const before = await listLogFiles();
  const removed = await pruneFiles();
  const after = await listLogFiles();
  await auditLogRead(user, "logs.prune", { removed: removed.length, before: before.length, remaining: after.length, retentionDays: LOG_RETENTION_DAYS, maxFiles: LOG_MAX_FILES });
  log.info({ scope: "system", event: "logs.pruned", msg: "按保留策略清理日志文件", actorId: user.user_id, actorRole: user.role, detail: { removed: removed.length, remaining: after.length } });
  return { removed, remaining: after.length };
}

/* 版本号读取: 以运行目录的 package.json 为准, 读取失败回落到环境变量 */
let cachedVersion: string | undefined;

async function appVersion(): Promise<string> {
  if (cachedVersion) return cachedVersion;
  try {
    const raw = await readFile(path.join(process.cwd(), "package.json"), "utf8");
    const parsed = JSON.parse(raw) as { version?: string };
    cachedVersion = parsed.version || "0.0.0";
  } catch {
    cachedVersion = process.env.npm_package_version || "0.0.0";
  }
  return cachedVersion;
}

const COUNTED_TABLES = ["users", "sessions", "tasks", "tickets", "audit_logs", "settings", "notifications", "conversations"];

async function countTables(): Promise<{ name: string; rows: number }[]> {
  const pool = getPool();
  const results = await Promise.all(COUNTED_TABLES.map(async name => {
    try {
      const result = await pool.query("SELECT count(*)::int AS total FROM " + name);
      return { name, rows: Number((result.rows[0] as { total: number }).total) };
    } catch {
      return null;
    }
  }));
  return results.filter((item): item is { name: string; rows: number } => item !== null);
}

export async function systemHealth(): Promise<SystemHealthResult> {
  const startedAt = new Date(Date.now() - process.uptime() * 1000);
  let database = { ok: false, latencyMs: 0, error: undefined as string | undefined };
  let tables: { name: string; rows: number }[] = [];
  const begin = Date.now();
  try {
    await getPool().query("SELECT 1");
    database = { ok: true, latencyMs: Date.now() - begin, error: undefined };
    tables = await countTables();
  } catch (error) {
    database = { ok: false, latencyMs: Date.now() - begin, error: error instanceof Error ? error.message : "数据库不可用" };
  }
  await ensureLogDir();
  const files = await logDirStats();
  const summary = ringSummary();
  const status = sinkStatus();
  const settings = await readSettings();
  const items = await settingsView();
  return {
    status: database.ok && !status.degraded ? "ok" : "degraded",
    version: await appVersion(),
    node: process.version,
    runtime: process.env.NODE_ENV === "production" ? "production" : "development",
    startedAt: startedAt.toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    database,
    tables,
    logs: {
      dir: LOG_DIR,
      files: files.files,
      bytes: files.bytes,
      degraded: status.degraded,
      error: status.error,
      ring: { size: summary.size, capacity: summary.capacity },
      retention: { days: LOG_RETENTION_DAYS, maxFiles: LOG_MAX_FILES, maxBytes: LOG_MAX_BYTES },
    },
    settings,
    settingsItems: items,
  };
}
