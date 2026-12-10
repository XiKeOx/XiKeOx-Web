/* 系统角色与账号状态: 前后端共用, 不引入服务端依赖。作者: XiKeOx */

export const ROLES = ["user", "reviewer", "admin", "developer"] as const;
export type Role = (typeof ROLES)[number];

export const ACCOUNT_STATUSES = ["active", "disabled"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  user: "普通用户",
  reviewer: "审核员",
  admin: "管理员",
  developer: "开发者",
};

/* 账号管理等级: 数字越大等级越高, 仅用于账号管理, 不等同业务权限 */
export const ROLE_RANK: Record<Role, number> = { user: 1, reviewer: 2, admin: 3, developer: 4 };

export const STAFF_ROLES: Role[] = ["reviewer", "admin", "developer"];
export const ADMIN_ROLES: Role[] = ["admin", "developer"];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function atLeastRole(role: Role, minimum: Role): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

/* 业务能力: 仅普通用户与开发者可以发布求助与接单 */
export function canUseBusiness(role: Role): boolean {
  return role === "user" || role === "developer";
}

/* 当前身份所在工作区文案: 顶栏, 品牌与页脚共用, 避免管理员/开发者看到固定的错误标签 */
export function workspaceLabel(role: Role): string {
  if (role === "admin") return "管理端";
  if (role === "developer") return "开发端";
  if (role === "reviewer") return "审核端";
  return "校内学生互助";
}
