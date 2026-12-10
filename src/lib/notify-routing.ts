import type { Role } from "./roles";

/* 站内信与系统通知的事件路由: 职责决定默认通知对象, 权力决定可见范围, 两者分离建模。
   本文件前后端共用, 不引入任何服务端依赖。作者: XiKeOx */

export const NOTIFICATION_CATEGORIES = ["ticket", "task", "account", "message", "system"] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  ticket: "工单",
  task: "求助",
  account: "账号",
  message: "私信",
  system: "系统",
};

export function isNotificationCategory(value: unknown): value is NotificationCategory {
  return typeof value === "string" && (NOTIFICATION_CATEGORIES as readonly string[]).includes(value);
}

export const TICKET_TYPES = ["report", "appeal", "dispute", "verify", "feedback"] as const;
export type TicketType = (typeof TICKET_TYPES)[number];

/* 工单类型到职责角色与权力可见角色: 与计划 11.2 和 12.3 一致。
   职责角色收到默认通知, 权力角色只可查看不产生通知, 例如管理员与开发者对举报只可见。 */
export const TICKET_ROUTES: Record<TicketType, { duty: readonly Role[]; visible: readonly Role[] }> = {
  report: { duty: ["reviewer"], visible: ["admin", "developer"] },
  appeal: { duty: ["admin"], visible: ["developer"] },
  dispute: { duty: ["admin"], visible: ["developer"] },
  verify: { duty: ["reviewer"], visible: ["developer"] },
  feedback: { duty: ["developer"], visible: [] },
};

export function isTicketType(value: unknown): value is TicketType {
  return typeof value === "string" && (TICKET_TYPES as readonly string[]).includes(value);
}

export function ticketDutyRoles(type: TicketType): Role[] {
  return [...TICKET_ROUTES[type].duty];
}

export function ticketVisibleRoles(type: TicketType): Role[] {
  return [...TICKET_ROUTES[type].visible];
}

/* 个人通知对象: 由业务调用方在 context 中给出对应账号编号 */
export type PersonalTarget =
  | "publisher"
  | "taker"
  | "requester"
  | "assignee"
  | "previousAssignee"
  | "targetUser"
  | "counterpart"
  | "operator"
  | "userIds";

/* 通知范围: 固定角色表, 或按工单类型解析的职责与权力角色 */
export type RoleScope = readonly Role[] | "ticket-duty" | "ticket-visible";

export type NotificationRoute = {
  category: NotificationCategory;
  duty: RoleScope;
  visible: RoleScope;
  personal: readonly PersonalTarget[];
};

/* 事件路由表: 键为事件名, 同一事件对同一接收人只生成一条通知。 */
const ROUTES = {
  /* 求助争议的对方参与人也收到已受理提示, 由调用方在 context 中给出 counterpartId */
  "ticket.created": { category: "ticket", duty: "ticket-duty", visible: "ticket-visible", personal: ["counterpart"] },
  "ticket.escalated": { category: "ticket", duty: ["admin"], visible: ["developer"], personal: ["previousAssignee"] },
  "ticket.claimed": { category: "ticket", duty: [], visible: "ticket-duty", personal: ["requester"] },
  "ticket.need_info": { category: "ticket", duty: [], visible: [], personal: ["requester"] },
  "ticket.replied": { category: "ticket", duty: [], visible: [], personal: ["assignee"] },
  "ticket.resolved": { category: "ticket", duty: [], visible: [], personal: ["requester"] },
  "ticket.reopened": { category: "ticket", duty: [], visible: "ticket-duty", personal: ["assignee"] },
  "ticket.copied": { category: "ticket", duty: [], visible: [], personal: ["requester", "operator"] },
  "task.submitted": { category: "task", duty: ["reviewer"], visible: ["admin", "developer"], personal: ["publisher"] },
  "task.reviewed": { category: "task", duty: [], visible: [], personal: ["publisher"] },
  "task.claimed": { category: "task", duty: [], visible: [], personal: ["publisher"] },
  "task.delivery_started": { category: "task", duty: [], visible: [], personal: ["publisher"] },
  "task.delivered": { category: "task", duty: [], visible: [], personal: ["publisher"] },
  "task.confirmed": { category: "task", duty: [], visible: [], personal: ["taker"] },
  "task.cancelled": { category: "task", duty: [], visible: [], personal: ["publisher", "taker"] },
  "task.expired": { category: "task", duty: [], visible: [], personal: ["publisher"] },
  "task.feedback": { category: "task", duty: [], visible: [], personal: ["counterpart"] },
  "task.due_soon": { category: "task", duty: [], visible: [], personal: ["taker"] },
  "task.confirm_reminder": { category: "task", duty: [], visible: [], personal: ["publisher"] },
  "account.updated": { category: "account", duty: [], visible: ["admin", "developer"], personal: ["targetUser"] },
  "message.received": { category: "message", duty: [], visible: [], personal: ["counterpart"] },
  "system.announcement": { category: "system", duty: [], visible: [], personal: ["userIds"] },
} as const;

export type EventKey = keyof typeof ROUTES;

export const EVENT_ROUTES: Record<EventKey, NotificationRoute> = ROUTES;

/* 权力可见角色表: 只表示可查看范围, 不参与通知与红点计算 */
export const VISIBLE_ROLE_TABLE: Record<EventKey, RoleScope> = Object.fromEntries(
  (Object.keys(ROUTES) as EventKey[]).map(key => [key, ROUTES[key].visible]),
) as Record<EventKey, RoleScope>;

export function isEventKey(value: string): value is EventKey {
  return Object.prototype.hasOwnProperty.call(ROUTES, value);
}

/* 业务调用方提供的上下文: 个人通知对象与工单类型, 缺少的编号会被忽略 */
export type NotifyContext = {
  ticketType?: TicketType;
  publisherId?: string | null;
  takerId?: string | null;
  requesterId?: string | null;
  assigneeId?: string | null;
  previousAssigneeId?: string | null;
  targetUserId?: string | null;
  counterpartId?: string | null;
  operatorId?: string | null;
  userIds?: readonly string[];
};

export type EventRecipients = {
  category: NotificationCategory;
  roles: Role[];
  visibleRoles: Role[];
  userIds: string[];
};

function normalizeId(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return id || null;
}

function unique<T extends string>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function scopeRoles(scope: RoleScope, ticketType: TicketType): Role[] {
  if (scope === "ticket-duty") return ticketDutyRoles(ticketType);
  if (scope === "ticket-visible") return ticketVisibleRoles(ticketType);
  return [...scope];
}

function personalIds(targets: readonly PersonalTarget[], context: NotifyContext): string[] {
  const ids: string[] = [];
  for (const target of targets) {
    let value: string | null = null;
    switch (target) {
      case "publisher": value = normalizeId(context.publisherId); break;
      case "taker": value = normalizeId(context.takerId); break;
      case "requester": value = normalizeId(context.requesterId); break;
      case "assignee": value = normalizeId(context.assigneeId); break;
      case "previousAssignee": value = normalizeId(context.previousAssigneeId); break;
      case "targetUser": value = normalizeId(context.targetUserId); break;
      case "counterpart": value = normalizeId(context.counterpartId); break;
      case "operator": value = normalizeId(context.operatorId); break;
      case "userIds":
        for (const id of context.userIds ?? []) {
          const normalized = normalizeId(id);
          if (normalized) ids.push(normalized);
        }
        break;
    }
    if (value) ids.push(value);
  }
  /* 个人通知按路由声明照发, 操作者是否接收由业务决定, 例如发布者需要收到已提交回执 */
  return unique(ids);
}

export function recipientsForEvent(eventKey: EventKey, context: NotifyContext = {}): EventRecipients {
  const route = EVENT_ROUTES[eventKey];
  const ticketType = context.ticketType && isTicketType(context.ticketType) ? context.ticketType : "report";
  /* 提交人回复与重新打开默认通知原处理人, 尚未认领时回到工单职责队列 */
  const handlerMissing = (eventKey === "ticket.replied" || eventKey === "ticket.reopened") && !normalizeId(context.assigneeId);
  /* 只有求助争议通知其他参与人, 举报与申诉不向对方暴露提交人 */
  const allowCounterpart = eventKey !== "ticket.created" || ticketType === "dispute";
  const targets = allowCounterpart ? route.personal : route.personal.filter(target => target !== "counterpart");
  return {
    category: route.category,
    roles: unique(handlerMissing ? ticketDutyRoles(ticketType) : scopeRoles(route.duty, ticketType)),
    visibleRoles: unique(scopeRoles(route.visible, ticketType)),
    userIds: personalIds(targets, context),
  };
}
