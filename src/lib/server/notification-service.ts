import { ApiError } from "./api";
import { getPool } from "./db";
import {
  EVENT_ROUTES,
  NOTIFICATION_CATEGORIES,
  recipientsForEvent,
  type EventKey,
  type NotificationCategory,
  type NotifyContext,
} from "../notify-routing";
import type { Role } from "../roles";

/* 通知服务: 通知写入与去重, 未读数聚合, 列表与已读。
   业务动作通过 notifyUsers / notifyRoles / notifyEvent 调用, 不直接写表。作者: XiKeOx */

export type NotificationRecord = {
  notification_id: string;
  category: NotificationCategory;
  event_key: string;
  title: string;
  body: string | null;
  ref_type: string | null;
  ref_id: string | null;
  is_read: boolean;
  created_at: string;
  read_at: string | null;
};

export type NotificationPayload = {
  category: NotificationCategory;
  eventKey: string;
  title: string;
  body?: string | null;
  refType?: string | null;
  refId?: string | null;
  /* 额外排除的接收人, 例如操作者本人 */
  excludeUserIds?: readonly string[];
  /* 重复发生时区分每次的键: 缺省时同一事件与引用对象只提醒一次, 提供时追加到事件键后, 每次发生各提醒一次 */
  dedupeKey?: string | null;
};

export type NotificationListOptions = {
  unreadOnly?: boolean;
  category?: NotificationCategory;
  limit?: number;
  offset?: number;
};

export type UnreadSummary = {
  total: number;
  byCategory: Partial<Record<NotificationCategory, number>>;
};

type Executor = { query: (text: string, values: unknown[]) => Promise<unknown> };

type NotificationRow = {
  /* BIGSERIAL 由驱动按字符串返回, 避免超出安全整数范围 */
  notification_id: string;
  category: NotificationCategory;
  event_key: string;
  title: string;
  body: string | null;
  ref_type: string | null;
  ref_id: string | null;
  is_read: boolean;
  created_at: Date;
  read_at: Date | null;
};

async function run<T>(executor: Executor, text: string, values: unknown[]): Promise<T[]> {
  const result = await executor.query(text, values) as { rows?: T[] };
  return result.rows ?? [];
}

async function runCount(executor: Executor, text: string, values: unknown[]): Promise<number> {
  const result = await executor.query(text, values) as { rowCount?: number | null };
  return result.rowCount ?? 0;
}

function clipText(value: string | null | undefined, max: number): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  return text.length > max ? text.slice(0, max) : text;
}

function toRecord(row: NotificationRow): NotificationRecord {
  return {
    notification_id: String(row.notification_id),
    category: row.category,
    event_key: row.event_key,
    title: row.title,
    body: row.body,
    ref_type: row.ref_type,
    ref_id: row.ref_id,
    is_read: row.is_read === true,
    created_at: row.created_at.toISOString(),
    read_at: row.read_at ? row.read_at.toISOString() : null,
  };
}

const INSERT_NOTIFICATION = "INSERT INTO notifications (recipient_id, category, event_key, title, body, ref_type, ref_id) "
  + "SELECT $1::varchar(32), $2::varchar(16), $3::varchar(48), $4::varchar(80), $5::varchar(300), $6::varchar(16), $7::varchar(64) "
  + "WHERE NOT EXISTS ("
  + "SELECT 1 FROM notifications WHERE recipient_id = $1::varchar(32) AND event_key = $3::varchar(48) "
  + "AND ref_type IS NOT DISTINCT FROM $6::varchar(16) AND ref_id IS NOT DISTINCT FROM $7::varchar(64))";

/* 按接收人写入通知: 同一事件键与引用对象对同一接收人只保留一条 */
export async function notifyUsers(
  recipientIds: readonly string[],
  payload: NotificationPayload,
  executor: Executor = getPool(),
): Promise<void> {
  const excluded = new Set(payload.excludeUserIds ?? []);
  const recipients = [...new Set(recipientIds.map(id => (id || "").trim()).filter(id => id && !excluded.has(id)))];
  if (!recipients.length) return;
  const baseEvent = clipText(payload.eventKey, 48) ?? "system";
  const occurrence = clipText(payload.dedupeKey, 20);
  const eventKey = occurrence ? (clipText(baseEvent + "." + occurrence, 48) ?? baseEvent) : baseEvent;
  const title = clipText(payload.title, 80) ?? "系统通知";
  const body = clipText(payload.body, 300);
  const refType = clipText(payload.refType, 16);
  const refId = clipText(payload.refId, 64);
  for (const recipientId of recipients) {
    await run(executor, INSERT_NOTIFICATION, [recipientId, payload.category, eventKey, title, body, refType, refId]);
  }
}

async function activeUserIds(roles: readonly Role[], executor: Executor): Promise<string[]> {
  if (!roles.length) return [];
  const rows = await run<{ user_id: string }>(
    executor,
    "SELECT user_id FROM users WHERE role::text = ANY($1::text[]) AND status = 'active'",
    [[...roles]],
  );
  return rows.map(row => row.user_id);
}

/* 按职责角色写入通知: 只匹配当前启用且未停用的账号 */
export async function notifyRoles(
  eventKey: string,
  roles: readonly Role[],
  payload: Omit<NotificationPayload, "eventKey">,
  executor: Executor = getPool(),
): Promise<void> {
  const recipients = await activeUserIds(roles, executor);
  if (!recipients.length) return;
  await notifyUsers(recipients, { ...payload, eventKey }, executor);
}

/* 按路由表派发事件: 职责角色与个人对象合并去重, 操作者不接收自己触发的职责通知 */
export async function notifyEvent(
  eventKey: EventKey,
  payload: Omit<NotificationPayload, "eventKey" | "category">,
  context: NotifyContext = {},
  executor: Executor = getPool(),
): Promise<void> {
  const recipients = recipientsForEvent(eventKey, context);
  const roleIds = (await activeUserIds(recipients.roles, executor)).filter(id => id !== context.operatorId);
  const ids = [...new Set([...roleIds, ...recipients.userIds])];
  if (!ids.length) return;
  await notifyUsers(ids, { ...payload, category: EVENT_ROUTES[eventKey].category, eventKey }, executor);
}

export async function listNotifications(
  userId: string,
  options: NotificationListOptions = {},
): Promise<{ items: NotificationRecord[]; total: number; unread: number; unreadByCategory: Partial<Record<NotificationCategory, number>> }> {
  const executor = getPool();
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 30) || 30, 1), 100);
  const offset = Math.max(Math.trunc(options.offset ?? 0) || 0, 0);
  const conditions = ["recipient_id = $1"];
  const values: unknown[] = [userId];
  if (options.unreadOnly) conditions.push("is_read = FALSE");
  if (options.category) {
    values.push(options.category);
    conditions.push("category = $" + values.length);
  }
  const where = " WHERE " + conditions.join(" AND ");
  const rows = await run<NotificationRow>(
    executor,
    "SELECT notification_id, category, event_key, title, body, ref_type, ref_id, is_read, created_at, read_at"
      + " FROM notifications" + where + " ORDER BY created_at DESC, notification_id DESC"
      + " LIMIT $" + (values.length + 1) + " OFFSET $" + (values.length + 2),
    [...values, limit, offset],
  );
  const counted = await run<{ total: number }>(executor, "SELECT count(*)::int AS total FROM notifications" + where, values);
  const summary = await unreadSummary(userId, executor);
  return {
    items: rows.map(toRecord),
    total: counted[0]?.total ?? 0,
    unread: summary.total,
    unreadByCategory: summary.byCategory,
  };
}

export async function unreadSummary(userId: string, executor: Executor = getPool()): Promise<UnreadSummary> {
  const rows = await run<{ category: NotificationCategory; count: number }>(
    executor,
    "SELECT category, count(*)::int AS count FROM notifications WHERE recipient_id = $1 AND is_read = FALSE GROUP BY category",
    [userId],
  );
  const byCategory: Partial<Record<NotificationCategory, number>> = {};
  let total = 0;
  for (const row of rows) {
    total += row.count;
    if ((NOTIFICATION_CATEGORIES as readonly string[]).includes(row.category)) byCategory[row.category] = row.count;
  }
  return { total, byCategory };
}

/* 按引用对象标记已读: 打开会话时同步清除该会话的私信通知 */
export async function markNotificationsReadByRef(userId: string, refType: string, refId: string): Promise<number> {
  return runCount(
    getPool(),
    "UPDATE notifications SET is_read = TRUE, read_at = now() WHERE recipient_id = $1 AND ref_type = $2 AND ref_id = $3 AND is_read = FALSE",
    [userId, refType, refId],
  );
}

/* 标记已读: ids 为空或未提供时按全部未读处理 */
export async function markNotificationsRead(userId: string, ids?: readonly (string | number)[] | null): Promise<number> {
  const executor = getPool();
  if (!ids || !ids.length) {
    return runCount(executor, "UPDATE notifications SET is_read = TRUE, read_at = now() WHERE recipient_id = $1 AND is_read = FALSE", [userId]);
  }
  const values = [...new Set(ids.map(id => String(id).trim()).filter(id => /^\d{1,19}$/.test(id)))];
  if (!values.length) throw new ApiError(400, "请提供有效的通知编号");
  return runCount(
    executor,
    "UPDATE notifications SET is_read = TRUE, read_at = now() WHERE recipient_id = $1 AND notification_id = ANY($2::bigint[]) AND is_read = FALSE",
    [userId, values],
  );
}
