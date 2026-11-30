import path from "node:path";
import { isLogLevel, type LogLevel } from "@/lib/logs/scopes";

/* 系统日志运行配置: 取值集中在此, 便于与设计细节文档对照; 全部可用环境变量覆盖。作者: XiKeOx */

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

function numberFromEnv(value: string | undefined, fallback: number, minimum: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= minimum ? Math.floor(parsed) : fallback;
}

/* 最低记录级别: 低于该级别的日志直接丢弃 */
export const LOG_LEVEL: LogLevel = isLogLevel(process.env.LOG_LEVEL) ? process.env.LOG_LEVEL : "info";

/* 日志目录: 相对运行目录(通常为 src/), 列入 git 忽略规则 */
export const LOG_DIR = path.resolve(process.cwd(), process.env.LOG_DIR || ".logs");

export const LOG_MAX_BYTES = numberFromEnv(process.env.LOG_MAX_BYTES, DEFAULT_MAX_BYTES, 64 * 1024);
export const LOG_RETENTION_DAYS = numberFromEnv(process.env.LOG_RETENTION_DAYS, 14, 1);
export const LOG_MAX_FILES = numberFromEnv(process.env.LOG_MAX_FILES, 14, 1);
export const LOG_RING_SIZE = numberFromEnv(process.env.LOG_RING_SIZE, 500, 50);
export const LOG_ACCESS = process.env.LOG_ACCESS !== "false";

/* 单条记录上限: 超长消息与堆栈截断后再落盘, 避免单行过大 */
export const LOG_MAX_MESSAGE = 500;
export const LOG_MAX_STACK = 4000;
export const LOG_MAX_PATH = 200;

/* 历史检索单次读取上限: 按新到旧扫描, 达到预算即停止并标记截断 */
export const LOG_SCAN_MAX_BYTES = 16 * 1024 * 1024;
export const LOG_SCAN_MAX_LINES = 200000;

/* 文件命名: app-YYYY-MM-DD.log, 轮转为 app-YYYY-MM-DD.N.log */
export const LOG_FILE_PREFIX = "app-";
export const LOG_FILE_PATTERN = /^app-\d{4}-\d{2}-\d{2}(\.\d+)?\.log$/;

/* 文件名中的日期按东八区切分, 面板展示与轮转口径一致 */
const DISPLAY_OFFSET_MS = 8 * 60 * 60 * 1000;

export function dayKey(date: Date = new Date()): string {
  return new Date(date.getTime() + DISPLAY_OFFSET_MS).toISOString().slice(0, 10);
}

export function logFileName(key: string, index = 0): string {
  return index === 0 ? `${LOG_FILE_PREFIX}${key}.log` : `${LOG_FILE_PREFIX}${key}.${index}.log`;
}

/* 文件名解析: 返回日期与轮转序号, 非法文件名返回 null */
export function parseLogFileName(name: string): { key: string; index: number } | null {
  const matched = LOG_FILE_PATTERN.exec(name);
  if (!matched) return null;
  const key = name.slice(LOG_FILE_PREFIX.length, LOG_FILE_PREFIX.length + 10);
  const indexPart = matched[1];
  return { key, index: indexPart ? Number(indexPart.slice(1)) : 0 };
}
