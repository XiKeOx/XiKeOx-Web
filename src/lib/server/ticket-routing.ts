/* 工单路由与可见性判定: 类型, 状态, 处理角色, 关联对象与消息可见范围集中在此处。
   页面与接口共用同一套规则, 页面隐藏不作为权限边界。作者: XiKeOx */

import { ApiError } from "./api";
import type { Role } from "../roles";
import type { User } from "../tasks";

/* 工单类型: 举报, 账号申诉, 求助争议, 认证申请, 系统反馈 */
export const TICKET_TYPES = ["report", "appeal", "dispute", "verify", "feedback"] as const;
export type TicketType = (typeof TICKET_TYPES)[number];

export const TICKET_TYPE_LABELS: Record<TicketType, string> = {
  report: "举报",
  appeal: "账号申诉",
  dispute: "求助争议",
  verify: "认证申请",
  feedback: "系统反馈",
};

export const TICKET_STATUSES = ["待受理", "处理中", "待补充", "已解决", "已关闭", "已驳回", "已撤销"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_TARGET_TYPES = ["task", "user", "page"] as const;
export type TicketTargetType = (typeof TICKET_TARGET_TYPES)[number];

export const TICKET_MESSAGE_VISIBILITIES = ["public", "internal", "system"] as const;
export type TicketMessageVisibility = (typeof TICKET_MESSAGE_VISIBILITIES)[number];

/* 优先级取值与默认值, 默认值由类型决定, 处理人可在提交时显式指定 */
export const TICKET_PRIORITIES = ["低", "普通", "高", "紧急"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

/* 终态与未结束: 已驳回与已撤销为终态, 已关闭为终态; 已解决仍可关闭或重新打开, 因此算未结束 */
export const TERMINAL_STATUSES: TicketStatus[] = ["已关闭", "已驳回", "已撤销"];
export const CANCELABLE_STATUSES: TicketStatus[] = ["待受理", "处理中", "待补充"];
export const TRANSFERABLE_STATUSES: TicketStatus[] = ["待受理", "处理中", "待补充"];
/* 提交人可复制的本人工单: 已解决与终态, 仍在受理中的工单应先继续处理 */
export const COPYABLE_OWN_STATUSES: TicketStatus[] = ["已解决", "已关闭", "已驳回", "已撤销"];

/* 可接管的角色: 管理员与开发者可越过认领人直接处置 */
const TAKEOVER_ROLES: Role[] = ["admin", "developer"];

/* 类型到处理角色: 也是可见范围, 队列按此裁剪 */
const TYPE_HANDLER_ROLES: Record<TicketType, Role[]> = {
  report: ["reviewer", "admin", "developer"],
  appeal: ["admin", "developer"],
  dispute: ["admin", "developer"],
  verify: ["reviewer", "developer"],
  feedback: ["developer"],
};

const TYPE_DEFAULT_PRIORITY: Record<TicketType, TicketPriority> = {
  report: "普通",
  appeal: "高",
  dispute: "高",
  verify: "普通",
  feedback: "低",
};

/* 关联对象规则: 认证与申诉固定指向提交人账号, 反馈允许不关联对象 */
export type TicketTargetRule = { required: boolean; types: TicketTargetType[] };

const TARGET_RULES: Record<TicketType, TicketTargetRule> = {
  report: { required: true, types: ["task", "user"] },
  appeal: { required: true, types: ["user"] },
  dispute: { required: true, types: ["task"] },
  verify: { required: true, types: ["user"] },
  feedback: { required: false, types: ["page"] },
};

export function isTicketType(value: unknown): value is TicketType {
  return typeof value === "string" && (TICKET_TYPES as readonly string[]).includes(value);
}

export function isTicketStatus(value: unknown): value is TicketStatus {
  return typeof value === "string" && (TICKET_STATUSES as readonly string[]).includes(value);
}

export function isTicketTargetType(value: unknown): value is TicketTargetType {
  return typeof value === "string" && (TICKET_TARGET_TYPES as readonly string[]).includes(value);
}

export function isTicketPriority(value: unknown): value is TicketPriority {
  return typeof value === "string" && (TICKET_PRIORITIES as readonly string[]).includes(value);
}

export function isTicketMessageVisibility(value: unknown): value is TicketMessageVisibility {
  return typeof value === "string" && (TICKET_MESSAGE_VISIBILITIES as readonly string[]).includes(value);
}

export function isTerminalStatus(status: TicketStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

/* 未结束: 含已解决, 用于同一对象防重复提交与申诉唯一性 */
export function isOpenStatus(status: TicketStatus): boolean {
  return !isTerminalStatus(status);
}

export function isCancelableStatus(status: TicketStatus): boolean {
  return CANCELABLE_STATUSES.includes(status);
}

export function handlerRolesForType(type: TicketType): Role[] {
  return TYPE_HANDLER_ROLES[type];
}

export function defaultPriorityForType(type: TicketType): TicketPriority {
  return TYPE_DEFAULT_PRIORITY[type];
}

export function targetRuleForType(type: TicketType): TicketTargetRule {
  return TARGET_RULES[type];
}

/* 处理角色: 除普通用户外的三类角色, 是否可处理具体类型另由 canHandleType 判定 */
export function isHandlerRole(role: Role): boolean {
  return role !== "user";
}

export function canHandleType(role: Role, type: TicketType): boolean {
  return TYPE_HANDLER_ROLES[type].includes(role);
}

/* 角色可见与可处理的类型集合, 普通用户为空 */
export function visibleTypesForRole(role: Role): TicketType[] {
  return TICKET_TYPES.filter(type => TYPE_HANDLER_ROLES[type].includes(role));
}

export function canTakeOver(role: Role): boolean {
  return TAKEOVER_ROLES.includes(role);
}

/* 工单可见性: 提交人看本人, 处理角色按类型可见, 开发者覆盖全部类型 */
export function canViewTicket(actor: User, ticket: { requester_id: string; type: TicketType }): boolean {
  if (ticket.requester_id === actor.user_id) return true;
  return canHandleType(actor.role, ticket.type);
}

/* 内部备注: 仅对应类型的处理角色可见, 提交人即使同为员工也看不到本人工单的内部备注 */
export function canViewInternalMessage(actor: User, ticket: { requester_id: string; type: TicketType }): boolean {
  if (ticket.requester_id === actor.user_id) return false;
  return canHandleType(actor.role, ticket.type);
}

export function canViewMessage(
  actor: User,
  ticket: { requester_id: string; type: TicketType },
  visibility: TicketMessageVisibility,
): boolean {
  if (visibility === "internal") return canViewInternalMessage(actor, ticket);
  return canViewTicket(actor, ticket);
}

export function visibleMessageTypes(actor: User, ticket: { requester_id: string; type: TicketType }): TicketMessageVisibility[] {
  const types: TicketMessageVisibility[] = ["public", "system"];
  if (canViewInternalMessage(actor, ticket)) types.push("internal");
  return types;
}

/* 关联对象规范化: 认证与申诉强制指向提交人账号, 其余按类型规则校验 */
export function resolveTicketTarget(
  type: TicketType,
  requesterId: string,
  rawType: unknown,
  rawId: unknown,
): { targetType: TicketTargetType | null; targetId: string | null } {
  if (type === "appeal" || type === "verify") return { targetType: "user", targetId: requesterId };
  const rule = TARGET_RULES[type];
  const targetType = typeof rawType === "string" ? rawType.trim() : "";
  const targetId = typeof rawId === "string" ? rawId.trim() : "";
  if (!targetType && !targetId) {
    if (rule.required) throw new ApiError(400, "请选择工单关联对象");
    return { targetType: null, targetId: null };
  }
  if (!isTicketTargetType(targetType) || !rule.types.includes(targetType)) {
    throw new ApiError(400, "该类型工单不能关联此对象");
  }
  if (!targetId) throw new ApiError(400, "关联对象编号不能为空");
  if (targetId.length > 64 || /\s/.test(targetId)) throw new ApiError(400, "关联对象编号格式不正确");
  return { targetType, targetId };
}

export type Denial = { status: number; message: string };

/* 认领前置条件: 类型匹配, 未认领, 非本人提交 */
export function claimDenial(actor: User, ticket: { requester_id: string; type: TicketType; status: TicketStatus; assignee_id: string | null }): Denial | null {
  if (ticket.requester_id === actor.user_id) return { status: 403, message: "不能认领本人提交的工单" };
  if (!canHandleType(actor.role, ticket.type)) return { status: 403, message: "无权处理该类型工单" };
  if (ticket.assignee_id) return { status: 409, message: "工单已被认领" };
  if (ticket.status !== "待受理") return { status: 409, message: "工单已不在待受理状态" };
  return null;
}

/* 处置前置条件: 已认领, 处理人为本人, 管理员与开发者可接管 */
export function operateDenial(actor: User, ticket: { requester_id: string; type: TicketType; status: TicketStatus; assignee_id: string | null }): Denial | null {
  if (ticket.requester_id === actor.user_id) return { status: 403, message: "不能处理本人提交的工单" };
  if (!canHandleType(actor.role, ticket.type)) return { status: 403, message: "无权处理该类型工单" };
  if (!ticket.assignee_id) return { status: 409, message: "工单尚未认领" };
  if (ticket.assignee_id !== actor.user_id && !canTakeOver(actor.role)) {
    return { status: 403, message: "仅工单处理人可以操作, 管理员与开发者可接管" };
  }
  return null;
}

export function canClaimTicket(actor: User, ticket: { requester_id: string; type: TicketType; status: TicketStatus; assignee_id: string | null }): boolean {
  return claimDenial(actor, ticket) === null;
}

export function canOperateTicket(actor: User, ticket: { requester_id: string; type: TicketType; status: TicketStatus; assignee_id: string | null }): boolean {
  return operateDenial(actor, ticket) === null;
}

/* 可见性断言: 接口层统一在此抛出 403, 不依赖前端是否渲染入口 */
export function assertCanViewTicket(actor: User, ticket: { requester_id: string; type: TicketType }): void {
  if (!canViewTicket(actor, ticket)) throw new ApiError(403, "无权查看该工单");
}
