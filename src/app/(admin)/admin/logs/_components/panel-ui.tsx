"use client";

/* 管理端日志与系统页共用的小工具: 时间与容量格式化, 下载封装。作者: XiKeOx */

const SHANGHAI_OFFSET = "+08:00";

/* 统一展示格式: yyyy-MM-dd HH:mm:ss+08:00 */
export function formatDateTime(value?: string | number | null): string {
  if (value === undefined || value === null || value === "") return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type: string) => parts.find(part => part.type === type)?.value ?? "00";
  return `${pick("year")}-${pick("month")}-${pick("day")} ${pick("hour")}:${pick("minute")}:${pick("second")}${SHANGHAI_OFFSET}`;
}

/* 时间输入框回填格式: yyyy-MM-ddTHH:mm, 按本地时区 */
export function toDateTimeInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
}

export function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "-";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const parts: string[] = [];
  if (days > 0) parts.push(days + " 天");
  if (hours > 0) parts.push(hours + " 小时");
  parts.push(minutes + " 分");
  return parts.join(" ");
}

/* 下载响应: 校验状态后交给浏览器保存, 失败时抛出服务端消息 */
export async function downloadResponse(response: Response, fallbackName: string): Promise<string> {
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(body?.message ?? "下载未完成, 请稍后重试");
  }
  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const matched = /filename="([^"]+)"/.exec(disposition);
  const filename = matched?.[1] ?? fallbackName;
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(href);
  return filename;
}

/* 错误文案: AdminApiError 与普通异常都能给出可读提示 */
export function describeError(error: unknown, fallback = "操作未完成, 请稍后重试"): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
