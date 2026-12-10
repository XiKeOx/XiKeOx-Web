import { randomBytes } from "node:crypto";
import { ApiError } from "./api";
import { writeAudit, type AuditEntry } from "./audit";
import { getPool, withClient } from "./db";
import { markNotificationsReadByRef, notifyUsers } from "./notification-service";
import { STAFF_ROLES, atLeastRole, type Role } from "../roles";
import type { User } from "../tasks";

/* 站内信服务: 会话列表与详情, 员工会话创建, 发送消息与已读位置。
   会话只对参与人可见, 用户之间不能主动发起私信; 工单会话消息仍来自 ticket_messages。作者: XiKeOx */

export const CONVERSATION_TYPES = ["task", "ticket", "staff"] as const;
export type ConversationType = (typeof CONVERSATION_TYPES)[number];

/* 会话编号外观: 与求助编号一致使用前缀加随机段 */
const CONVERSATION_ID_PREFIX = "CV-";
const CONVERSATION_ID_RANDOM_BYTES = 6;
const MESSAGE_MAX_LENGTH = 1000;
const TITLE_MAX_LENGTH = 80;
const CONVERSATION_LIST_LIMIT = 100;
const CONVERSATION_MESSAGE_LIMIT = 200;

export type ConversationMember = {
  user_id: string;
  display_name: string;
  role: Role;
  last_read_at: string | null;
};

export type ConversationLastMessage = {
  body: string;
  author_id: string | null;
  author_name: string | null;
  created_at: string;
};

export type ConversationMessage = {
  message_id: string;
  author_id: string | null;
  author_name: string | null;
  body: string;
  visibility: string | null;
  created_at: string;
};

export type ConversationSummary = {
  conversation_id: string;
  type: ConversationType;
  ref_type: string | null;
  ref_id: string | null;
  title: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  unread: number;
  last_message: ConversationLastMessage | null;
  members: ConversationMember[];
};

export type ConversationDetail = ConversationSummary & { messages: ConversationMessage[] };

type Executor = { query: (text: string, values: unknown[]) => Promise<unknown> };

type ConversationRow = {
  conversation_id: string;
  type: ConversationType;
  ref_type: string | null;
  ref_id: string | null;
  title: string;
  created_by: string;
  created_at: Date;
  updated_at: Date;
  last_read_at: Date | null;
};

type MemberRow = { conversation_id: string; user_id: string; display_name: string; role: Role; last_read_at: Date | null };

type LastMessageRow = { conversation_id: string; author_id: string | null; author_name: string | null; body: string; created_at: Date };

type MessageRow = {
  message_id: string;
  author_id: string | null;
  author_name: string | null;
  body: string;
  visibility: string | null;
  created_at: Date;
};

async function run<T>(executor: Executor, text: string, values: unknown[]): Promise<T[]> {
  const result = await executor.query(text, values) as { rows?: T[] };
  return result.rows ?? [];
}

function normalizeConversationId(value: string): string {
  const id = (value || "").trim();
  if (!id || id.length > 64) throw new ApiError(404, "会话不存在或已移除");
  return id;
}

function requireRefId(value: string, message: string): string {
  const id = (value || "").trim();
  if (!id || id.length > 64) throw new ApiError(400, message);
  return id;
}

function clipTitle(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  if (!text) return null;
  return text.length > TITLE_MAX_LENGTH ? text.slice(0, TITLE_MAX_LENGTH) : text;
}

function toMember(row: MemberRow): ConversationMember {
  return {
    user_id: row.user_id,
    display_name: row.display_name,
    role: row.role,
    last_read_at: row.last_read_at ? row.last_read_at.toISOString() : null,
  };
}

function toMessage(row: MessageRow): ConversationMessage {
  return {
    message_id: String(row.message_id),
    author_id: row.author_id,
    author_name: row.author_name,
    body: row.body,
    visibility: row.visibility ?? null,
    created_at: row.created_at.toISOString(),
  };
}

function toLastMessage(row: LastMessageRow): ConversationLastMessage {
  return {
    body: row.body,
    author_id: row.author_id,
    author_name: row.author_name,
    created_at: row.created_at.toISOString(),
  };
}

function toSummary(
  row: ConversationRow,
  members: ConversationMember[],
  unread: number,
  lastMessage: ConversationLastMessage | null,
): ConversationSummary {
  return {
    conversation_id: row.conversation_id,
    type: row.type,
    ref_type: row.ref_type,
    ref_id: row.ref_id,
    title: row.title,
    created_by: row.created_by,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    unread,
    last_message: lastMessage,
    members,
  };
}

async function loadMembers(executor: Executor, conversationIds: readonly string[]): Promise<Map<string, ConversationMember[]>> {
  const map = new Map<string, ConversationMember[]>();
  if (!conversationIds.length) return map;
  const rows = await run<MemberRow>(
    executor,
    "SELECT cm.conversation_id, cm.user_id, u.display_name, u.role, cm.last_read_at"
      + " FROM conversation_members cm JOIN users u ON u.user_id = cm.user_id"
      + " WHERE cm.conversation_id = ANY($1::text[]) ORDER BY cm.joined_at ASC",
    [conversationIds],
  );
  for (const row of rows) {
    const list = map.get(row.conversation_id) ?? [];
    list.push(toMember(row));
    map.set(row.conversation_id, list);
  }
  return map;
}

async function loadUnread(
  executor: Executor,
  userId: string,
  rows: readonly { conversation_id: string; type: ConversationType; ref_id: string | null }[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const directIds = rows.filter(row => row.type !== "ticket").map(row => row.conversation_id);
  const ticketIds = rows.filter(row => row.type === "ticket" && row.ref_id).map(row => row.conversation_id);
  if (directIds.length) {
    const counts = await run<{ conversation_id: string; unread: number }>(
      executor,
      "SELECT cm.conversation_id, count(*)::int AS unread FROM conversation_messages cm"
        + " JOIN conversation_members m ON m.conversation_id = cm.conversation_id AND m.user_id = $1"
        + " WHERE cm.conversation_id = ANY($2::text[])"
        + " AND cm.created_at > COALESCE(m.last_read_at, '-infinity'::timestamptz)"
        + " AND cm.author_id IS DISTINCT FROM $1 GROUP BY cm.conversation_id",
      [userId, directIds],
    );
    for (const row of counts) map.set(row.conversation_id, row.unread);
  }
  if (ticketIds.length) {
    /* 工单会话未读只统计提交人可见的公开与系统消息, 内部备注不计入 */
    const counts = await run<{ conversation_id: string; unread: number }>(
      executor,
      "SELECT c.conversation_id, count(tm.message_id)::int AS unread FROM conversations c"
        + " JOIN conversation_members m ON m.conversation_id = c.conversation_id AND m.user_id = $1"
        + " JOIN tickets t ON t.ticket_id = c.ref_id"
        + " JOIN ticket_messages tm ON tm.ticket_id = c.ref_id"
        + " WHERE c.type = 'ticket' AND c.conversation_id = ANY($2::text[])"
        + " AND tm.created_at > COALESCE(m.last_read_at, '-infinity'::timestamptz)"
        + " AND tm.author_id IS DISTINCT FROM $1"
        + " AND (tm.visibility <> 'internal' OR t.requester_id <> $1)"
        + " GROUP BY c.conversation_id",
      [userId, ticketIds],
    );
    for (const row of counts) map.set(row.conversation_id, row.unread);
  }
  return map;
}

async function loadLastMessages(
  executor: Executor,
  userId: string,
  conversationIds: readonly string[],
): Promise<Map<string, ConversationLastMessage>> {
  const map = new Map<string, ConversationLastMessage>();
  if (!conversationIds.length) return map;
  const rows = await run<LastMessageRow>(
    executor,
    "SELECT DISTINCT ON (x.conversation_id) x.conversation_id, x.author_id, u.display_name AS author_name, x.body, x.created_at FROM ("
      + " SELECT c.conversation_id, cm.author_id, cm.body, cm.created_at FROM conversations c"
      + " JOIN conversation_members m ON m.conversation_id = c.conversation_id AND m.user_id = $1"
      + " JOIN conversation_messages cm ON cm.conversation_id = c.conversation_id"
      + " WHERE c.type <> 'ticket' AND c.conversation_id = ANY($2::text[])"
      + " UNION ALL"
      + " SELECT c.conversation_id, tm.author_id, tm.body, tm.created_at FROM conversations c"
      + " JOIN conversation_members m ON m.conversation_id = c.conversation_id AND m.user_id = $1"
      + " JOIN tickets t ON t.ticket_id = c.ref_id"
      + " JOIN ticket_messages tm ON tm.ticket_id = c.ref_id"
      + " WHERE c.type = 'ticket' AND c.conversation_id = ANY($2::text[])"
      + " AND (tm.visibility <> 'internal' OR t.requester_id <> $1)"
      + ") x LEFT JOIN users u ON u.user_id = x.author_id"
      + " ORDER BY x.conversation_id, x.created_at DESC",
    [userId, conversationIds],
  );
  for (const row of rows) map.set(row.conversation_id, toLastMessage(row));
  return map;
}

export async function listConversations(userId: string): Promise<ConversationSummary[]> {
  const executor = getPool();
  const rows = await run<ConversationRow>(
    executor,
    "SELECT c.conversation_id, c.type, c.ref_type, c.ref_id, c.title, c.created_by, c.created_at, c.updated_at, m.last_read_at"
      + " FROM conversations c JOIN conversation_members m ON m.conversation_id = c.conversation_id"
      + " WHERE m.user_id = $1 ORDER BY c.updated_at DESC, c.conversation_id DESC LIMIT $2",
    [userId, CONVERSATION_LIST_LIMIT],
  );
  if (!rows.length) return [];
  const ids = rows.map(row => row.conversation_id);
  const members = await loadMembers(executor, ids);
  const unread = await loadUnread(executor, userId, rows);
  const lastMessages = await loadLastMessages(executor, userId, ids);
  return rows.map(row => toSummary(row, members.get(row.conversation_id) ?? [], unread.get(row.conversation_id) ?? 0, lastMessages.get(row.conversation_id) ?? null));
}

async function requireMembership(conversationId: string, userId: string): Promise<ConversationRow> {
  const executor = getPool();
  const rows = await run<ConversationRow>(
    executor,
    "SELECT c.conversation_id, c.type, c.ref_type, c.ref_id, c.title, c.created_by, c.created_at, c.updated_at, m.last_read_at"
      + " FROM conversations c JOIN conversation_members m ON m.conversation_id = c.conversation_id AND m.user_id = $2"
      + " WHERE c.conversation_id = $1",
    [conversationId, userId],
  );
  const row = rows[0];
  if (row) return row;
  const exists = await run<{ present: boolean }>(executor, "SELECT EXISTS (SELECT 1 FROM conversations WHERE conversation_id = $1) AS present", [conversationId]);
  if (!exists[0]?.present) throw new ApiError(404, "会话不存在或已移除");
  throw new ApiError(403, "你不是该会话的参与人，无法查看");
}

async function loadMessages(conversation: ConversationRow, user: User): Promise<ConversationMessage[]> {
  const executor = getPool();
  if (!conversation.ref_id) return [];
  if (conversation.type !== "ticket") {
    const rows = await run<MessageRow>(
      executor,
      "SELECT cm.message_id::text AS message_id, cm.author_id, u.display_name AS author_name, cm.body, NULL::varchar AS visibility, cm.created_at"
        + " FROM conversation_messages cm LEFT JOIN users u ON u.user_id = cm.author_id"
        + " WHERE cm.conversation_id = $1 ORDER BY cm.created_at ASC, cm.message_id ASC LIMIT $2",
      [conversation.conversation_id, CONVERSATION_MESSAGE_LIMIT],
    );
    return rows.map(toMessage);
  }
  /* 工单会话的消息源是 ticket_messages, 提交人只看到公开与系统消息 */
  const tickets = await run<{ requester_id: string }>(executor, "SELECT requester_id FROM tickets WHERE ticket_id = $1", [conversation.ref_id]);
  if (!tickets.length) return [];
  const requesterOnly = tickets[0].requester_id === user.user_id;
  const rows = await run<MessageRow>(
    executor,
    "SELECT tm.message_id::text AS message_id, tm.author_id, u.display_name AS author_name, tm.body, tm.visibility, tm.created_at"
      + " FROM ticket_messages tm LEFT JOIN users u ON u.user_id = tm.author_id"
      + " WHERE tm.ticket_id = $1 AND ($2::boolean = FALSE OR tm.visibility IN ('public', 'system'))"
      + " ORDER BY tm.created_at ASC, tm.message_id ASC LIMIT $3",
    [conversation.ref_id, requesterOnly, CONVERSATION_MESSAGE_LIMIT],
  );
  return rows.map(toMessage);
}

export async function getConversationDetail(conversationIdValue: string, user: User): Promise<ConversationDetail> {
  const conversationId = normalizeConversationId(conversationIdValue);
  const executor = getPool();
  const row = await requireMembership(conversationId, user.user_id);
  const members = (await loadMembers(executor, [conversationId])).get(conversationId) ?? [];
  const unread = (await loadUnread(executor, user.user_id, [row])).get(conversationId) ?? 0;
  const lastMessage = (await loadLastMessages(executor, user.user_id, [conversationId])).get(conversationId) ?? null;
  const messages = await loadMessages(row, user);
  /* 工单会话含处置记录, 管理员与开发者读取需要留审计 */
  if (row.type === "ticket" && atLeastRole(user.role, "admin")) {
    await writeAudit({
      actorId: user.user_id,
      actorRole: user.role,
      action: "conversation.read_ticket",
      targetType: "conversation",
      targetId: conversationId,
      detail: { ref_type: row.ref_type, ref_id: row.ref_id },
    });
  }
  return { ...toSummary(row, members, unread, lastMessage), messages };
}

export async function markConversationRead(conversationIdValue: string, user: User): Promise<{ last_read_at: string; unread: number }> {
  const conversationId = normalizeConversationId(conversationIdValue);
  await requireMembership(conversationId, user.user_id);
  const rows = await run<{ last_read_at: Date }>(
    getPool(),
    "UPDATE conversation_members SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2 RETURNING last_read_at",
    [conversationId, user.user_id],
  );
  /* 打开会话同时清除该会话产生的私信通知, 避免红点重复计数 */
  await markNotificationsReadByRef(user.user_id, "conversation", conversationId);
  const readAt = rows[0]?.last_read_at ?? new Date();
  return { last_read_at: readAt.toISOString(), unread: 0 };
}

export async function sendMessage(conversationIdValue: string, user: User, value: string): Promise<ConversationMessage> {
  const conversationId = normalizeConversationId(conversationIdValue);
  const conversation = await requireMembership(conversationId, user.user_id);
  if (conversation.type === "ticket") throw new ApiError(409, "工单会话请在工单详情中回复");
  const body = String(value ?? "").trim();
  if (!body || body.length > MESSAGE_MAX_LENGTH) throw new ApiError(400, "消息内容须为1到1000字");
  const message = await withClient(async client => {
    await client.query("BEGIN");
    try {
      const inserted = await client.query(
        "INSERT INTO conversation_messages (conversation_id, author_id, body) VALUES ($1, $2, $3) RETURNING message_id::text AS message_id, author_id, body, created_at",
        [conversationId, user.user_id, body],
      );
      await client.query("UPDATE conversations SET updated_at = now() WHERE conversation_id = $1", [conversationId]);
      const row = inserted.rows[0] as { message_id: string; author_id: string | null; body: string; created_at: Date };
      /* 员工会话属于员工写操作, 写入审计但不记录消息正文 */
      if (conversation.type === "staff" && STAFF_ROLES.includes(user.role)) {
        await writeAudit({
          actorId: user.user_id,
          actorRole: user.role,
          action: "conversation.send_message",
          targetType: "conversation",
          targetId: conversationId,
          detail: { message_id: String(row.message_id) },
        }, client);
      }
      await client.query("COMMIT");
      return {
        message_id: String(row.message_id),
        author_id: row.author_id,
        author_name: user.display_name,
        body: row.body,
        visibility: null,
        created_at: row.created_at.toISOString(),
      } satisfies ConversationMessage;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
      throw error;
    }
  });
  try {
    const members = (await loadMembers(getPool(), [conversationId])).get(conversationId) ?? [];
    const others = members.map(member => member.user_id).filter(id => id !== user.user_id);
    await notifyUsers(others, {
      category: "message",
      /* 事件键带上消息编号, 同一会话的每条新私信都能各生成一条通知 */
      eventKey: "message.received." + message.message_id,
      title: "新私信 · " + conversation.title,
      body: "来自 " + user.display_name + " 的新私信，请打开会话查看",
      refType: "conversation",
      refId: conversationId,
    });
  } catch (error) {
    /* 通知失败不影响已写入的消息, 只记录日志 */
    console.error("[message] 新私信通知写入失败:", error);
  }
  return message;
}

export async function countUnreadConversations(userId: string): Promise<number> {
  const rows = await run<{ unread: number }>(
    getPool(),
    "SELECT count(*)::int AS unread FROM conversations c"
      + " JOIN conversation_members m ON m.conversation_id = c.conversation_id AND m.user_id = $1"
      + " WHERE (CASE c.type"
      + " WHEN 'ticket' THEN ("
      + "   SELECT count(*) FROM ticket_messages tm JOIN tickets t ON t.ticket_id = tm.ticket_id"
      + "   WHERE tm.ticket_id = c.ref_id AND tm.created_at > COALESCE(m.last_read_at, '-infinity'::timestamptz)"
      + "   AND tm.author_id IS DISTINCT FROM $1 AND (tm.visibility <> 'internal' OR t.requester_id <> $1)"
      + " )"
      + " ELSE ("
      + "   SELECT count(*) FROM conversation_messages cm WHERE cm.conversation_id = c.conversation_id"
      + "   AND cm.created_at > COALESCE(m.last_read_at, '-infinity'::timestamptz) AND cm.author_id IS DISTINCT FROM $1"
      + " ) END) > 0",
    [userId],
  );
  return rows[0]?.unread ?? 0;
}

async function findConversationByRef(refType: string, refId: string): Promise<string | null> {
  const rows = await run<{ conversation_id: string }>(
    getPool(),
    "SELECT conversation_id FROM conversations WHERE ref_type = $1 AND ref_id = $2 ORDER BY created_at ASC LIMIT 1",
    [refType, refId],
  );
  return rows[0]?.conversation_id ?? null;
}

async function addConversationMembers(conversationId: string, userIds: readonly string[]): Promise<void> {
  for (const userId of [...new Set(userIds)]) {
    await getPool().query("INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [conversationId, userId]);
  }
}

async function insertConversation(input: {
  type: ConversationType;
  refType: string | null;
  refId: string | null;
  title: string;
  createdBy: string;
  members: readonly string[];
}, audit?: (conversationId: string) => AuditEntry): Promise<string> {
  const conversationId = CONVERSATION_ID_PREFIX + randomBytes(CONVERSATION_ID_RANDOM_BYTES).toString("hex").toUpperCase();
  try {
    return await withClient(async client => {
      await client.query("BEGIN");
      try {
        await client.query(
          "INSERT INTO conversations (conversation_id, type, ref_type, ref_id, title, created_by) VALUES ($1, $2, $3, $4, $5, $6)",
          [conversationId, input.type, input.refType, input.refId, input.title, input.createdBy],
        );
        for (const userId of [...new Set(input.members)]) {
          await client.query("INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [conversationId, userId]);
        }
        if (audit) await writeAudit(audit(conversationId), client);
        await client.query("COMMIT");
        return conversationId;
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
        throw error;
      }
    });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new ApiError(409, "会话编号生成冲突，请重试");
    throw error;
  }
}

/* 求助被接单后建立求助会话, 参与人为发布者与接单者; 重复调用只补齐参与人 */
export async function ensureTaskConversation(taskId: string, publisherId: string, takerId: string, title?: string): Promise<string> {
  const refId = requireRefId(taskId, "求助编号无效");
  const publisher = requireRefId(publisherId, "求助会话缺少发布者");
  const taker = requireRefId(takerId, "求助会话缺少接单者");
  const existing = await findConversationByRef("task", refId);
  if (existing) {
    await addConversationMembers(existing, [publisher, taker]);
    return existing;
  }
  return insertConversation({
    type: "task",
    refType: "task",
    refId,
    title: clipTitle(title) ?? ("求助会话 " + refId),
    createdBy: publisher,
    members: [publisher, taker],
  });
}

/* 工单创建后建立工单会话入口, 消息仍写入 ticket_messages; 处理人认领后由 addTicketParticipant 加入 */
export async function ensureTicketConversation(ticketId: string, requesterId: string, title?: string): Promise<string> {
  const refId = requireRefId(ticketId, "工单编号无效");
  const requester = requireRefId(requesterId, "工单会话缺少提交人");
  const existing = await findConversationByRef("ticket", refId);
  if (existing) {
    await addConversationMembers(existing, [requester]);
    return existing;
  }
  return insertConversation({
    type: "ticket",
    refType: "ticket",
    refId,
    title: clipTitle(title) ?? ("工单会话 " + refId),
    createdBy: requester,
    members: [requester],
  });
}

export async function addTicketParticipant(ticketId: string, userId: string): Promise<string | null> {
  const refId = requireRefId(ticketId, "工单编号无效");
  const member = requireRefId(userId, "参与人编号无效");
  const conversationId = await findConversationByRef("ticket", refId);
  if (!conversationId) return null;
  await addConversationMembers(conversationId, [member]);
  return conversationId;
}

/* 员工主动联系用户: 仅员工与开发者可发起, 同一员工与同一用户复用既有员工会话 */
export async function createStaffConversation(actor: User, targetUserId: string, title?: string): Promise<ConversationDetail> {
  if (!STAFF_ROLES.includes(actor.role)) throw new ApiError(403, "仅审核员, 管理员与开发者可以主动联系用户");
  if (actor.status !== "active") throw new ApiError(403, "账号已停用，无法发起会话");
  const targetId = (targetUserId || "").trim();
  if (!targetId) throw new ApiError(400, "请选择需要联系的账号");
  if (targetId === actor.user_id) throw new ApiError(400, "不能与自己发起会话");
  const targets = await run<{ user_id: string; display_name: string; role: Role; status: string }>(
    getPool(),
    "SELECT user_id, display_name, role, status FROM users WHERE user_id = $1",
    [targetId],
  );
  const target = targets[0];
  if (!target) throw new ApiError(404, "目标账号不存在");
  if (target.status !== "active") throw new ApiError(400, "目标账号已停用，暂时无法发起会话");
  if (target.role !== "user") throw new ApiError(400, "员工会话只能联系普通用户");
  const existing = await run<{ conversation_id: string }>(
    getPool(),
    "SELECT c.conversation_id FROM conversations c"
      + " JOIN conversation_members a ON a.conversation_id = c.conversation_id AND a.user_id = $1"
      + " JOIN conversation_members b ON b.conversation_id = c.conversation_id AND b.user_id = $2"
      + " WHERE c.type = 'staff' ORDER BY c.updated_at DESC LIMIT 1",
    [actor.user_id, target.user_id],
  );
  const conversationId = existing[0]?.conversation_id ?? await insertConversation({
    type: "staff",
    refType: null,
    refId: null,
    title: clipTitle(title) ?? ("员工会话 " + actor.display_name + " 与 " + target.display_name),
    createdBy: actor.user_id,
    members: [actor.user_id, target.user_id],
  }, conversationId => ({
    actorId: actor.user_id,
    actorRole: actor.role,
    action: "conversation.create_staff",
    targetType: "conversation",
    targetId: conversationId,
    detail: { target_user_id: target.user_id, target_name: target.display_name },
  }));
  return getConversationDetail(conversationId, actor);
}
