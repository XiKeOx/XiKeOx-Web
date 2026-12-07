import type { Role } from "../roles";

/* 系统日志的身份层级与可见范围: 前后端共用, 层级定义与裁剪规则集中在此, 不在页面内硬编码。作者: XiKeOx */

export const LOG_SCOPES = ["system", "admin", "review", "business", "user"] as const;
export type LogScope = (typeof LOG_SCOPES)[number];

/* 层级序: 数字越大身份越高, 高身份可查看同级与更低层级 */
export const SCOPE_RANK: Record<LogScope, number> = { system: 5, admin: 4, review: 3, business: 2, user: 1 };

export const SCOPE_LABELS: Record<LogScope, string> = {
  system: "系统级",
  admin: "管理级",
  review: "审核级",
  business: "业务级",
  user: "用户级",
};

export const SCOPE_HINTS: Record<LogScope, string> = {
  system: "运行环境, 进程, 数据库, 未捕获异常",
  admin: "账号启停, 角色调整, 口令重置, 任务治理",
  review: "任务审核, 举报认定, 违规下架",
  business: "发布, 接单, 进度, 确认, 取消",
  user: "注册, 登录, 登出, 改密, 工单, 私信",
};

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export const LEVEL_RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

export const LEVEL_LABELS: Record<LogLevel, string> = { debug: "调试", info: "信息", warn: "警告", error: "错误" };

/* 角色可见的最高层级: 开发者全部, 管理员管理及以下, 审核员审核及以下, 普通用户业务及以下 */
export const ROLE_VIEW_CAP: Record<Role, LogScope> = {
  developer: "system",
  admin: "admin",
  reviewer: "review",
  user: "business",
};

/* 角色操作默认产生的层级: 开发者系统级, 管理员管理级, 审核员审核级, 普通用户默认用户级 */
export const ROLE_WRITE_SCOPE: Record<Role, LogScope> = {
  developer: "system",
  admin: "admin",
  reviewer: "review",
  user: "user",
};

/* 角色允许写入的层级: 普通用户按事件性质取业务级或用户级 */
export const ROLE_WRITE_SCOPES: Record<Role, LogScope[]> = {
  developer: ["system"],
  admin: ["admin"],
  reviewer: ["review"],
  user: ["business", "user"],
};

/* 脱敏后仍保留的错误块, 详情展开时展示 */
export type LogErrorBlock = { name: string; message: string; stack?: string };

/* 单条日志的落盘结构: ts, scope, level, event 必填, 其余字段按采集点补齐 */
export type LogRecord = {
  ts: string;
  scope: LogScope;
  level: LogLevel;
  event: string;
  requestId?: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
  actorId?: string | null;
  actorRole?: string | null;
  msg?: string;
  error?: LogErrorBlock;
  [key: string]: unknown;
};

/* 面板与接口共用的筛选条件, 时间用毫秒时间戳 */
export type LogFilters = {
  scopes?: LogScope[];
  levels?: LogLevel[];
  from?: number;
  to?: number;
  keyword?: string;
  actorId?: string;
  path?: string;
};

export function isLogScope(value: unknown): value is LogScope {
  return typeof value === "string" && (LOG_SCOPES as readonly string[]).includes(value);
}

export function isLogLevel(value: unknown): value is LogLevel {
  return typeof value === "string" && (LOG_LEVELS as readonly string[]).includes(value);
}

/* 请求参数里的层级: 逗号分隔或重复出现都接受, 去重后按层级序从高到低返回 */
export function parseScopes(values: (string | null | undefined)[]): LogScope[] {
  const found = new Set<LogScope>();
  for (const value of values) {
    if (!value) continue;
    for (const part of value.split(",")) {
      const trimmed = part.trim();
      if (isLogScope(trimmed)) found.add(trimmed);
    }
  }
  return LOG_SCOPES.filter(scope => found.has(scope));
}

export function parseLevels(values: (string | null | undefined)[]): LogLevel[] {
  const found = new Set<LogLevel>();
  for (const value of values) {
    if (!value) continue;
    for (const part of value.split(",")) {
      const trimmed = part.trim();
      if (isLogLevel(trimmed)) found.add(trimmed);
    }
  }
  return LOG_LEVELS.filter(level => found.has(level));
}

/* 角色可见的层级范围, 由高到低; 服务端裁剪与页面标签都以此为唯一来源 */
export function visibleScopes(role: Role): LogScope[] {
  const cap = SCOPE_RANK[ROLE_VIEW_CAP[role]];
  return LOG_SCOPES.filter(scope => SCOPE_RANK[scope] <= cap);
}

export function canViewScope(role: Role, scope: LogScope): boolean {
  return SCOPE_RANK[scope] <= SCOPE_RANK[ROLE_VIEW_CAP[role]];
}

/* 普通用户只能读取本人记录, 服务端强制以会话账号覆盖操作者 */
export function isOwnScopeOnly(role: Role): boolean {
  return role === "user";
}

/* 日志记录是否命中筛选条件; 服务端历史检索与前端实时视图共用同一份判定 */
export function matchLogRecord(record: LogRecord, filters: LogFilters): boolean {
  if (filters.scopes && filters.scopes.length > 0 && !filters.scopes.includes(record.scope)) return false;
  if (filters.levels && filters.levels.length > 0 && !filters.levels.includes(record.level)) return false;
  const time = Date.parse(record.ts);
  if (typeof filters.from === "number" && Number.isFinite(time) && time < filters.from) return false;
  if (typeof filters.to === "number" && Number.isFinite(time) && time > filters.to) return false;
  const keyword = filters.keyword?.trim().toLowerCase();
  if (keyword) {
    const haystack = [record.msg, record.event, record.requestId, record.path, record.actorId, record.actorRole]
      .filter(value => typeof value === "string" && value.length > 0)
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(keyword)) return false;
  }
  if (filters.actorId?.trim()) {
    const actor = filters.actorId.trim().toLowerCase();
    if (!String(record.actorId ?? "").toLowerCase().includes(actor)) return false;
  }
  if (filters.path?.trim()) {
    const target = filters.path.trim().toLowerCase();
    if (!String(record.path ?? "").toLowerCase().includes(target)) return false;
  }
  return true;
}
