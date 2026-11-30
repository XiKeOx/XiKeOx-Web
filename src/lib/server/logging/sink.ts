import { appendFileSync, existsSync } from "node:fs";
import { appendFile, mkdir, readdir, readFile, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { matchLogRecord, type LogFilters, type LogRecord } from "@/lib/logs/scopes";
import {
  LOG_DIR,
  LOG_FILE_PATTERN,
  LOG_MAX_BYTES,
  LOG_MAX_FILES,
  LOG_RETENTION_DAYS,
  LOG_SCAN_MAX_BYTES,
  LOG_SCAN_MAX_LINES,
  dayKey,
  logFileName,
  parseLogFileName,
} from "./config";

/* 日志落盘: 按天追加, 超过阈值轮转, 启动与轮转时清理过期文件。
   写入异步批处理, 不阻塞请求; 目录不可写时降级为控制台与内存缓冲, 同一天只告警一次。作者: XiKeOx */

export type LogFileInfo = { name: string; bytes: number; modifiedAt: string };

export type LogScanResult = {
  records: LogRecord[];
  total: number;
  exact: boolean;
  hasMore: boolean;
  scannedBytes: number;
  scannedLines: number;
};

export type SinkStatus = { dir: string; writable: boolean; degraded: boolean; error?: string; dropped: number };

type SinkState = {
  ready: Promise<void> | null;
  degraded: boolean;
  error?: string;
  warnDay?: string;
  retryAt: number;
  currentDay?: string;
  currentBytes: number;
  queue: string[];
  flushing: boolean;
  timer?: NodeJS.Timeout;
  dropped: number;
  cleanedDay?: string;
  exitBound: boolean;
};

const QUEUE_LIMIT = 5000;
const RETRY_DELAY_MS = 60_000;

const holder = globalThis as unknown as { __xikeoxLogSink?: SinkState };

function state(): SinkState {
  if (!holder.__xikeoxLogSink) {
    holder.__xikeoxLogSink = { ready: null, degraded: false, retryAt: 0, currentBytes: 0, queue: [], flushing: false, dropped: 0, exitBound: false };
  }
  return holder.__xikeoxLogSink;
}

async function sizeOf(file: string): Promise<number> {
  try {
    return (await stat(file)).size;
  } catch {
    return 0;
  }
}

/* 文件名排序: 先按日期, 再按轮转序号, 数字升序 */
function compareFileNames(a: string, b: string): number {
  const left = parseLogFileName(a);
  const right = parseLogFileName(b);
  if (!left || !right) return a.localeCompare(b);
  if (left.key !== right.key) return left.key < right.key ? -1 : 1;
  return left.index - right.index;
}

async function initSink(s: SinkState): Promise<void> {
  await mkdir(LOG_DIR, { recursive: true });
  const day = dayKey();
  s.currentDay = day;
  s.currentBytes = await sizeOf(path.join(LOG_DIR, logFileName(day)));
  await cleanup(s, day, true);
  s.degraded = false;
  s.error = undefined;
}

function degrade(s: SinkState, error: unknown): void {
  s.degraded = true;
  s.error = error instanceof Error ? error.message : String(error);
  s.retryAt = Date.now() + RETRY_DELAY_MS;
  const day = dayKey();
  if (s.warnDay !== day) {
    s.warnDay = day;
    console.warn("[logs] 日志目录不可写, 已降级为控制台与内存缓冲:", s.error);
  }
}

/* 清理过期与超量文件: 保留天数与保留文件数先到先清理, 每天最多执行一次 */
async function cleanup(s: SinkState, day: string, force = false): Promise<void> {
  if (!force && s.cleanedDay === day) return;
  s.cleanedDay = day;
  try {
    await pruneFiles(day);
  } catch {
    /* 清理失败不影响写入, 下次轮转或次日重试 */
  }
}

/* 轮转: 当前文件改名为 app-YYYY-MM-DD.N.log, 序号取未占用的最小值 */
async function rotate(s: SinkState, day: string): Promise<void> {
  const base = path.join(LOG_DIR, logFileName(day));
  let index = 1;
  while (existsSync(path.join(LOG_DIR, logFileName(day, index)))) index += 1;
  await rename(base, path.join(LOG_DIR, logFileName(day, index)));
  s.currentBytes = 0;
  await cleanup(s, day, true);
}

async function flush(s: SinkState): Promise<void> {
  if (s.flushing) return;
  s.flushing = true;
  try {
    while (s.queue.length > 0) {
      if (Date.now() < s.retryAt) return;
      if (!s.ready) {
        s.ready = initSink(s);
        s.ready.catch(() => { s.ready = null; });
      }
      try {
        await s.ready;
      } catch (error) {
        s.ready = null;
        degrade(s, error);
        return;
      }
      const day = dayKey();
      if (day !== s.currentDay) {
        s.currentDay = day;
        s.currentBytes = await sizeOf(path.join(LOG_DIR, logFileName(day)));
        await cleanup(s, day, true);
      }
      const batch = s.queue.splice(0, s.queue.length);
      const chunk = batch.join("");
      const bytes = Buffer.byteLength(chunk, "utf8");
      try {
        if (s.currentBytes > 0 && s.currentBytes + bytes > LOG_MAX_BYTES) await rotate(s, day);
        await appendFile(path.join(LOG_DIR, logFileName(day)), chunk, "utf8");
        s.currentBytes += bytes;
        s.degraded = false;
        s.error = undefined;
      } catch (error) {
        /* 落盘失败时丢弃本批, 内存环形缓冲仍然保留记录, 避免队列无限增长 */
        degrade(s, error);
        return;
      }
    }
  } finally {
    s.flushing = false;
  }
}

function schedule(s: SinkState): void {
  if (s.timer) return;
  s.timer = setTimeout(() => {
    s.timer = undefined;
    void flush(s);
  }, 25);
  s.timer.unref?.();
}

/* 进程退出时同步写出剩余队列, 避免最后几条丢失 */
function bindExit(s: SinkState): void {
  if (s.exitBound) return;
  s.exitBound = true;
  process.once("exit", () => {
    if (s.queue.length === 0) return;
    try {
      appendFileSync(path.join(LOG_DIR, logFileName(s.currentDay ?? dayKey())), s.queue.join(""), "utf8");
      s.queue = [];
    } catch {
      /* 退出阶段不再处理故障 */
    }
  });
}

export function appendLogLine(line: string): void {
  const s = state();
  bindExit(s);
  s.queue.push(line + "\n");
  if (s.queue.length > QUEUE_LIMIT) {
    const overflow = s.queue.length - QUEUE_LIMIT;
    s.queue.splice(0, overflow);
    s.dropped += overflow;
  }
  schedule(s);
}

export function sinkStatus(): SinkStatus {
  const s = state();
  return { dir: LOG_DIR, writable: !s.degraded, degraded: s.degraded, error: s.error, dropped: s.dropped };
}

/* 启动日志目录: 幂等, 首次调用创建目录并清理过期文件 */
export async function ensureLogDir(): Promise<void> {
  const s = state();
  if (!s.ready) {
    s.ready = initSink(s);
    s.ready.catch(() => { s.ready = null; });
  }
  try {
    await s.ready;
  } catch (error) {
    degrade(s, error);
  }
}

export async function listLogFiles(): Promise<LogFileInfo[]> {
  let names: string[];
  try {
    names = await readdir(LOG_DIR);
  } catch {
    return [];
  }
  const files: LogFileInfo[] = [];
  for (const name of names) {
    if (!LOG_FILE_PATTERN.test(name)) continue;
    try {
      const info = await stat(path.join(LOG_DIR, name));
      if (!info.isFile()) continue;
      files.push({ name, bytes: info.size, modifiedAt: info.mtime.toISOString() });
    } catch {
      /* 读取期间被删除时忽略 */
    }
  }
  return files.sort((a, b) => compareFileNames(b.name, a.name));
}

/* 按保留策略清理: 超过保留天数或超过保留文件数的先删除 */
export async function pruneFiles(today: string = dayKey()): Promise<string[]> {
  const files = await listLogFiles();
  /* 保留期按文件名日期计算, 与轮转口径一致 */
  const cutoff = new Date(Date.parse(today + "T00:00:00Z") - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const removed: string[] = [];
  files.forEach((file, index) => {
    const info = parseLogFileName(file.name);
    if (!info) return;
    if (info.key < cutoff || index >= LOG_MAX_FILES) removed.push(file.name);
  });
  const deleted: string[] = [];
  for (const name of removed) {
    try {
      await unlink(path.join(LOG_DIR, name));
      deleted.push(name);
    } catch {
      /* 删除失败保留到下一次清理 */
    }
  }
  return deleted;
}

export async function logDirStats(): Promise<{ dir: string; files: number; bytes: number }> {
  const files = await listLogFiles();
  return { dir: LOG_DIR, files: files.length, bytes: files.reduce((sum, file) => sum + file.bytes, 0) };
}

/* 读取单个日志文件原文: 文件名白名单校验, 拒绝路径分隔符与上级目录 */
export async function readLogFileText(name: string): Promise<string | null> {
  if (!LOG_FILE_PATTERN.test(name)) return null;
  const target = path.resolve(LOG_DIR, name);
  if (path.dirname(target) !== path.resolve(LOG_DIR)) return null;
  try {
    return await readFile(target, "utf8");
  } catch {
    return null;
  }
}

function parseLine(line: string): LogRecord | null {
  if (!line.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(line) as LogRecord;
    return parsed && typeof parsed === "object" && typeof parsed.ts === "string" ? parsed : null;
  } catch {
    return null;
  }
}

/* 历史检索: 按文件从新到旧, 文件内从后往前扫描; 命中总数在读取预算内为精确值 */
export async function scanLogRecords(
  filters: LogFilters,
  options: { offset?: number; limit?: number; maxBytes?: number; maxLines?: number } = {},
): Promise<LogScanResult> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 5000);
  const offset = Math.max(options.offset ?? 0, 0);
  const maxBytes = options.maxBytes ?? LOG_SCAN_MAX_BYTES;
  const maxLines = options.maxLines ?? LOG_SCAN_MAX_LINES;
  const files = await listLogFiles();
  const records: LogRecord[] = [];
  let total = 0;
  let scannedBytes = 0;
  let scannedLines = 0;
  let exact = true;
  for (const file of files) {
    if (exact === false) break;
    let content: string;
    try {
      content = await readFile(path.join(LOG_DIR, file.name), "utf8");
    } catch {
      continue;
    }
    scannedBytes += Buffer.byteLength(content, "utf8");
    const lines = content.split("\n");
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const line = lines[index];
      if (!line) continue;
      scannedLines += 1;
      if (scannedBytes > maxBytes || scannedLines > maxLines) {
        exact = false;
        break;
      }
      const record = parseLine(line);
      if (!record || !matchLogRecord(record, filters)) continue;
      total += 1;
      if (total > offset && records.length < limit) records.push(record);
    }
  }
  /* 命中总数在预算内为精确值, 达到读取预算时标记为下限并保留翻页能力 */
  const hasMore = exact ? total > offset + records.length : records.length >= limit;
  return { records, total, exact, hasMore, scannedBytes, scannedLines };
}

export type LogAggregate = {
  total: number;
  byScope: Record<string, number>;
  byLevel: Record<string, number>;
  scannedBytes: number;
  scannedLines: number;
  truncated: boolean;
};

/* 统计: 在全量历史上按筛选条件计数, 达到读取预算即停止并标记截断 */
export async function aggregateLogRecords(
  filters: LogFilters,
  options: { maxBytes?: number; maxLines?: number } = {},
): Promise<LogAggregate> {
  const maxBytes = options.maxBytes ?? LOG_SCAN_MAX_BYTES;
  const maxLines = options.maxLines ?? LOG_SCAN_MAX_LINES;
  const files = await listLogFiles();
  const byScope: Record<string, number> = {};
  const byLevel: Record<string, number> = {};
  let total = 0;
  let scannedBytes = 0;
  let scannedLines = 0;
  let truncated = false;
  for (const file of files) {
    if (truncated) break;
    let content: string;
    try {
      content = await readFile(path.join(LOG_DIR, file.name), "utf8");
    } catch {
      continue;
    }
    scannedBytes += Buffer.byteLength(content, "utf8");
    for (const line of content.split("\n")) {
      if (!line) continue;
      scannedLines += 1;
      if (scannedBytes > maxBytes || scannedLines > maxLines) {
        truncated = true;
        break;
      }
      const record = parseLine(line);
      if (!record || !matchLogRecord(record, filters)) continue;
      total += 1;
      byScope[record.scope] = (byScope[record.scope] ?? 0) + 1;
      byLevel[record.level] = (byLevel[record.level] ?? 0) + 1;
    }
  }
  return { total, byScope, byLevel, scannedBytes, scannedLines, truncated };
}
