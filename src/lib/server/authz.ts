import { ApiError } from "./api";
import { currentUser } from "./auth";
import { ROLE_LABELS, type Role, atLeastRole } from "../roles";
import type { User } from "../tasks";

/* 服务层鉴权: 所有页面与接口的权限判定都从这里进入, 页面隐藏不作为安全边界。作者: XiKeOx */

export type SessionUser = User;

export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) throw new ApiError(401, "登录状态已失效，请先登录");
  return user;
}

/* 受限会话只允许访问申诉, 本人工单与通知; 业务接口必须通过此函数校验账号状态 */
export async function requireActiveUser(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.status !== "active") throw new ApiError(403, "账号已停用，仅可提交申诉与查看本人信息");
  return user;
}

export async function requireRole(...roles: Role[]): Promise<SessionUser> {
  const user = await requireActiveUser();
  if (!roles.includes(user.role)) throw new ApiError(403, "无权执行此操作");
  return user;
}

export function requireStaff(): Promise<SessionUser> {
  return requireRole("reviewer", "admin", "developer");
}

export function requireAdmin(): Promise<SessionUser> {
  return requireRole("admin", "developer");
}

export function requireDeveloper(): Promise<SessionUser> {
  return requireRole("developer");
}

/* 等级判断: 用于账号管理场景, 目标账号等级必须低于操作者 */
export function assertHigherRole(actor: SessionUser, targetRole: Role): void {
  if (!atLeastRole(actor.role, "admin")) throw new ApiError(403, "无权管理账号");
  if (atLeastRole(targetRole, actor.role)) {
    throw new ApiError(403, "不能操作同级或更高等级的账号");
  }
}

export function roleLabel(role: Role): string {
  return ROLE_LABELS[role];
}
