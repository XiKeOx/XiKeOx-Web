import { randomBytes } from "node:crypto";
import type { PoolClient, QueryResultRow } from "pg";
import { getPool, withClient } from "./db";
import { ApiError } from "./api";
import { hashPassword } from "./auth";
import { writeAudit } from "./audit";
import { safeNotifyEvent } from "./notify-events";
import { ROLE_LABELS, type AccountStatus, type Role, isRole, ACCOUNT_STATUSES } from "../roles";
import type { User } from "../tasks";
import { TICKET_TYPE_LABELS, type TicketType } from "./ticket-routing";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./config";

/* 账号治理服务: 列表, 创建, 角色与状态调整, 口令重置与强制下线, 以及审计检索。
   权限在服务端按操作者角色逐项判定, 每次写操作与业务变更同事务写入审计。作者: XiKeOx */

/* 审计动作标识: 管理端按动作筛选时使用同一套取值 */
export const AUDIT_ACTIONS = {
  create: "account.create",
  roleChange: "account.role_change",
  statusChange: "account.status_change",
  resetPassword: "account.reset_password",
  revokeSessions: "account.revoke_sessions",
} as const;

const CREATABLE_ROLES: Role[] = ["user", "reviewer", "admin"];
const TEMP_PASSWORD_LENGTH = 12;
/* 排除易混淆字符, 便于管理员口头或书面转交临时口令 */
const TEMP_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const USER_ID_PATTERN = /^[A-Za-z0-9_-]{4,32}$/;
const MAX_DISPLAY_NAME = 20;
const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 100;

export type ManagedUser = {
  user_id: string;
  display_name: string;
  role: Role;
  status: AccountStatus;
  verified: boolean;
  must_change_password: boolean;
  created_at: string;
  updated_at: string;
  session_count: number;
};

export type UserListQuery = {
  keyword?: string | null;
  role?: string | null;
  status?: string | null;
  page?: string | number | null;
  pageSize?: string | number | null;
};

export type UserListResult = {
  items: ManagedUser[];
  total: number;
  page: number;
  pageSize: number;
};

export type CreateUserInput = {
  user_id?: unknown;
  display_name?: unknown;
  role?: unknown;
  password?: unknown;
};

export type UpdateUserInput = {
  role?: unknown;
  status?: unknown;
};

export type TemporaryCredential = {
  user: ManagedUser;
  temporary_password: string;
};

type AccountRow = QueryResultRow & {
  user_id: string;
  display_name: string;
  role: Role;
  status: AccountStatus;
  verified: boolean;
  must_change_password: boolean;
  created_at: Date;
  updated_at: Date;
  session_count?: number;
};

const USER_COLUMNS =
  "u.user_id, u.display_name, u.role, u.status, u.verified, u.must_change_password, u.created_at, u.updated_at, (SELECT count(*) FROM sessions s WHERE s.user_id = u.user_id AND s.expires_at > now())::int AS session_count";

function toManagedUser(row: AccountRow): ManagedUser {
  return {
    user_id: row.user_id,
    display_name: row.display_name,
    role: row.role,
    status: row.status,
    verified: row.verified === true,
    must_change_password: row.must_change_password === true,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
    session_count: Number(row.session_count ?? 0),
  };
}

function parsePage(value: unknown, fallback: number, maximum?: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  const integer = Math.floor(parsed);
  if (integer < 1) return fallback;
  return maximum ? Math.min(integer, maximum) : integer;
}

/* 关键字按字面量匹配, 转义 LIKE 通配符避免输入 % 或 _ 扩大检索范围 */
function likePattern(value: string): string {
  return "%" + value.replace(/[\\%_]/g, character => "\\" + character) + "%";
}

function generateTemporaryPassword(): string {
  const bytes = randomBytes(TEMP_PASSWORD_LENGTH);
  let password = "";
  for (let index = 0; index < TEMP_PASSWORD_LENGTH; index += 1) {
    password += TEMP_PASSWORD_ALPHABET[bytes[index] % TEMP_PASSWORD_ALPHABET.length];
  }
  return password;
}

/* 事务出口: 检查, 写入, 清除会话与审计在同一事务内提交或回滚 */
/* 初始密码与重置密码: 未提供时随机生成; 提供时按账号口令长度校验 */
function resolveAccountPassword(value: unknown, label = "初始密码"): string {
  if (typeof value !== "string" || !value.trim()) return generateTemporaryPassword();
  if (value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) {
    throw new ApiError(400, label + "须为" + PASSWORD_MIN_LENGTH + "到" + PASSWORD_MAX_LENGTH + "位");
  }
  return value;
}

async function runInTransaction<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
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

async function lockAccount(client: PoolClient, targetId: string): Promise<AccountRow> {
  const result = await client.query("SELECT " + USER_COLUMNS + " FROM users u WHERE u.user_id = $1 FOR UPDATE", [targetId]);
  const row = result.rows[0] as AccountRow | undefined;
  if (!row) throw new ApiError(404, "账号不存在或已被移除");
  return row;
}

async function reloadManagedUser(targetId: string): Promise<ManagedUser> {
  const result = await getPool().query("SELECT " + USER_COLUMNS + " FROM users u WHERE u.user_id = $1", [targetId]);
  const row = result.rows[0] as AccountRow | undefined;
  if (!row) throw new ApiError(404, "账号不存在或已被移除");
  return toManagedUser(row);
}

/* 操作者能力边界: 不能操作本人; 管理员仅普通用户与审核员; 开发者除开发者账号 */
function assertCanManageAccount(actor: User, target: { user_id: string; role: Role }): void {
  if (actor.role !== "admin" && actor.role !== "developer") throw new ApiError(403, "无权管理账号");
  if (target.user_id === actor.user_id) throw new ApiError(403, "不能修改本人账号的角色或状态");
  if (actor.role === "admin" && target.role !== "user" && target.role !== "reviewer") {
    throw new ApiError(403, "管理员只能管理普通用户与审核员");
  }
  if (actor.role === "developer" && target.role === "developer") {
    throw new ApiError(403, "开发者账号只能由后端配置维护");
  }
}

function assertAssignableRole(actor: User, nextRole: Role): void {
  if (!CREATABLE_ROLES.includes(nextRole)) throw new ApiError(403, "不能授予开发者角色");
  if (actor.role === "admin" && nextRole !== "user" && nextRole !== "reviewer") {
    throw new ApiError(403, "管理员只能在普通用户与审核员之间调整角色");
  }
}

function requireAdminActor(actor: User): void {
  if (actor.role !== "admin" && actor.role !== "developer") throw new ApiError(403, "无权管理账号");
}

export async function listUsers(actor: User, query: UserListQuery): Promise<UserListResult> {
  requireAdminActor(actor);
  const page = parsePage(query.page, 1);
  const pageSize = parsePage(query.pageSize, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  /* 开发者身份由配置文件维护, 不在账号管理列表中展示或管理 */
  const conditions: string[] = ["u.role <> 'developer'"];
  const values: unknown[] = [];
  const keyword = (query.keyword || "").trim();
  if (keyword) {
    if (keyword.length > 40) throw new ApiError(400, "关键字不能超过40字");
    values.push(likePattern(keyword));
    const placeholder = "$" + values.length;
    conditions.push("(u.user_id ILIKE " + placeholder + " OR u.display_name ILIKE " + placeholder + ")");
  }
  const role = query.role || "";
  if (role) {
    if (!isRole(role)) throw new ApiError(400, "角色筛选条件无效");
    values.push(role);
    conditions.push("u.role = $" + values.length);
  }
  const status = query.status || "";
  if (status) {
    if (!(ACCOUNT_STATUSES as readonly string[]).includes(status)) throw new ApiError(400, "状态筛选条件无效");
    values.push(status);
    conditions.push("u.status = $" + values.length);
  }
  const where = conditions.length ? " WHERE " + conditions.join(" AND ") : "";
  const countValues = [...values];
  const totalResult = await getPool().query("SELECT count(*)::int AS total FROM users u" + where, countValues);
  const limitValues = [...values, pageSize, (page - 1) * pageSize];
  const listResult = await getPool().query(
    "SELECT " + USER_COLUMNS + " FROM users u" + where + " ORDER BY u.created_at DESC, u.user_id ASC LIMIT $" + (values.length + 1) + " OFFSET $" + (values.length + 2),
    limitValues,
  );
  const total = Number((totalResult.rows[0] as { total?: number } | undefined)?.total ?? 0);
  return {
    items: (listResult.rows as AccountRow[]).map(toManagedUser),
    total,
    page,
    pageSize,
  };
}

export async function createUserAccount(actor: User, input: CreateUserInput): Promise<TemporaryCredential> {
  if (actor.role !== "developer") throw new ApiError(403, "只有开发者可以创建账号");
  const userId = typeof input.user_id === "string" ? input.user_id.trim() : "";
  const displayName = typeof input.display_name === "string" ? input.display_name.trim() : "";
  const role = typeof input.role === "string" ? input.role : "";
  if (!USER_ID_PATTERN.test(userId)) throw new ApiError(400, "学号须为4到32位字母, 数字, 下划线或连字符");
  if (!displayName || displayName.length > MAX_DISPLAY_NAME) throw new ApiError(400, "昵称须为1到20字");
  if (!isRole(role) || !CREATABLE_ROLES.includes(role)) throw new ApiError(400, "账号角色只能是普通用户, 审核员或管理员");
  const temporaryPassword = resolveAccountPassword(input.password);
  const createdAt = new Date(Math.floor(Date.now() / 1000) * 1000);
  const passwordHash = await hashPassword(temporaryPassword, createdAt);
  await runInTransaction(async client => {
    try {
      await client.query(
        "INSERT INTO users (user_id, display_name, password_hash, role, must_change_password, created_at) VALUES ($1, $2, $3, $4, TRUE, $5)",
        [userId, displayName, passwordHash, role, createdAt],
      );
    } catch (error) {
      if ((error as { code?: string }).code === "23505") throw new ApiError(409, "该学号已存在, 请换一个学号");
      throw error;
    }
    await writeAudit({
      actorId: actor.user_id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.create,
      targetType: "user",
      targetId: userId,
      detail: { role, display_name: displayName, temporary_password_issued: true },
    }, client);
  });
  const created = await reloadManagedUser(userId);
  await safeNotifyEvent("account.updated", { title: "账号已创建", body: "你的账号已由开发者创建, 首次登录需要修改密码", refType: "user", refId: userId, dedupeKey: String(Date.now()) }, { targetUserId: userId, operatorId: actor.user_id });
  return { user: created, temporary_password: temporaryPassword };
}

export async function updateUserAccount(actor: User, targetId: string, input: UpdateUserInput): Promise<ManagedUser> {
  requireAdminActor(actor);
  const hasRole = input.role !== undefined && input.role !== null && input.role !== "";
  const hasStatus = input.status !== undefined && input.status !== null && input.status !== "";
  if (!hasRole && !hasStatus) throw new ApiError(400, "没有需要变更的字段");
  const nextRole = hasRole ? (typeof input.role === "string" ? input.role : "") : null;
  if (hasRole && (!isRole(nextRole) || !CREATABLE_ROLES.includes(nextRole))) throw new ApiError(400, "目标角色无效");
  const nextStatus = hasStatus ? (typeof input.status === "string" ? input.status : "") : null;
  if (hasStatus && !(ACCOUNT_STATUSES as readonly string[]).includes(nextStatus || "")) throw new ApiError(400, "目标状态无效");
  await runInTransaction(async client => {
    const target = await lockAccount(client, targetId);
    assertCanManageAccount(actor, target);
    if (hasRole) {
      if (nextRole === target.role) throw new ApiError(400, "角色与当前一致, 无需调整");
      assertAssignableRole(actor, nextRole as Role);
      await client.query("UPDATE users SET role = $2, updated_at = now() WHERE user_id = $1", [targetId, nextRole]);
      await client.query("DELETE FROM sessions WHERE user_id = $1", [targetId]);
      await writeAudit({
        actorId: actor.user_id,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.roleChange,
        targetType: "user",
        targetId,
        detail: { from: target.role, to: nextRole, sessions_revoked: true },
      }, client);
    }
    if (hasStatus) {
      if (nextStatus === target.status) throw new ApiError(400, "状态与当前一致, 无需调整");
      await client.query("UPDATE users SET status = $2, updated_at = now() WHERE user_id = $1", [targetId, nextStatus]);
      await client.query("DELETE FROM sessions WHERE user_id = $1", [targetId]);
      await writeAudit({
        actorId: actor.user_id,
        actorRole: actor.role,
        action: AUDIT_ACTIONS.statusChange,
        targetType: "user",
        targetId,
        detail: { from: target.status, to: nextStatus, sessions_revoked: true },
      }, client);
    }
  });
  const updated = await reloadManagedUser(targetId);
  await safeNotifyEvent("account.updated", { title: "账号信息已变更", body: "你的账号角色或状态已被管理员调整, 如非本人操作请提交工单", refType: "user", refId: targetId, dedupeKey: String(Date.now()) }, { targetUserId: targetId, operatorId: actor.user_id });
  return updated;
}

export async function resetUserPassword(actor: User, targetId: string, password?: unknown): Promise<TemporaryCredential> {
  requireAdminActor(actor);
  const temporaryPassword = resolveAccountPassword(password, "新密码");
  let passwordHash = "";
  await runInTransaction(async client => {
    const target = await lockAccount(client, targetId);
    assertCanManageAccount(actor, target);
    passwordHash = await hashPassword(temporaryPassword, target.created_at);
    await client.query(
      "UPDATE users SET password_hash = $2, must_change_password = TRUE, updated_at = now() WHERE user_id = $1",
      [targetId, passwordHash],
    );
    await client.query("DELETE FROM sessions WHERE user_id = $1", [targetId]);
    await writeAudit({
      actorId: actor.user_id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.resetPassword,
      targetType: "user",
      targetId,
      detail: { must_change_password: true, sessions_revoked: true },
    }, client);
  });
  const user = await reloadManagedUser(targetId);
  await safeNotifyEvent("account.updated", { title: "密码已重置", body: "管理员已重置你的密码, 请使用临时密码登录并立即修改", refType: "user", refId: targetId, dedupeKey: String(Date.now()) }, { targetUserId: targetId, operatorId: actor.user_id });
  return { user, temporary_password: temporaryPassword };
}

export async function revokeUserSessions(actor: User, targetId: string): Promise<{ removed: number; user: ManagedUser }> {
  requireAdminActor(actor);
  let removed = 0;
  await runInTransaction(async client => {
    const target = await lockAccount(client, targetId);
    assertCanManageAccount(actor, target);
    const result = await client.query("DELETE FROM sessions WHERE user_id = $1", [targetId]);
    removed = result.rowCount ?? 0;
    await writeAudit({
      actorId: actor.user_id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.revokeSessions,
      targetType: "user",
      targetId,
      detail: { removed_sessions: removed },
    }, client);
  });
  const user = await reloadManagedUser(targetId);
  await safeNotifyEvent("account.updated", { title: "登录状态已失效", body: "你的登录会话已被管理员清除, 请重新登录", refType: "user", refId: targetId, dedupeKey: String(Date.now()) }, { targetUserId: targetId, operatorId: actor.user_id });
  return { removed, user };
}

export type AuditLogItem = {
  log_id: string;
  actor_id: string;
  actor_name: string;
  actor_role: string;
  action: string;
  target_type: string;
  target_id: string | null;
  detail: unknown;
  created_at: string;
};

export type AuditListQuery = {
  from?: string | null;
  to?: string | null;
  actor?: string | null;
  action?: string | null;
  page?: string | number | null;
  pageSize?: string | number | null;
};

export type AuditListResult = {
  items: AuditLogItem[];
  total: number;
  page: number;
  pageSize: number;
  actions: string[];
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

/* 审计检索: 只读, 仅管理员与开发者可用, 结果按操作者与动作检索 */
export async function listAuditLogs(actor: User, query: AuditListQuery): Promise<AuditListResult> {
  requireAdminActor(actor);
  const page = parsePage(query.page, 1);
  const pageSize = parsePage(query.pageSize, 20, MAX_PAGE_SIZE);
  const conditions: string[] = [];
  const values: unknown[] = [];
  const from = (query.from || "").trim();
  if (from) {
    if (!validDate(from)) throw new ApiError(400, "开始日期格式应为 yyyy-MM-dd");
    values.push(from);
    conditions.push("l.created_at >= ($" + values.length + "::date + time '00:00:00') AT TIME ZONE 'Asia/Shanghai'");
  }
  const to = (query.to || "").trim();
  if (to) {
    if (!validDate(to)) throw new ApiError(400, "结束日期格式应为 yyyy-MM-dd");
    values.push(to);
    conditions.push("l.created_at <= ($" + values.length + "::date + time '23:59:59.999') AT TIME ZONE 'Asia/Shanghai'");
  }
  const actorKeyword = (query.actor || "").trim();
  if (actorKeyword) {
    if (actorKeyword.length > 40) throw new ApiError(400, "操作者关键字不能超过40字");
    values.push(likePattern(actorKeyword));
    const placeholder = "$" + values.length;
    conditions.push("(l.actor_id ILIKE " + placeholder + " OR u.display_name ILIKE " + placeholder + ")");
  }
  const action = (query.action || "").trim();
  if (action) {
    if (action.length > 64) throw new ApiError(400, "动作筛选条件无效");
    values.push(action);
    conditions.push("l.action = $" + values.length);
  }
  const where = conditions.length ? " WHERE " + conditions.join(" AND ") : "";
  const source = " FROM audit_logs l LEFT JOIN users u ON u.user_id = l.actor_id";
  const totalResult = await getPool().query("SELECT count(*)::int AS total" + source + where, [...values]);
  const listResult = await getPool().query(
    "SELECT l.log_id::text AS log_id, l.actor_id, COALESCE(u.display_name, '') AS actor_name, l.actor_role, l.action, l.target_type, l.target_id, l.detail, l.created_at" +
    source + where + " ORDER BY l.created_at DESC, l.log_id DESC LIMIT $" + (values.length + 1) + " OFFSET $" + (values.length + 2),
    [...values, pageSize, (page - 1) * pageSize],
  );
  const actionsResult = await getPool().query("SELECT DISTINCT action FROM audit_logs ORDER BY action");
  const items = (listResult.rows as (QueryResultRow & {
    log_id: string;
    actor_id: string;
    actor_name: string;
    actor_role: string;
    action: string;
    target_type: string;
    target_id: string | null;
    detail: unknown;
    created_at: Date;
  })[]).map(row => ({
    log_id: row.log_id,
    actor_id: row.actor_id,
    actor_name: row.actor_name,
    actor_role: row.actor_role,
    action: row.action,
    target_type: row.target_type,
    target_id: row.target_id,
    detail: row.detail,
    created_at: new Date(row.created_at).toISOString(),
  }));
  return {
    items,
    total: Number((totalResult.rows[0] as { total?: number } | undefined)?.total ?? 0),
    page,
    pageSize,
    actions: actionsResult.rows.map(row => (row as { action: string }).action),
  };
}

/* 工作台概览: 积压与趋势按时区 Asia/Shanghai 统计日, 最久等待以分钟表示, 无积压时为 null */
export type AdminTrendPoint = { day: string; label: string; tasks: number; tickets: number };

/* 处理人候选: 供工单转派选择, 只返回可处理的员工角色, 不暴露多余字段 */
export type StaffCandidate = { user_id: string; display_name: string; role: Role };

export async function listStaffCandidates(actor: User): Promise<StaffCandidate[]> {
  requireAdminActor(actor);
  const result = await getPool().query(
    "SELECT user_id, display_name, role FROM users WHERE status = 'active' AND role <> 'user' ORDER BY role ASC, created_at ASC LIMIT 200",
  );
  return result.rows as StaffCandidate[];
}

export type AdminOverview = {
  role_label: string;
  tasks: {
    pending_review: number;
    running: number;
    total?: number;
    created_7d: number;
    completed_7d: number;
    oldest_pending_minutes: number | null;
  };
  tickets: {
    open: number;
    pending_accept: number;
    in_progress: number;
    need_info: number;
    oldest_accept_minutes: number | null;
    resolved_7d: number;
    /* 各类型的累计与未结束数量, 供工作台判断治理压力 */
    by_type: { type: TicketType; label: string; total: number; open: number }[];
  };
  reviews_7d: number;
  trend: AdminTrendPoint[];
  users?: { total: number; active: number; disabled: number; staff: number };
  audit?: { total: number; last_24h: number };
};

/* 最近 7 个自然日(含当日)的日期键, 与 SQL 侧的时区保持一致 */
function recentDays(count: number): { day: string; label: string }[] {
  const formatter = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" });
  const now = Date.now();
  const days: { day: string; label: string }[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const day = formatter.format(new Date(now - offset * 86400000));
    days.push({ day, label: day.slice(5).replace("-", "/") });
  }
  return days;
}

function minutesSince(value: unknown): number | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  if (!Number.isFinite(date.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
}

/* 工作台统计: 只读聚合, 审核员仅得到其职责范围内的队列数量, 管理员与开发者得到账号与审计概况 */
export async function loadAdminOverview(actor: User): Promise<AdminOverview> {
  requireAdminActorSafe(actor);
  const pool = getPool();
  const taskResult = await pool.query(
    "SELECT count(*)::int AS total,"
    + " count(*) FILTER (WHERE status = '待审核')::int AS pending_review,"
    + " count(*) FILTER (WHERE status IN ('待接单', '已接单', '进行中', '待确认'))::int AS running,"
    + " count(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS created_7d,"
    + " count(*) FILTER (WHERE status = '已完成' AND updated_at > now() - interval '7 days')::int AS completed_7d,"
    + " min(created_at) FILTER (WHERE status = '待审核') AS oldest_pending"
    + " FROM tasks",
  );
  const taskRow = (taskResult.rows[0] ?? {}) as { total?: number; pending_review?: number; running?: number; created_7d?: number; completed_7d?: number; oldest_pending?: Date };
  const ticketResult = await pool.query(
    "SELECT count(*)::int AS open,"
    + " count(*) FILTER (WHERE status = '待受理')::int AS pending_accept,"
    + " count(*) FILTER (WHERE status = '处理中')::int AS in_progress,"
    + " count(*) FILTER (WHERE status = '待补充')::int AS need_info,"
    + " count(*) FILTER (WHERE status = '已解决' AND resolved_at > now() - interval '7 days')::int AS resolved_7d,"
    + " min(created_at) FILTER (WHERE status = '待受理') AS oldest_accept"
    + " FROM tickets",
  );
  const ticketRow = (ticketResult.rows[0] ?? {}) as { open?: number; pending_accept?: number; in_progress?: number; need_info?: number; resolved_7d?: number; oldest_accept?: Date };
  const days = recentDays(7);
  const [ticketTypes, taskTrend, ticketTrend, reviewResult] = await Promise.all([
    pool.query(
      "SELECT type, count(*)::int AS total, count(*) FILTER (WHERE status IN ('待受理', '处理中', '待补充'))::int AS open FROM tickets GROUP BY type",
    ),
    pool.query("SELECT to_char((created_at AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS day, count(*)::int AS count FROM tasks WHERE created_at > now() - interval '8 days' GROUP BY 1"),
    pool.query("SELECT to_char((created_at AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS day, count(*)::int AS count FROM tickets WHERE created_at > now() - interval '8 days' GROUP BY 1"),
    pool.query("SELECT count(*)::int AS total FROM task_reviews WHERE created_at > now() - interval '7 days'"),
  ]);
  const taskByDay = new Map((taskTrend.rows as { day: string; count: number }[]).map(row => [row.day, Number(row.count)]));
  const ticketByDay = new Map((ticketTrend.rows as { day: string; count: number }[]).map(row => [row.day, Number(row.count)]));
  const overview: AdminOverview = {
    role_label: ROLE_LABELS[actor.role],
    tasks: {
      pending_review: Number(taskRow.pending_review ?? 0),
      running: Number(taskRow.running ?? 0),
      created_7d: Number(taskRow.created_7d ?? 0),
      completed_7d: Number(taskRow.completed_7d ?? 0),
      oldest_pending_minutes: minutesSince(taskRow.oldest_pending),
    },
    tickets: {
      open: Number(ticketRow.open ?? 0),
      pending_accept: Number(ticketRow.pending_accept ?? 0),
      in_progress: Number(ticketRow.in_progress ?? 0),
      need_info: Number(ticketRow.need_info ?? 0),
      oldest_accept_minutes: minutesSince(ticketRow.oldest_accept),
      resolved_7d: Number(ticketRow.resolved_7d ?? 0),
      by_type: (ticketTypes.rows as { type: TicketType; total: number; open: number }[])
        .filter(row => row.type in TICKET_TYPE_LABELS)
        .map(row => ({ type: row.type, label: TICKET_TYPE_LABELS[row.type], total: Number(row.total) || 0, open: Number(row.open) || 0 }))
        .sort((a, b) => b.open - a.open || b.total - a.total),
    },
    reviews_7d: Number((reviewResult.rows[0] as { total?: number } | undefined)?.total ?? 0),
    trend: days.map(item => ({ ...item, tasks: taskByDay.get(item.day) ?? 0, tickets: ticketByDay.get(item.day) ?? 0 })),
  };
  if (actor.role === "admin" || actor.role === "developer") {
    overview.tasks.total = Number(taskRow.total ?? 0);
    const userResult = await pool.query(
      "SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'active')::int AS active, count(*) FILTER (WHERE status = 'disabled')::int AS disabled, count(*) FILTER (WHERE role IN ('reviewer', 'admin', 'developer'))::int AS staff FROM users",
    );
    const userRow = (userResult.rows[0] ?? {}) as { total?: number; active?: number; disabled?: number; staff?: number };
    overview.users = {
      total: Number(userRow.total ?? 0),
      active: Number(userRow.active ?? 0),
      disabled: Number(userRow.disabled ?? 0),
      staff: Number(userRow.staff ?? 0),
    };
    const auditResult = await pool.query(
      "SELECT count(*)::int AS total, count(*) FILTER (WHERE created_at > now() - interval '24 hours')::int AS last_24h FROM audit_logs",
    );
    const auditRow = (auditResult.rows[0] ?? {}) as { total?: number; last_24h?: number };
    overview.audit = { total: Number(auditRow.total ?? 0), last_24h: Number(auditRow.last_24h ?? 0) };
  }
  return overview;
}

/* 工作台面向审核员及以上, 不能沿用账号管理只允许管理员与开发者的断言 */
function requireAdminActorSafe(actor: User): void {
  if (actor.role !== "reviewer" && actor.role !== "admin" && actor.role !== "developer") {
    throw new ApiError(403, "无权访问管理端");
  }
}
