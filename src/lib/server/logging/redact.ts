import { LOG_MAX_MESSAGE, LOG_MAX_PATH, LOG_MAX_STACK } from "./config";
import type { LogErrorBlock } from "@/lib/logs/scopes";

/* 日志脱敏与截断: 敏感字段一律替换为占位符, 请求体与响应体不落盘。作者: XiKeOx */

/* 命中即脱敏的字段名片段, 大小写不敏感 */
const SENSITIVE_FRAGMENTS = [
  "password",
  "passwd",
  "pwd",
  "token",
  "cookie",
  "authorization",
  "secret",
  "credential",
  "proof",
  "body",
  "hash",
];

const REDACTED = "[已脱敏]";
const TRUNCATED_MARK = "...[截断]";

/* data URL 只保留类型与长度, 送达凭证原文不落盘 */
const DATA_URL = /^data:([\w.+-]+\/[\w.+-]+)?(;base64)?,/;

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  return SENSITIVE_FRAGMENTS.some(fragment => lower.includes(fragment));
}

export function truncateText(value: string, max: number = LOG_MAX_MESSAGE): string {
  return value.length > max ? value.slice(0, max) + TRUNCATED_MARK : value;
}

/* 凭证类字符串: 只记录类型与长度, 便于排查又不泄露原文 */
function redactDataUrl(value: string): string | null {
  const matched = DATA_URL.exec(value);
  if (!matched) return null;
  const mime = matched[1] || "application/octet-stream";
  return `[凭证 ${mime} 长度 ${value.length}]`;
}

export function redactValue(value: unknown, depth = 0, key = ""): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    /* 凭证先按类型与长度记录, 其余敏感字段整体替换 */
    const dataUrl = redactDataUrl(value);
    if (dataUrl) return dataUrl;
    if (key && isSensitiveKey(key)) return REDACTED;
    return truncateText(value);
  }
  if (key && isSensitiveKey(key)) return REDACTED;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Error) return redactError(value);
  if (depth >= 4) return "[层级过深]";
  if (Array.isArray(value)) return value.slice(0, 50).map(item => redactValue(item, depth + 1));
  if (typeof value === "object") {
    const source = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    let count = 0;
    for (const [field, item] of Object.entries(source)) {
      if (count >= 40) { output["..."] = "[字段过多]"; break; }
      output[field] = redactValue(item, depth + 1, field);
      count += 1;
    }
    return output;
  }
  return String(value);
}

/* 异常块: 名称与消息截断, 堆栈单独限制长度, 供开发者展开查看 */
export function redactError(error: unknown): LogErrorBlock | undefined {
  if (!error) return undefined;
  if (error instanceof Error) {
    return {
      name: truncateText(error.name || "Error", 120),
      message: truncateText(error.message || "", LOG_MAX_MESSAGE),
      stack: error.stack ? truncateText(error.stack, LOG_MAX_STACK) : undefined,
    };
  }
  if (typeof error === "string") return { name: "Error", message: truncateText(error) };
  return { name: "Error", message: truncateText(JSON.stringify(redactValue(error)) ?? String(error)) };
}

/* 路径只保留 pathname, 查询串可能携带敏感参数 */
export function sanitizePath(pathname: string | undefined): string | undefined {
  if (!pathname) return undefined;
  const cut = pathname.split("?")[0].split("#")[0];
  return truncateText(cut, LOG_MAX_PATH);
}
