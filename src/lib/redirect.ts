import type { Role } from "./roles";

/* 登录与改密后的站内回跳规则: 只接受白名单前缀, 并按角色收窄管理端与业务端。
   服务端与客户端共用同一份实现, 避免两条路径的判定不一致。作者: XiKeOx */

export const RETURNABLE_PREFIXES = ["/tasks", "/my-tasks", "/tickets", "/notifications", "/messages", "/profile", "/settings", "/admin", "/appeal"] as const;

/* 只允许站内路径: 必须/开头, 不得是协议相对地址, 且命中白名单前缀 */
export function safeNextPath(raw: unknown): string {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//")) return "";
  const path = raw.split("?")[0];
  return RETURNABLE_PREFIXES.some(prefix => path === prefix || path.startsWith(prefix + "/")) ? raw : "";
}

/* 按页面类型收窄: 管理端只给非普通用户, 求助大厅与我的求助只给业务角色, 其余页面所有角色都可回跳 */
export function nextPathForRole(raw: unknown, role: Role): string {
  const target = safeNextPath(raw);
  if (!target) return "";
  const path = target.split("?")[0];
  const adminPath = path === "/admin" || path.startsWith("/admin/");
  const taskPath = path === "/tasks" || path.startsWith("/tasks/") || path === "/my-tasks" || path.startsWith("/my-tasks/");
  if (adminPath && role === "user") return "";
  if (taskPath && role !== "user" && role !== "developer") return "";
  return target;
}
