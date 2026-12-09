/* 工单服务层: 创建, 消息, 认领, 状态流转, 转派, 解决与关闭。
   所有判定在服务端完成, 状态变更使用单条原子 UPDATE, 事件与审计同事务写入。
   通知与红点由通知服务按职责路由, 本层只产出事件与系统消息。作者: XiKeOx */

import { randomBytes } from "node:crypto";
import type { PoolClient, QueryResultRow } from "pg";
import { getPool, withClient } from "./db";
import { ApiError } from "./api";
import { writeAudit } from "./audit";
import type { Role } from "../roles";
import type { Task, User } from "../tasks";
import { getTaskForModeration } from "./tasks-service";
import { readTaskEvents, type TaskEvent } from "./tasks/events";
import { isSettingEnabled } from "./settings";
import {
  COPYABLE_OWN_STATUSES,
  TICKET_STATUSES,
  TICKET_TYPE_LABELS,
  TRANSFERABLE_STATUSES,
  canHandleType,
  canOperateTicket,
  canTakeOver,
  canViewInternalMessage,
  canViewTicket,
  claimDenial,
  defaultPriorityForType,
  isCancelableStatus,
  isHandlerRole,
  isOpenStatus,
  isTerminalStatus,
  isTicketPriority,
  isTicketStatus,
  isTicketType,
  operateDenial,
  resolveTicketTarget,
  visibleMessageTypes,
  visibleTypesForRole,
  type TicketMessageVisibility,
  type TicketPriority,
  type TicketStatus,
  type TicketTargetType,
  type TicketType,
} from "./ticket-routing";

export type {
  TicketMessageVisibility,
  TicketPriority,
  TicketStatus,
  TicketTargetType,
  TicketType,
} from "./ticket-routing";

/* 编号外观与字段长度: 与 schema.sql 的列宽保持一致 */
const TICKET_ID_PREFIX = "TK-";
const TICKET_ID_RANDOM_BYTES = 4;
const TICKET_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const TITLE_MAX_LENGTH = 60;
const BODY_MAX_LENGTH = 1000;
const RESOLUTION_MAX_LENGTH = 500;
const MESSAGE_MAX_LENGTH = 1000;
const REASON_MAX_LENGTH = 200;
const LIST_LIMIT_DEFAULT = 50;
const LIST_LIMIT_MAX = 200;

export type TicketRecord = {
  ticket_id: string;
  type: TicketType;
  title: string;
  body: string;
  requester_id: string;
  requester_name: string;
  target_type: TicketTargetType | null;
  target_id: string | null;
  /* 关联对象展示名: 任务标题或账号昵称, 便于列表与详情直接渲染 */
  target_title: string | null;
  status: TicketStatus;
  priority: TicketPriority;
  assignee_id: string | null;
  assignee_name: string | null;
  resolution: string | null;
  copy_of: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  closed_at: string | null;
};

/* 列表不返回正文, 避免长正文撑大响应 */
export type TicketSummary = Omit<TicketRecord, "body">;

export type TicketMessage = {
  message_id: string;
  ticket_id: string;
  author_id: string | null;
  author_name: string | null;
  visibility: TicketMessageVisibility;
  body: string;
  created_at: string;
};

export type TicketEvent = {
  event_id: string;
  ticket_id: string;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  from_status: TicketStatus | null;
  to_status: TicketStatus | null;
  detail: unknown;
  created_at: string;
};

/* 页面按钮判定: 只用于渲染, 服务端在每次写操作时重新判定 */
export type TicketPermissions = {
  can_view_internal: boolean;
  can_reply: boolean;
  can_reply_internal: boolean;
  can_claim: boolean;
  can_operate: boolean;
  can_request_supplement: boolean;
  can_resolve: boolean;
  can_transfer: boolean;
  can_close: boolean;
  can_reopen: boolean;
  can_cancel: boolean;
  can_copy: boolean;
};

export type TicketDetail = TicketRecord & {
  messages: TicketMessage[];
  events: TicketEvent[];
  /* 关联任务的完整字段: 仅处理角色可见, 供下架与争议裁定使用 */
  target_task: Task | null;
  /* 关联任务的处理记录: 与 target_task 同一可见范围 */
  target_events: TaskEvent[];
  reopen_count: number;
  permissions: TicketPermissions;
};

export type TicketListResult = {
  items: TicketSummary[];
  total: number;
  limit: number;
  offset: number;
};

export type TicketListFilters = {
  type?: string | null;
  status?: string | null;
  keyword?: string | null;
  limit?: number;
  offset?: number;
};

export type TicketQueueFilters = TicketListFilters & {
  /* me 只看本人认领, unassigned 只看待认领, 其余按账号编号筛选 */
  assignee?: string | null;
};

export type TicketCreateInput = {
  type?: string;
  title?: string;
  body?: string;
  target_type?: string | null;
  target_id?: string | null;
  priority?: string;
};

export type TicketDevCreateInput = TicketCreateInput & {
  requester_id?: string;
  reason?: string;
};

export type TicketMessageInput = { body?: string; visibility?: string };
export type TicketResolveInput = { decision?: string; resolution?: string };
export type TicketTransferInput = { assignee_id?: string; note?: string };
export type TicketNoteInput = { note?: string };
export type TicketReasonInput = { reason?: string };
export type TicketCopyInput = { title?: string; body?: string; requester_id?: string };

type TicketRow = QueryResultRow & {
  ticket_id: string;
  type: string;
  title: string;
  body: string;
  requester_id: string;
  requester_name: string;
  target_type: string | null;
  target_id: string | null;
  target_title: string | null;
  status: string;
  priority: string;
  assignee_id: string | null;
  assignee_name: string | null;
  resolution: string | null;
  copy_of: string | null;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
  resolved_at: Date | null;
  closed_at: Date | null;
};

type TicketSummaryRow = Omit<TicketRow, "body">;

type MessageRow = QueryResultRow & {
  message_id: string;
  ticket_id: string;
  author_id: string | null;
  author_name: string | null;
  visibility: string;
  body: string;
  created_at: Date;
};

type EventRow = QueryResultRow & {
  event_id: string;
  ticket_id: string;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  from_status: string | null;
  to_status: string | null;
  detail: unknown;
  created_at: Date;
};

type AccountRow = QueryResultRow & { user_id: string; display_name: string; role: Role; status: string };

const TICKET_COLUMNS =
  "t.ticket_id, t.type, t.title, t.body, t.requester_id, r.display_name AS requester_name, t.target_type, t.target_id, COALESCE(tk.title, tu.display_name) AS target_title, t.status, t.priority, t.assignee_id, a.display_name AS assignee_name, t.resolution, t.copy_of, t.created_by, t.created_at, t.updated_at, t.resolved_at, t.closed_at";
const TICKET_COLUMNS_LIST = TICKET_COLUMNS.replace(", t.body", "");
const TICKET_SOURCE =
  " FROM tickets t JOIN users r ON r.user_id = t.requester_id LEFT JOIN users a ON a.user_id = t.assignee_id LEFT JOIN tasks tk ON t.target_type = 'task' AND tk.order_id = t.target_id LEFT JOIN users tu ON t.target_type = 'user' AND tu.user_id = t.target_id";
const SELECT_TICKET = "SELECT " + TICKET_COLUMNS + TICKET_SOURCE;
const SELECT_TICKET_LIST = "SELECT " + TICKET_COLUMNS_LIST + TICKET_SOURCE;
const SELECT_MESSAGE =
  "SELECT m.message_id, m.ticket_id, m.author_id, u.display_name AS author_name, m.visibility, m.body, m.created_at FROM ticket_messages m LEFT JOIN users u ON u.user_id = m.author_id WHERE m.ticket_id = $1";
const SELECT_EVENT =
  "SELECT e.event_id, e.ticket_id, e.actor_id, u.display_name AS actor_name, e.action, e.from_status, e.to_status, e.detail, e.created_at FROM ticket_events e LEFT JOIN users u ON u.user_id = e.actor_id WHERE e.ticket_id = $1";

const OPEN_STATUSES = TICKET_STATUSES.filter(isOpenStatus);

function toIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function toRecord(row: TicketRow): TicketRecord {
  return {
    ticket_id: row.ticket_id,
    type: row.type as TicketType,
    title: row.title,
    body: row.body,
    requester_id: row.requester_id,
    requester_name: row.requester_name,
    target_type: (row.target_type as TicketTargetType | null) ?? null,
    target_id: row.target_id,
    target_title: row.target_title ?? null,
    status: row.status as TicketStatus,
    priority: row.priority as TicketPriority,
    assignee_id: row.assignee_id,
    assignee_name: row.assignee_name,
    resolution: row.resolution,
    copy_of: row.copy_of,
    created_by: row.created_by,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    resolved_at: toIso(row.resolved_at),
    closed_at: toIso(row.closed_at),
  };
}

function toSummary(row: TicketSummaryRow): TicketSummary {
  const { body: _body, ...rest } = row as TicketRow;
  void _body;
  return toRecord(rest as TicketRow);
}

function toMessage(row: MessageRow): TicketMessage {
  return {
    message_id: String(row.message_id),
    ticket_id: row.ticket_id,
    author_id: row.author_id,
    author_name: row.author_name,
    visibility: row.visibility as TicketMessageVisibility,
    body: row.body,
    created_at: row.created_at.toISOString(),
  };
}

function toEvent(row: EventRow): TicketEvent {
  return {
    event_id: String(row.event_id),
    ticket_id: row.ticket_id,
    actor_id: row.actor_id,
    actor_name: row.actor_name,
    action: row.action,
    from_status: (row.from_status as TicketStatus | null) ?? null,
    to_status: (row.to_status as TicketStatus | null) ?? null,
    detail: row.detail ?? null,
    created_at: row.created_at.toISOString(),
  };
}

/* 事务出口: 业务失败整体回滚, 事件与审计不会单独落库 */
async function withTransaction<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
  return withClient(async client => {
    await client.query("BEGIN");
    try {
      const result = await run(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
      throw error;
    }
  });
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function requireText(value: unknown, label: string): string {
  const result = text(value);
  if (!result) throw new ApiError(400, "请填写" + label);
  return result;
}

function requireLength(value: unknown, max: number, label: string): string {
  const result = requireText(value, label);
  if (result.length > max) throw new ApiError(400, label + "不能超过" + max + "个字符");
  return result;
}

function optionalLength(value: unknown, max: number, label: string): string | null {
  const result = text(value);
  if (!result) return null;
  if (result.length > max) throw new ApiError(400, label + "不能超过" + max + "个字符");
  return result;
}

function validateTicketId(raw: unknown): string {
  const id = typeof raw === "string" ? raw.trim() : "";
  if (!TICKET_ID_PATTERN.test(id)) throw new ApiError(400, "工单编号格式不正确");
  return id;
}

function normalizeType(raw: unknown): TicketType {
  if (!isTicketType(raw)) throw new ApiError(400, "工单类型不正确");
  return raw;
}

function normalizePriority(type: TicketType, raw: unknown, role: Role): TicketPriority {
  const fallback = defaultPriorityForType(type);
  if (!isHandlerRole(role)) return fallback;
  const value = text(raw);
  if (!value) return fallback;
  if (!isTicketPriority(value)) throw new ApiError(400, "优先级取值不正确");
  return value;
}

function normalizeListLimit(raw: unknown): number {
  const value = typeof raw === "number" && Number.isFinite(raw) ? Math.trunc(raw) : LIST_LIMIT_DEFAULT;
  return Math.min(Math.max(value, 1), LIST_LIMIT_MAX);
}

function normalizeOffset(raw: unknown): number {
  const value = typeof raw === "number" && Number.isFinite(raw) ? Math.trunc(raw) : 0;
  return Math.max(value, 0);
}

function assertActiveAccount(actor: User): void {
  if (actor.status !== "active") throw new ApiError(403, "账号已停用, 仅可提交申诉与查看本人信息");
}

async function generateTicketId(client: PoolClient): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id = TICKET_ID_PREFIX + randomBytes(TICKET_ID_RANDOM_BYTES).toString("hex").toUpperCase();
    const exists = await client.query("SELECT 1 FROM tickets WHERE ticket_id = $1", [id]);
    if (!exists.rowCount) return id;
  }
  throw new ApiError(500, "工单编号生成失败, 请重试");
}

async function loadAccount(client: PoolClient, userId: string): Promise<AccountRow> {
  const result = await client.query("SELECT user_id, display_name, role, status FROM users WHERE user_id = $1", [userId]);
  const row = result.rows[0] as AccountRow | undefined;
  if (!row) throw new ApiError(404, "账号不存在");
  return row;
}

async function loadTicket(client: PoolClient, ticketId: string): Promise<TicketRecord> {
  const result = await client.query(SELECT_TICKET + " WHERE t.ticket_id = $1", [ticketId]);
  const row = result.rows[0] as TicketRow | undefined;
  if (!row) throw new ApiError(404, "工单不存在");
  return toRecord(row);
}

/* 事务内锁定工单行: 权限与状态一起校验, 避免并发下重复流转 */
async function lockTicket(client: PoolClient, ticketId: string): Promise<TicketRecord> {
  const result = await client.query(SELECT_TICKET + " WHERE t.ticket_id = $1 FOR UPDATE OF t", [ticketId]);
  const row = result.rows[0] as TicketRow | undefined;
  if (!row) throw new ApiError(404, "工单不存在");
  return toRecord(row);
}

async function insertEvent(
  client: PoolClient,
  input: {
    ticketId: string;
    actorId: string | null;
    action: string;
    fromStatus?: TicketStatus | null;
    toStatus?: TicketStatus | null;
    detail?: unknown;
  },
): Promise<void> {
  await client.query(
    "INSERT INTO ticket_events (ticket_id, actor_id, action, from_status, to_status, detail) VALUES ($1, $2, $3, $4, $5, $6)",
    [
      input.ticketId,
      input.actorId,
      input.action,
      input.fromStatus ?? null,
      input.toStatus ?? null,
      input.detail === undefined || input.detail === null ? null : JSON.stringify(input.detail),
    ],
  );
}

async function insertMessage(
  client: PoolClient,
  ticketId: string,
  authorId: string | null,
  visibility: TicketMessageVisibility,
  body: string,
): Promise<void> {
  const content = body.length > MESSAGE_MAX_LENGTH ? body.slice(0, MESSAGE_MAX_LENGTH) : body;
  await client.query(
    "INSERT INTO ticket_messages (ticket_id, author_id, visibility, body) VALUES ($1, $2, $3, $4)",
    [ticketId, authorId, visibility, content],
  );
}

function insertSystemMessage(client: PoolClient, ticketId: string, body: string): Promise<void> {
  return insertMessage(client, ticketId, null, "system", body);
}

function insertPublicMessage(client: PoolClient, ticketId: string, authorId: string, body: string): Promise<void> {
  return insertMessage(client, ticketId, authorId, "public", body);
}

async function writeTicketAudit(
  client: PoolClient,
  actor: User,
  action: string,
  ticketId: string,
  detail: Record<string, unknown>,
): Promise<void> {
  await writeAudit(
    { actorId: actor.user_id, actorRole: actor.role, action, targetType: "ticket", targetId: ticketId, detail },
    client,
  );
}

function buildPermissions(actor: User, ticket: TicketRecord, reopenCount: number): TicketPermissions {
  const isRequester = ticket.requester_id === actor.user_id;
  const handler = canHandleType(actor.role, ticket.type);
  const operate = !isRequester && canOperateTicket(actor, ticket);
  const open = isOpenStatus(ticket.status);
  const takeover = canTakeOver(actor.role) && handler;
  return {
    can_view_internal: canViewInternalMessage(actor, ticket),
    can_reply: (isRequester || handler) && open,
    can_reply_internal: handler && !isRequester && open,
    can_claim: !isRequester && canHandleType(actor.role, ticket.type) && ticket.status === "待受理" && !ticket.assignee_id,
    can_operate: operate,
    can_request_supplement: operate && ticket.status === "处理中",
    can_resolve: operate && ticket.status === "处理中",
    can_transfer: takeover && TRANSFERABLE_STATUSES.includes(ticket.status),
    can_close: ticket.status === "已解决" && (isRequester || operate),
    can_reopen: ticket.status === "已解决" && isRequester && reopenCount === 0,
    can_cancel: isRequester && isCancelableStatus(ticket.status),
    can_copy: (isRequester && COPYABLE_OWN_STATUSES.includes(ticket.status)) || handler || actor.role === "developer",
  };
}

/* 关联任务读取: 处理角色需要物品说明, 送达凭证与取消原因, 统一走任务审核视图 */
async function loadTargetTask(record: TicketRecord, actor: User): Promise<Task | null> {
  if (record.target_type !== "task" || !record.target_id) return null;
  if (!canViewInternalMessage(actor, record)) return null;
  try {
    return await getTaskForModeration(record.target_id, actor);
  } catch {
    /* 任务行已移除或账号不再具备审核权限时返回空, 不阻断工单详情 */
    return null;
  }
}

/* 详情读取: 消息按可见性裁剪, 非处理角色看不到事件明细 */
async function readDetail(client: PoolClient, ticketId: string, actor: User): Promise<TicketDetail> {
  const record = await loadTicket(client, ticketId);
  if (!canViewTicket(actor, record)) throw new ApiError(403, "无权查看该工单");
  const visibilities = visibleMessageTypes(actor, record);
  const messagesResult = await client.query(
    SELECT_MESSAGE + " AND m.visibility = ANY($2::text[]) ORDER BY m.created_at ASC, m.message_id ASC",
    [ticketId, visibilities],
  );
  const eventsResult = await client.query(SELECT_EVENT + " ORDER BY e.created_at ASC, e.event_id ASC", [ticketId]);
  const events = eventsResult.rows.map(row => toEvent(row as EventRow));
  const reopenCount = events.filter(event => event.action === "reopen").length;
  const internal = canViewInternalMessage(actor, record);
  const targetTask = await loadTargetTask(record, actor);
  const targetEvents = targetTask && record.target_id ? await readTaskEvents(client, record.target_id) : [];
  return {
    ...record,
    messages: messagesResult.rows.map(row => toMessage(row as MessageRow)),
    events: internal ? events : events.map(event => ({ ...event, detail: null })),
    target_task: targetTask,
    target_events: targetEvents,
    reopen_count: reopenCount,
    permissions: buildPermissions(actor, record, reopenCount),
  };
}

/* 认证申请开关: settings 的 verify_enabled, 缺省视为关闭 */
async function isVerifyEnabled(): Promise<boolean> {
  return isSettingEnabled("feature.ticket.certification");
}

type FilterState = { where: string[]; values: unknown[] };

function addFilter(state: FilterState, expression: string, value: unknown): void {
  state.values.push(value);
  state.where.push(expression + " $" + state.values.length);
}

function addKeywordFilter(state: FilterState, keyword: string): void {
  state.values.push(keyword);
  const index = state.values.length;
  state.where.push("(strpos(lower(t.ticket_id), lower($" + index + ")) > 0 OR strpos(lower(t.title), lower($" + index + ")) > 0)");
}

async function runList(
  client: PoolClient,
  state: FilterState,
  orderBy: string,
  limit: number,
  offset: number,
): Promise<TicketListResult> {
  const whereSql = state.where.length ? " WHERE " + state.where.join(" AND ") : "";
  const totalResult = await client.query("SELECT count(*)::int AS total" + TICKET_SOURCE + whereSql, state.values);
  const totalRow = totalResult.rows[0] as { total: number } | undefined;
  const values = state.values.concat([limit, offset]);
  const rowsResult = await client.query(
    SELECT_TICKET_LIST + whereSql + " ORDER BY " + orderBy + " LIMIT $" + (values.length - 1) + " OFFSET $" + values.length,
    values,
  );
  return {
    items: rowsResult.rows.map(row => toSummary(row as TicketSummaryRow)),
    total: totalRow ? Number(totalRow.total) : 0,
    limit,
    offset,
  };
}

/* 本人提交的工单: 停用账号也可查看, 用于受限会话 */
export async function listMyTickets(actor: User, filters: TicketListFilters = {}): Promise<TicketListResult> {
  const state: FilterState = { where: [], values: [] };
  addFilter(state, "t.requester_id =", actor.user_id);
  const type = text(filters.type);
  if (type) {
    if (!isTicketType(type)) throw new ApiError(400, "工单类型不正确");
    addFilter(state, "t.type =", type);
  }
  const status = text(filters.status);
  if (status) {
    if (!isTicketStatus(status)) throw new ApiError(400, "工单状态不正确");
    addFilter(state, "t.status =", status);
  }
  const keyword = text(filters.keyword);
  if (keyword) addKeywordFilter(state, keyword);
  return withClient(client =>
    runList(client, state, "t.created_at DESC", normalizeListLimit(filters.limit), normalizeOffset(filters.offset)),
  );
}

/* 处理队列: 按角色可见类型裁剪, 未认领优先且按创建时间升序 */
export async function listTicketQueue(actor: User, filters: TicketQueueFilters = {}): Promise<TicketListResult> {
  assertActiveAccount(actor);
  if (!isHandlerRole(actor.role)) throw new ApiError(403, "无权查看工单队列");
  const visible = visibleTypesForRole(actor.role);
  if (!visible.length) throw new ApiError(403, "无权查看工单队列");
  const state: FilterState = { where: [], values: [] };
  state.values.push(visible);
  state.where.push("t.type = ANY($" + state.values.length + "::text[])");
  const type = text(filters.type);
  if (type) {
    if (!isTicketType(type)) throw new ApiError(400, "工单类型不正确");
    if (!visible.includes(type)) throw new ApiError(403, "无权查看该类型工单");
    addFilter(state, "t.type =", type);
  }
  const status = text(filters.status);
  if (status) {
    if (!isTicketStatus(status)) throw new ApiError(400, "工单状态不正确");
    addFilter(state, "t.status =", status);
  }
  const assignee = text(filters.assignee);
  if (assignee === "me") addFilter(state, "t.assignee_id =", actor.user_id);
  else if (assignee === "unassigned") state.where.push("t.assignee_id IS NULL");
  else if (assignee) addFilter(state, "t.assignee_id =", assignee);
  const keyword = text(filters.keyword);
  if (keyword) addKeywordFilter(state, keyword);
  return withClient(client =>
    runList(
      client,
      state,
      "(t.status = '待受理' AND t.assignee_id IS NULL) DESC, t.created_at ASC",
      normalizeListLimit(filters.limit),
      normalizeOffset(filters.offset),
    ),
  );
}

export async function getTicketFor(ticketId: string, actor: User): Promise<TicketDetail> {
  const id = validateTicketId(ticketId);
  return withClient(client => readDetail(client, id, actor));
}

type CreateInternalOptions = {
  actor: User;
  requesterId: string;
  copyOf?: string | null;
  bypassDuplicate?: boolean;
  /* 复制工单时排除源工单, 避免与源工单自身重复 */
  excludeTicketId?: string | null;
  originReason?: string | null;
  auditAction: string;
};

/* 提交人状态: 申诉只允许停用账号, 其余类型要求账号可用 */
function assertRequesterCanCreate(type: TicketType, requester: AccountRow): void {
  if (type === "appeal") {
    if (requester.status !== "disabled") throw new ApiError(403, "仅停用账号可以提交账号申诉");
    return;
  }
  if (requester.status !== "active") throw new ApiError(403, "账号已停用, 仅可提交申诉与查看本人信息");
}

/* 关联对象存在性与业务约束: 不能举报本人, 争议仅限任务参与方 */
async function assertTargetReachable(
  client: PoolClient,
  type: TicketType,
  targetType: TicketTargetType | null,
  targetId: string | null,
  requesterId: string,
): Promise<void> {
  if (!targetType || !targetId) return;
  if (targetType === "task") {
    const result = await client.query("SELECT publisher_id, taker_id FROM tasks WHERE order_id = $1", [targetId]);
    const row = result.rows[0] as { publisher_id: string; taker_id: string | null } | undefined;
    if (!row) throw new ApiError(404, "关联任务不存在");
    if (type === "dispute" && row.publisher_id !== requesterId && row.taker_id !== requesterId) {
      throw new ApiError(403, "只有任务参与方可以发起争议");
    }
  }
  if (targetType === "user") {
    const result = await client.query("SELECT 1 FROM users WHERE user_id = $1", [targetId]);
    if (!result.rowCount) throw new ApiError(404, "关联账号不存在");
    if (type === "report" && targetId === requesterId) throw new ApiError(403, "不能举报本人");
  }
}

/* 同一对象只允许一条未结束工单, 申诉另有账号唯一约束; 用事务级咨询锁串行化同一提交人的并发提交 */
async function assertNoOpenDuplicate(
  client: PoolClient,
  type: TicketType,
  requesterId: string,
  targetType: TicketTargetType | null,
  targetId: string | null,
  excludeTicketId?: string | null,
): Promise<void> {
  if (type === "appeal") {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1)::bigint)", ["ticket-appeal:" + requesterId]);
    const result = await client.query(
      "SELECT 1 FROM tickets WHERE requester_id = $1 AND type = 'appeal' AND status = ANY($2::text[]) AND ($3::text IS NULL OR ticket_id <> $3) LIMIT 1",
      [requesterId, OPEN_STATUSES, excludeTicketId ?? null],
    );
    if (result.rowCount) throw new ApiError(409, "同一账号只能有一条未结束的申诉");
    return;
  }
  if (!targetType || !targetId) return;
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1)::bigint)", [
    "ticket-target:" + requesterId + ":" + targetType + ":" + targetId,
  ]);
  const result = await client.query(
    "SELECT ticket_id FROM tickets WHERE requester_id = $1 AND target_type = $2 AND target_id = $3 AND status = ANY($4::text[]) AND ($5::text IS NULL OR ticket_id <> $5) LIMIT 1",
    [requesterId, targetType, targetId, OPEN_STATUSES, excludeTicketId ?? null],
  );
  if (result.rowCount) throw new ApiError(409, "该对象已有未结束的工单, 请先等待原工单结束");
}

async function createTicketInternal(input: TicketCreateInput, options: CreateInternalOptions): Promise<TicketDetail> {
  const type = normalizeType(input.type);
  const title = requireLength(input.title, TITLE_MAX_LENGTH, "工单标题");
  const body = requireLength(input.body, BODY_MAX_LENGTH, "工单内容");
  if (type === "verify" && !(await isVerifyEnabled())) {
    throw new ApiError(403, "认证申请功能未开启");
  }
  /* 维护模式限制普通用户与员工的新建与提交, 申诉入口保持可用, 开发者不受影响 */
  if (type !== "appeal" && options.actor.role !== "developer" && (await isSettingEnabled("maintenance.enabled"))) {
    throw new ApiError(503, "系统维护中, 暂时不能提交工单");
  }
  const priority = normalizePriority(type, input.priority, options.actor.role);
  const target = resolveTicketTarget(type, options.requesterId, input.target_type, input.target_id);
  return withTransaction(async client => {
    const requester = await loadAccount(client, options.requesterId);
    assertRequesterCanCreate(type, requester);
    await assertTargetReachable(client, type, target.targetType, target.targetId, requester.user_id);
    if (!options.bypassDuplicate) {
      await assertNoOpenDuplicate(client, type, requester.user_id, target.targetType, target.targetId, options.excludeTicketId);
    }
    const ticketId = await generateTicketId(client);
    await client.query(
      "INSERT INTO tickets (ticket_id, type, title, body, requester_id, target_type, target_id, status, priority, copy_of, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, '待受理', $8, $9, $10)",
      [ticketId, type, title, body, requester.user_id, target.targetType, target.targetId, priority, options.copyOf ?? null, options.actor.user_id],
    );
    await insertEvent(client, {
      ticketId,
      actorId: options.actor.user_id,
      action: "create",
      fromStatus: null,
      toStatus: "待受理",
      detail: {
        type,
        priority,
        target_type: target.targetType,
        target_id: target.targetId,
        requester_id: requester.user_id,
        copy_of: options.copyOf ?? null,
      },
    });
    await insertSystemMessage(
      client,
      ticketId,
      "工单已提交, 类型: " + TICKET_TYPE_LABELS[type] + ", 当前状态: 待受理, 请等待处理人受理",
    );
    await writeTicketAudit(client, options.actor, options.auditAction, ticketId, {
      type,
      priority,
      target_type: target.targetType,
      target_id: target.targetId,
      requester_id: requester.user_id,
      copy_of: options.copyOf ?? null,
      origin_reason: options.originReason ?? null,
    });
    return readDetail(client, ticketId, options.actor);
  });
}

/* 提交工单: 登录用户可建举报, 争议与反馈, 停用账号只在申诉入口提交 */
export async function createTicket(input: TicketCreateInput, actor: User): Promise<TicketDetail> {
  return createTicketInternal(input, { actor, requesterId: actor.user_id, auditAction: "ticket.create" });
}

/* 账号申诉: 由申诉接口调用, 类型与关联对象固定为申诉与本人账号 */
export async function createAppealTicket(input: TicketCreateInput, actor: User): Promise<TicketDetail> {
  return createTicketInternal(
    { ...input, type: "appeal", target_type: "user", target_id: actor.user_id },
    { actor, requesterId: actor.user_id, auditAction: "ticket.create" },
  );
}

/* 开发者代建: 可指定提交人与任意类型, 不受同一对象唯一限制, 必须填写代建原因 */
export async function createDeveloperTicket(input: TicketDevCreateInput, actor: User): Promise<TicketDetail> {
  if (actor.role !== "developer") throw new ApiError(403, "仅开发者可以代建工单");
  const requesterId = requireText(input.requester_id, "提交人账号");
  const reason = requireLength(input.reason, REASON_MAX_LENGTH, "代建原因");
  return createTicketInternal(input, {
    actor,
    requesterId,
    bypassDuplicate: true,
    originReason: reason,
    auditAction: "ticket.create.dev",
  });
}

export async function claimTicket(ticketId: string, actor: User): Promise<TicketDetail> {
  const id = validateTicketId(ticketId);
  assertActiveAccount(actor);
  return withTransaction(async client => {
    const record = await lockTicket(client, id);
    const denial = claimDenial(actor, record);
    if (denial) throw new ApiError(denial.status, denial.message);
    const updated = await client.query(
      "UPDATE tickets SET status = '处理中', assignee_id = $2, updated_at = now() WHERE ticket_id = $1 AND status = '待受理' AND assignee_id IS NULL RETURNING ticket_id",
      [id, actor.user_id],
    );
    if (!updated.rowCount) throw new ApiError(409, "工单已被其他处理人认领");
    await insertEvent(client, {
      ticketId: id,
      actorId: actor.user_id,
      action: "claim",
      fromStatus: "待受理",
      toStatus: "处理中",
      detail: { type: record.type, priority: record.priority },
    });
    await insertSystemMessage(client, id, "工单已被处理人认领, 正在处理");
    await writeTicketAudit(client, actor, "ticket.claim", id, { type: record.type, from_status: "待受理", to_status: "处理中" });
    return readDetail(client, id, actor);
  });
}

/* 要求补充: 处理中 -> 待补充, 必须填写补充说明 */
export async function requestSupplementTicket(ticketId: string, actor: User, input: TicketNoteInput): Promise<TicketDetail> {
  const id = validateTicketId(ticketId);
  assertActiveAccount(actor);
  const note = requireLength(input.note, MESSAGE_MAX_LENGTH, "补充说明");
  return withTransaction(async client => {
    const record = await lockTicket(client, id);
    const denial = operateDenial(actor, record);
    if (denial) throw new ApiError(denial.status, denial.message);
    if (record.status !== "处理中") throw new ApiError(409, "仅处理中的工单可以要求补充");
    const updated = await client.query(
      "UPDATE tickets SET status = '待补充', updated_at = now() WHERE ticket_id = $1 AND status = '处理中' AND (assignee_id = $2 OR $3::boolean) RETURNING ticket_id",
      [id, actor.user_id, canTakeOver(actor.role)],
    );
    if (!updated.rowCount) throw new ApiError(409, "工单状态已变更, 请刷新后重试");
    await insertEvent(client, {
      ticketId: id,
      actorId: actor.user_id,
      action: "supplement",
      fromStatus: "处理中",
      toStatus: "待补充",
      detail: { note },
    });
    await insertPublicMessage(client, id, actor.user_id, note);
    await insertSystemMessage(client, id, "处理人要求补充材料, 请提交人回复后继续处理");
    await writeTicketAudit(client, actor, "ticket.supplement", id, { type: record.type, from_status: "处理中", to_status: "待补充" });
    return readDetail(client, id, actor);
  });
}

/* 解决或驳回: 处理中 -> 已解决或已驳回, 必须填写结论 */
export async function resolveTicket(ticketId: string, actor: User, input: TicketResolveInput): Promise<TicketDetail> {
  const id = validateTicketId(ticketId);
  assertActiveAccount(actor);
  const decision = text(input.decision);
  if (decision !== "resolve" && decision !== "reject") throw new ApiError(400, "请选择解决或驳回");
  const resolution = requireLength(input.resolution, RESOLUTION_MAX_LENGTH, "处理结论");
  const nextStatus: TicketStatus = decision === "resolve" ? "已解决" : "已驳回";
  return withTransaction(async client => {
    const record = await lockTicket(client, id);
    const denial = operateDenial(actor, record);
    if (denial) throw new ApiError(denial.status, denial.message);
    if (record.status !== "处理中") throw new ApiError(409, "仅处理中的工单可以给出结论");
    const sql = decision === "resolve"
      ? "UPDATE tickets SET status = '已解决', resolution = $3, resolved_at = now(), closed_at = NULL, updated_at = now() WHERE ticket_id = $1 AND status = '处理中' AND (assignee_id = $2 OR $4::boolean) RETURNING ticket_id"
      : "UPDATE tickets SET status = '已驳回', resolution = $3, resolved_at = NULL, closed_at = NULL, updated_at = now() WHERE ticket_id = $1 AND status = '处理中' AND (assignee_id = $2 OR $4::boolean) RETURNING ticket_id";
    const updated = await client.query(sql, [id, actor.user_id, resolution, canTakeOver(actor.role)]);
    if (!updated.rowCount) throw new ApiError(409, "工单状态已变更, 请刷新后重试");
    await insertEvent(client, {
      ticketId: id,
      actorId: actor.user_id,
      action: decision === "resolve" ? "resolve" : "reject",
      fromStatus: "处理中",
      toStatus: nextStatus,
      detail: { resolution },
    });
    await insertPublicMessage(client, id, actor.user_id, resolution);
    await insertSystemMessage(client, id, "工单状态变更为" + nextStatus);
    await writeTicketAudit(client, actor, decision === "resolve" ? "ticket.resolve" : "ticket.reject", id, {
      type: record.type,
      from_status: "处理中",
      to_status: nextStatus,
      resolution,
    });
    return readDetail(client, id, actor);
  });
}

/* 转派或接管: 管理员与开发者可用, 目标账号必须能处理该类型 */
export async function transferTicket(ticketId: string, actor: User, input: TicketTransferInput): Promise<TicketDetail> {
  const id = validateTicketId(ticketId);
  assertActiveAccount(actor);
  if (!canTakeOver(actor.role)) throw new ApiError(403, "仅管理员与开发者可以转派工单");
  const assigneeId = requireText(input.assignee_id, "转派处理人");
  const note = optionalLength(input.note, MESSAGE_MAX_LENGTH, "转派说明");
  return withTransaction(async client => {
    const record = await lockTicket(client, id);
    if (!canHandleType(actor.role, record.type)) throw new ApiError(403, "无权转派该类型工单");
    if (!TRANSFERABLE_STATUSES.includes(record.status)) throw new ApiError(409, "工单已结束, 不能转派");
    const target = await loadAccount(client, assigneeId);
    if (target.role === "user") throw new ApiError(403, "仅可转派给处理角色");
    if (target.status !== "active") throw new ApiError(403, "转派账号已停用");
    if (!canHandleType(target.role, record.type)) throw new ApiError(403, "该账号无权处理此类型工单");
    if (target.user_id === record.requester_id) throw new ApiError(403, "不能转派给工单提交人");
    const updated = await client.query(
      "UPDATE tickets SET assignee_id = $2, status = CASE WHEN status = '待受理' THEN '处理中' ELSE status END, updated_at = now() WHERE ticket_id = $1 AND status = ANY($3::text[]) RETURNING status",
      [id, target.user_id, TRANSFERABLE_STATUSES],
    );
    if (!updated.rowCount) throw new ApiError(409, "工单状态已变更, 请刷新后重试");
    const toStatus = (updated.rows[0] as { status: string }).status as TicketStatus;
    await insertEvent(client, {
      ticketId: id,
      actorId: actor.user_id,
      action: "transfer",
      fromStatus: record.status,
      toStatus,
      detail: { from_assignee_id: record.assignee_id, to_assignee_id: target.user_id, note },
    });
    if (note) await insertMessage(client, id, actor.user_id, "internal", note);
    await insertSystemMessage(client, id, "工单已转交新的处理人, 继续处理");
    await writeTicketAudit(client, actor, "ticket.transfer", id, {
      type: record.type,
      from_assignee_id: record.assignee_id,
      to_assignee_id: target.user_id,
      from_status: record.status,
      to_status: toStatus,
    });
    return readDetail(client, id, actor);
  });
}

/* 关闭: 已解决 -> 已关闭, 提交人或处理人确认 */
export async function closeTicket(ticketId: string, actor: User, input: TicketNoteInput = {}): Promise<TicketDetail> {
  const id = validateTicketId(ticketId);
  const note = optionalLength(input.note, MESSAGE_MAX_LENGTH, "关闭说明");
  return withTransaction(async client => {
    const record = await lockTicket(client, id);
    const isRequester = record.requester_id === actor.user_id;
    const takeover = canTakeOver(actor.role) && canHandleType(actor.role, record.type);
    const operate = !isRequester && canOperateTicket(actor, record);
    if (!isRequester && !operate) throw new ApiError(403, "仅提交人或工单处理人可以关闭工单");
    if (record.status !== "已解决") throw new ApiError(409, "仅已解决的工单可以关闭");
    const updated = await client.query(
      "UPDATE tickets SET status = '已关闭', closed_at = now(), updated_at = now() WHERE ticket_id = $1 AND status = '已解决' AND (requester_id = $2 OR assignee_id = $2 OR $3::boolean) RETURNING ticket_id",
      [id, actor.user_id, takeover],
    );
    if (!updated.rowCount) throw new ApiError(409, "工单状态已变更, 请刷新后重试");
    await insertEvent(client, {
      ticketId: id,
      actorId: actor.user_id,
      action: "close",
      fromStatus: "已解决",
      toStatus: "已关闭",
      detail: { note },
    });
    if (note) await insertPublicMessage(client, id, actor.user_id, note);
    await insertSystemMessage(client, id, "工单已关闭, 如仍有问题可重新提起");
    await writeTicketAudit(client, actor, "ticket.close", id, { type: record.type, from_status: "已解决", to_status: "已关闭" });
    return readDetail(client, id, actor);
  });
}

/* 重新打开: 已解决 -> 处理中, 仅提交人且只允许一次 */
export async function reopenTicket(ticketId: string, actor: User, input: TicketReasonInput = {}): Promise<TicketDetail> {
  const id = validateTicketId(ticketId);
  const reason = optionalLength(input.reason, MESSAGE_MAX_LENGTH, "重新打开原因");
  return withTransaction(async client => {
    const record = await lockTicket(client, id);
    if (record.requester_id !== actor.user_id) throw new ApiError(403, "仅提交人可以重新打开工单");
    if (record.status !== "已解决") throw new ApiError(409, "仅已解决的工单可以重新打开");
    const counted = await client.query("SELECT count(*)::int AS total FROM ticket_events WHERE ticket_id = $1 AND action = 'reopen'", [id]);
    const total = Number((counted.rows[0] as { total: number }).total);
    if (total >= 1) throw new ApiError(409, "工单只能重新打开一次");
    const updated = await client.query(
      "UPDATE tickets SET status = '处理中', resolved_at = NULL, closed_at = NULL, updated_at = now() WHERE ticket_id = $1 AND status = '已解决' AND requester_id = $2 RETURNING ticket_id",
      [id, actor.user_id],
    );
    if (!updated.rowCount) throw new ApiError(409, "工单状态已变更, 请刷新后重试");
    await insertEvent(client, {
      ticketId: id,
      actorId: actor.user_id,
      action: "reopen",
      fromStatus: "已解决",
      toStatus: "处理中",
      detail: { reason },
    });
    if (reason) await insertPublicMessage(client, id, actor.user_id, reason);
    await insertSystemMessage(client, id, "提交人重新打开了工单, 转回处理中");
    await writeTicketAudit(client, actor, "ticket.reopen", id, { type: record.type, from_status: "已解决", to_status: "处理中" });
    return readDetail(client, id, actor);
  });
}

/* 撤销: 未结束的本人可撤销, 已解决与终态不可撤销 */
export async function cancelTicket(ticketId: string, actor: User, input: TicketReasonInput = {}): Promise<TicketDetail> {
  const id = validateTicketId(ticketId);
  const reason = optionalLength(input.reason, MESSAGE_MAX_LENGTH, "撤销原因");
  return withTransaction(async client => {
    const record = await lockTicket(client, id);
    if (record.requester_id !== actor.user_id) throw new ApiError(403, "仅提交人可以撤销工单");
    if (!isCancelableStatus(record.status)) throw new ApiError(409, "当前状态不可撤销");
    const updated = await client.query(
      "UPDATE tickets SET status = '已撤销', updated_at = now() WHERE ticket_id = $1 AND status = $3 AND requester_id = $2 RETURNING ticket_id",
      [id, actor.user_id, record.status],
    );
    if (!updated.rowCount) throw new ApiError(409, "工单状态已变更, 请刷新后重试");
    await insertEvent(client, {
      ticketId: id,
      actorId: actor.user_id,
      action: "cancel",
      fromStatus: record.status,
      toStatus: "已撤销",
      detail: { reason },
    });
    if (reason) await insertPublicMessage(client, id, actor.user_id, reason);
    await insertSystemMessage(client, id, "提交人撤销了工单");
    await writeTicketAudit(client, actor, "ticket.cancel", id, { type: record.type, from_status: record.status, to_status: "已撤销" });
    return readDetail(client, id, actor);
  });
}

/* 复制工单: 提交人复制本人已结束工单, 处理角色复制可见工单, 开发者可指定提交人 */
export async function copyTicket(ticketId: string, actor: User, input: TicketCopyInput = {}): Promise<TicketDetail> {
  const id = validateTicketId(ticketId);
  const source = await withClient(client => loadTicket(client, id));
  if (!canViewTicket(actor, source)) throw new ApiError(403, "无权查看该工单");
  const isRequester = source.requester_id === actor.user_id;
  if (isRequester) {
    if (!COPYABLE_OWN_STATUSES.includes(source.status)) throw new ApiError(409, "仅已结束的本人工单可以复制");
  } else if (!isHandlerRole(actor.role)) {
    throw new ApiError(403, "无权复制该工单");
  }
  const title = optionalLength(input.title, TITLE_MAX_LENGTH, "工单标题") ?? source.title;
  const body = optionalLength(input.body, BODY_MAX_LENGTH, "工单内容") ?? source.body;
  const overrideRequester = text(input.requester_id);
  if (overrideRequester && actor.role !== "developer") throw new ApiError(403, "仅开发者可以指定提交人");
  const requesterId = overrideRequester || source.requester_id;
  return createTicketInternal(
    {
      type: source.type,
      title,
      body,
      target_type: source.target_type,
      target_id: source.target_id,
      priority: source.priority,
    },
    {
      actor,
      requesterId,
      copyOf: source.ticket_id,
      bypassDuplicate: isHandlerRole(actor.role),
      excludeTicketId: source.ticket_id,
      auditAction: "ticket.copy",
    },
  );
}

/* 工单消息: 公开回复进入时间线, 内部备注只对处理角色可见, 补充回复回到处理中 */
export async function postTicketMessage(ticketId: string, actor: User, input: TicketMessageInput): Promise<TicketDetail> {
  const id = validateTicketId(ticketId);
  const body = requireLength(input.body, MESSAGE_MAX_LENGTH, "消息内容");
  const rawVisibility = text(input.visibility);
  const visibility: TicketMessageVisibility = rawVisibility ? (rawVisibility as TicketMessageVisibility) : "public";
  if (visibility !== "public" && visibility !== "internal") throw new ApiError(400, "消息可见性取值不正确");
  return withTransaction(async client => {
    const record = await lockTicket(client, id);
    if (!canViewTicket(actor, record)) throw new ApiError(403, "无权查看该工单");
    const isRequester = record.requester_id === actor.user_id;
    if (visibility === "internal" && !canViewInternalMessage(actor, record)) {
      throw new ApiError(403, "无权撰写内部备注");
    }
    if (isTerminalStatus(record.status)) throw new ApiError(409, "工单已结束, 不能再回复");
    await insertMessage(client, id, actor.user_id, visibility, body);
    let toStatus: TicketStatus | null = null;
    if (isRequester && record.status === "待补充" && visibility === "public") {
      const updated = await client.query(
        "UPDATE tickets SET status = '处理中', updated_at = now() WHERE ticket_id = $1 AND status = '待补充' RETURNING ticket_id",
        [id],
      );
      if (updated.rowCount) {
        toStatus = "处理中";
        await insertEvent(client, {
          ticketId: id,
          actorId: actor.user_id,
          action: "reply",
          fromStatus: "待补充",
          toStatus: "处理中",
          detail: { visibility },
        });
        await insertSystemMessage(client, id, "提交人已补充材料, 工单转回处理中");
      }
    }
    if (isHandlerRole(actor.role) && !isRequester) {
      await writeTicketAudit(client, actor, "ticket.message", id, {
        type: record.type,
        visibility,
        from_status: record.status,
        to_status: toStatus ?? record.status,
      });
    }
    return readDetail(client, id, actor);
  });
}
