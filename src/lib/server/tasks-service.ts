import { randomBytes } from "node:crypto";
import type { PoolClient, QueryResultRow } from "pg";
import { getPool, withClient } from "./db";
import { ApiError } from "./api";
import { writeAudit } from "./audit";
import { ORDER_ID_PREFIX, ORDER_ID_RANDOM_BYTES } from "./config";
import { canUseBusiness } from "../roles";
import { TASK_STATUS, validateDraft, type Task, type TaskDraft, type TaskStatus, type TaskType, type User } from "../tasks";
import { parseTaskDraft } from "./tasks/validation";
import { recordTaskEvent, type TaskEventAction } from "./tasks/events";
import { safeNotifyEvent } from "./notify-events";
import { ensureTaskConversation } from "./message-service";
import { isSettingEnabled } from "./settings";

/* 服务层任务业务: 授权, 参数校验, 原子接单与状态迁移全部在服务端强制执行, 不信任客户端判断。
   状态机: 待审核 -> 待接单 -> 已接单 -> 进行中 -> 待确认 -> 已完成;
   审核驳回走 待审核 -> 已驳回, 发布者修改后回到 待审核; 取消一律进入 已取消。
   作者: XiKeOx */

const S = TASK_STATUS;

type TaskRow = QueryResultRow & {
  order_id: string;
  title: string;
  order_type: TaskType;
  publisher_id: string;
  publisher_name: string;
  taker_id: string | null;
  taker_name: string | null;
  pickup_location: string;
  delivery_location: string;
  expect_time: Date;
  fee: string;
  /* 列表查询不选取物品说明与送达凭证, 因此这两列允许为空缺 */
  item_note?: string | null;
  status: TaskStatus;
  proof_url?: string | null;
  cancel_reason: string | null;
  cancel_by: string | null;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

const TASK_COLUMNS =
  "t.order_id, t.title, t.order_type, t.publisher_id, p.display_name AS publisher_name, t.taker_id, k.display_name AS taker_name, t.pickup_location, t.delivery_location, t.expect_time, t.fee, t.item_note, t.status, t.proof_url, t.cancel_reason, t.cancel_by, t.review_note, t.reviewed_by, t.reviewed_at, t.created_at, t.updated_at";

/* 列表按契约不返回送达凭证与物品说明: 凭证是最大 5MB 的 data URL,
   物品说明属于只对参与者开放的隐私字段, 需要时由详情接口按可见性返回 */
const TASK_COLUMNS_LIST = TASK_COLUMNS.replace(", t.proof_url", "").replace(", t.item_note", "");

/* 管理端列表保留除送达凭证外的全部字段: 凭证是最大 5MB 的 data URL, 列表不携带, 需要时按编号取详情 */
const TASK_COLUMNS_ADMIN = TASK_COLUMNS.replace(", t.proof_url", "");

const TASK_SOURCE = " FROM tasks t JOIN users p ON p.user_id = t.publisher_id LEFT JOIN users k ON k.user_id = t.taker_id";

const SELECT_TASK = "SELECT " + TASK_COLUMNS + TASK_SOURCE;

const SELECT_TASK_LIST = "SELECT " + TASK_COLUMNS_LIST + TASK_SOURCE;

const SELECT_TASK_ADMIN = "SELECT " + TASK_COLUMNS_ADMIN + TASK_SOURCE;

function toTask(row: TaskRow): Task {
  return {
    order_id: row.order_id,
    title: row.title,
    order_type: row.order_type,
    publisher_id: row.publisher_id,
    publisher_name: row.publisher_name,
    taker_id: row.taker_id,
    taker_name: row.taker_name,
    pickup_location: row.pickup_location,
    delivery_location: row.delivery_location,
    expect_time: row.expect_time.toISOString(),
    fee: Number(row.fee),
    item_note: row.item_note ?? undefined,
    status: row.status,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    proof_url: row.proof_url ?? undefined,
    cancel_reason: row.cancel_reason ?? undefined,
    cancel_by: row.cancel_by ?? undefined,
    review_note: row.review_note ?? undefined,
    reviewed_by: row.reviewed_by ?? undefined,
    reviewed_at: row.reviewed_at ? row.reviewed_at.toISOString() : undefined,
  };
}

/* 全字段可见范围: 任务参与者, 管理员与开发者; 审核员仅对处于待审核的任务可见全字段。
   其余情况按公共视图, 隐藏物品说明, 送达凭证, 取消信息与审核结论 */
function seesFullTask(row: TaskRow, user: User): boolean {
  if (row.publisher_id === user.user_id) return true;
  if (row.taker_id !== null && row.taker_id === user.user_id) return true;
  if (user.role === "admin" || user.role === "developer") return true;
  return user.role === "reviewer" && row.status === S.pendingReview;
}

function toPublicTask(task: Task): Task {
  return {
    order_id: task.order_id,
    title: task.title,
    order_type: task.order_type,
    publisher_id: task.publisher_id,
    publisher_name: task.publisher_name,
    taker_id: task.taker_id,
    taker_name: task.taker_name,
    pickup_location: task.pickup_location,
    delivery_location: task.delivery_location,
    expect_time: task.expect_time,
    fee: task.fee,
    status: task.status,
    created_at: task.created_at,
    updated_at: task.updated_at,
  };
}

function viewTask(row: TaskRow, user: User): Task {
  return seesFullTask(row, user) ? toTask(row) : toPublicTask(toTask(row));
}

/* 账号状态与业务能力: 发布与接单仅限普通用户与开发者, 且须账号正常且已通过校内认证 */
function requireActive(user: User): void {
  if (user.status !== "active") throw new ApiError(403, "账号已停用，仅可提交申诉与查看本人信息");
}

function requireBusiness(user: User, action: string): void {
  if (!canUseBusiness(user.role)) throw new ApiError(403, "仅普通用户与开发者可以" + action);
  requireActive(user);
  if (!user.verified) throw new ApiError(403, "账号尚未认证，暂时不能执行此操作");
}

/* 维护模式: 限制普通用户的新建与提交, 开发者不受影响 */
async function requireNotMaintenance(user: User): Promise<void> {
  if (user.role === "developer") return;
  if (await isSettingEnabled("maintenance.enabled")) throw new ApiError(503, "系统维护中, 暂时不能发布或接单");
}

function requireAdminActor(user: User): void {
  if (user.role !== "admin" && user.role !== "developer") throw new ApiError(403, "无权执行此操作");
  requireActive(user);
}

/* 关键字按字面量匹配: 去掉 ILIKE 通配符后再拼装模式串, 避免用户输入扩大匹配范围 */
function likePattern(value: string): string {
  return "%" + value.replace(/[%_]/g, "") + "%";
}

export async function listTasks(scope: "market" | "mine", user: User): Promise<Task[]> {
  requireActive(user);
  /* 权限矩阵: 审核员与管理员不浏览任务大厅, 其任务可见范围由审核队列与管理端接口提供 */
  if (scope === "market" && !canUseBusiness(user.role)) throw new ApiError(403, "审核员与管理员不参与任务大厅");
  const pool = getPool();
  const result = scope === "market"
    ? await pool.query(SELECT_TASK_LIST + " WHERE t.status = $1 AND t.expect_time > now() ORDER BY t.created_at DESC LIMIT 200", [S.open])
    : await pool.query(SELECT_TASK_LIST + " WHERE t.publisher_id = $1 OR t.taker_id = $2 ORDER BY t.updated_at DESC LIMIT 200", [user.user_id, user.user_id]);
  return (result.rows as unknown as TaskRow[]).map(row => viewTask(row, user));
}

export async function getTaskView(id: string, user: User): Promise<Task> {
  const result = await getPool().query(SELECT_TASK + " WHERE t.order_id = $1", [id]);
  const row = result.rows[0] as TaskRow | undefined;
  if (!row) throw new ApiError(404, "任务不存在或已经移除，请刷新后重试");
  return viewTask(row, user);
}

/* 审核与处置场景: 审核员处理举报或争议时需查看目标任务完整内容, 不受任务状态限制 */
/* 参与方联系对方: 复用任务会话, 首次进入时建立发布者与接单者的会话 */
export async function openTaskConversation(id: string, user: User): Promise<{ conversation_id: string }> {
  requireActive(user);
  const result = await getPool().query("SELECT order_id, title, status, publisher_id, taker_id FROM tasks WHERE order_id = $1", [id]);
  const row = result.rows[0] as { order_id: string; title: string; status: TaskStatus; publisher_id: string; taker_id: string | null } | undefined;
  if (!row) throw new ApiError(404, "任务不存在或已经移除，请刷新后重试");
  if (row.publisher_id !== user.user_id && row.taker_id !== user.user_id) {
    throw new ApiError(403, "只有任务参与方可以联系对方");
  }
  if (!row.taker_id) throw new ApiError(409, "任务还没有接单者，暂时无法联系对方");
  const conversationId = await ensureTaskConversation(row.order_id, row.publisher_id, row.taker_id, "任务会话 " + row.title);
  return { conversation_id: conversationId };
}

export async function getTaskForModeration(id: string, user: User): Promise<Task> {
  if (user.status !== "active" || (user.role !== "reviewer" && user.role !== "admin" && user.role !== "developer")) {
    throw new ApiError(403, "无权查看任务审核信息");
  }
  const result = await getPool().query(SELECT_TASK + " WHERE t.order_id = $1", [id]);
  const row = result.rows[0] as TaskRow | undefined;
  if (!row) throw new ApiError(404, "任务不存在或已经移除，请刷新后重试");
  return toTask(row);
}

export async function createTask(draft: TaskDraft, user: User): Promise<Task> {
  requireBusiness(user, "发布任务");
  await requireNotMaintenance(user);
  const safe = parseTaskDraft(draft);
  const first = Object.values(validateDraft(safe))[0];
  if (first) throw new ApiError(400, first);
  const title = safe.title.trim();
  const itemNote = (safe.item_note || "").trim() || null;
  const expectTime = new Date(Date.parse(safe.expect_time));
  const orderId = ORDER_ID_PREFIX + randomBytes(ORDER_ID_RANDOM_BYTES).toString("hex").toUpperCase();
  const reviewEnabled = await isSettingEnabled("feature.task.review");
  const initialStatus = reviewEnabled ? S.pendingReview : S.open;
  await withClient(async client => {
    await client.query("BEGIN");
    try {
      /* 前置审核开启时进入待审核, 关闭时直接进入任务大厅; 事件与任务同事务写入 */
      await client.query(
        "INSERT INTO tasks (order_id, title, order_type, publisher_id, pickup_location, delivery_location, expect_time, fee, item_note, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
        [orderId, title, safe.order_type, user.user_id, safe.pickup_location, safe.delivery_location, expectTime, safe.fee, itemNote, initialStatus],
      );
      await recordTaskEvent({ orderId, actorId: user.user_id, action: "create", toStatus: initialStatus, detail: { review: reviewEnabled } }, client);
      await client.query("COMMIT");
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
      if ((error as { code?: string }).code === "23505") throw new ApiError(409, "任务编号生成冲突，请重试");
      throw error;
    }
  });
  if (reviewEnabled) {
    await safeNotifyEvent("task.submitted", { title: "新任务待审核", body: "任务「" + title + "」已提交, 等待审核", refType: "task", refId: orderId }, { publisherId: user.user_id, operatorId: user.user_id });
  }
  return getTaskView(orderId, user);
}

/* 接单未命中时区分不存在, 接自己发布的任务与状态已变化三种原因 */
async function claimRejection(client: PoolClient, id: string, user: User): Promise<ApiError> {
  const detail = await client.query(SELECT_TASK + " WHERE t.order_id = $1", [id]);
  const row = detail.rows[0] as TaskRow | undefined;
  if (!row) return new ApiError(404, "任务不存在或已经移除，请刷新后重试");
  if (row.publisher_id === user.user_id) return new ApiError(403, "不能接取自己发布的任务");
  if (row.taker_id === user.user_id) return new ApiError(409, "你已经接取了该任务");
  /* 超过期望送达时间的任务不再允许接单, 由超时治理自动下架 */
  if (row.status === S.open && row.expect_time.getTime() <= Date.now()) return new ApiError(409, "任务已超过期望送达时间，无法接单");
  return new ApiError(409, "任务状态已变化，请刷新后重试");
}

export async function claimTask(id: string, user: User): Promise<Task> {
  requireBusiness(user, "接单");
  await requireNotMaintenance(user);
  /* 原子接单: 单条 UPDATE 在锁住目标行的同时完成身份与状态校验,
     并发请求中只有一条能命中 WHERE 条件, 从而保证同一任务只被接一次 */
  const task = await withClient(async client => {
    await client.query("BEGIN");
    try {
      const updated = await client.query(
        "UPDATE tasks SET taker_id = $1, status = $2, updated_at = now() WHERE order_id = $3 AND status = $4 AND taker_id IS NULL AND publisher_id <> $5 AND expect_time > now() RETURNING order_id",
        [user.user_id, S.claimed, id, S.open, user.user_id],
      );
      if (updated.rowCount === 0) throw await claimRejection(client, id, user);
      await recordTaskEvent({ orderId: id, actorId: user.user_id, action: "claim", fromStatus: S.open, toStatus: S.claimed }, client);
      /* 同一事务内读回本次变更, 避免把另一请求的结果当作本次响应 */
      const detail = await client.query<TaskRow>(SELECT_TASK + " WHERE t.order_id = $1", [id]);
      const claimed = viewTask(detail.rows[0], user);
      await client.query("COMMIT");
      return claimed;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
      throw error;
    }
  });
  await safeNotifyEvent("task.claimed", { title: "任务已被接单", body: "任务「" + task.title + "」已被接单", refType: "task", refId: task.order_id }, { publisherId: task.publisher_id, takerId: task.taker_id, operatorId: user.user_id });
  if (task.taker_id) {
    try { await ensureTaskConversation(task.order_id, task.publisher_id, task.taker_id, "任务会话 " + task.title); } catch { /* 会话建立失败不影响接单 */ }
  }
  return task;
}

/* 通用状态迁移: 事务内锁定任务行, 由 guard 校验当前身份与状态, 再执行更新; updated_at 由服务层统一刷新 */
async function transitionTask(
  id: string,
  user: User,
  guard: (row: TaskRow) => void,
  setClause: string,
  params: unknown[],
  event: { action: TaskEventAction; toStatus: TaskStatus; detail?: Record<string, unknown> },
): Promise<Task> {
  requireActive(user);
  return withClient(async client => {
    await client.query("BEGIN");
    try {
      /* SELECT_TASK 含 LEFT JOIN users k,直接 FOR UPDATE 会锁到可空侧而被 PostgreSQL 拒绝(0A000),
         这里只锁 tasks 表自身, 已接单任务 k 有值也仍只锁主表 */
      const locked = await client.query(SELECT_TASK + " WHERE t.order_id = $1 FOR UPDATE OF t", [id]);
      const row = locked.rows[0] as TaskRow | undefined;
      if (!row) throw new ApiError(404, "任务不存在或已经移除，请刷新后重试");
      guard(row);
      const fromStatus = row.status;
      await client.query("UPDATE tasks SET " + setClause + ", updated_at = now() WHERE order_id = $" + (params.length + 1), [...params, id]);
      await recordTaskEvent({ orderId: id, actorId: user.user_id, action: event.action, fromStatus, toStatus: event.toStatus, detail: event.detail }, client);
      /* 在释放行锁前读取本次变更结果, 避免把另一请求的新状态作为本次响应返回 */
      const updated = await client.query<TaskRow>(SELECT_TASK + " WHERE t.order_id = $1", [id]);
      const task = viewTask(updated.rows[0], user);
      await client.query("COMMIT");
      return task;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
      throw error;
    }
  });
}

export async function startTask(id: string, user: User): Promise<Task> {
  const task = await transitionTask(id, user, row => {
    if (row.taker_id !== user.user_id) throw new ApiError(403, "只有接单者可以开始配送");
    if (row.status !== S.claimed) throw new ApiError(409, "任务状态已变化，请刷新后重试");
  }, "status = $1", [S.running], { action: "start", toStatus: S.running });
  await safeNotifyEvent("task.delivery_started", { title: "任务开始配送", body: "任务「" + task.title + "」已开始配送", refType: "task", refId: task.order_id }, { publisherId: task.publisher_id, takerId: task.taker_id, operatorId: user.user_id });
  return task;
}

export async function deliverTask(id: string, user: User, proofDataUrl: string): Promise<Task> {
  if (typeof proofDataUrl !== "string" || !proofDataUrl.startsWith("data:image/")) throw new ApiError(400, "送达凭证格式不正确");
  const task = await transitionTask(id, user, row => {
    if (row.taker_id !== user.user_id) throw new ApiError(403, "只有接单者可以提交送达凭证");
    if (row.status !== S.running) throw new ApiError(409, "任务状态已变化，请刷新后重试");
  }, "status = $1, proof_url = $2", [S.awaitingConfirm, proofDataUrl], { action: "deliver", toStatus: S.awaitingConfirm, detail: { proof: true } });
  await safeNotifyEvent("task.delivered", { title: "收到送达凭证", body: "任务「" + task.title + "」已提交送达凭证, 请及时确认", refType: "task", refId: task.order_id }, { publisherId: task.publisher_id, takerId: task.taker_id, operatorId: user.user_id });
  return task;
}

export async function confirmTask(id: string, user: User): Promise<Task> {
  const task = await transitionTask(id, user, row => {
    if (row.publisher_id !== user.user_id) throw new ApiError(403, "只有发布者可以确认完成");
    if (row.status !== S.awaitingConfirm) throw new ApiError(409, "任务状态已变化，请刷新后重试");
    if (!row.proof_url) throw new ApiError(409, "缺少送达凭证，暂时无法确认完成");
  }, "status = $1", [S.done], { action: "confirm", toStatus: S.done });
  await safeNotifyEvent("task.confirmed", { title: "任务已完成", body: "任务「" + task.title + "」已由发布者确认完成", refType: "task", refId: task.order_id }, { publisherId: task.publisher_id, takerId: task.taker_id, operatorId: user.user_id });
  return task;
}

export async function cancelTask(id: string, user: User, reason: string): Promise<Task> {
  const trimmed = (typeof reason === "string" ? reason : "").trim();
  if (!trimmed || trimmed.length > 200) throw new ApiError(400, "请填写1到200字的取消原因");
  const task = await transitionTask(id, user, row => {
    const owner = row.publisher_id === user.user_id;
    const taker = row.taker_id === user.user_id;
    /* 发布者可以在待审核与待接单阶段取消, 已接单阶段发布者与接单者都可以取消 */
    if (owner && (row.status === S.pendingReview || row.status === S.open)) return;
    if ((owner || taker) && row.status === S.claimed) return;
    if (!owner && !taker) throw new ApiError(403, "只有任务参与者可以取消任务");
    throw new ApiError(409, "当前任务状态不允许取消，请刷新后检查任务状态");
  }, "status = $1, cancel_reason = $2, cancel_by = $3", [S.cancelled, trimmed, user.user_id], { action: "cancel", toStatus: S.cancelled, detail: { reason: trimmed } });
  await safeNotifyEvent("task.cancelled", { title: "任务已取消", body: "任务「" + task.title + "」已取消", refType: "task", refId: task.order_id }, { publisherId: task.publisher_id, takerId: task.taker_id, operatorId: user.user_id });
  return task;
}

/* 待审核任务的修正与被驳回任务的重新提交: 校验与发布一致, 修改后统一回到待审核并清空上次审核结论 */
export async function updateRejectedTask(id: string, draft: TaskDraft, user: User): Promise<Task> {
  const safe = parseTaskDraft(draft);
  const first = Object.values(validateDraft(safe))[0];
  if (first) throw new ApiError(400, first);
  const title = safe.title.trim();
  const itemNote = (safe.item_note || "").trim() || null;
  const expectTime = new Date(Date.parse(safe.expect_time));
  let previousStatus: TaskStatus = S.rejected;
  const task = await transitionTask(id, user, row => {
    previousStatus = row.status;
    if (row.publisher_id !== user.user_id) throw new ApiError(403, "只有发布者可以修改任务");
    if (row.status !== S.rejected && row.status !== S.pendingReview) throw new ApiError(409, "只有待审核或已被驳回的任务可以修改");
  }, "title = $1, order_type = $2, pickup_location = $3, delivery_location = $4, expect_time = $5, fee = $6, item_note = $7, status = $8, review_note = NULL, reviewed_by = NULL, reviewed_at = NULL", [
    title, safe.order_type, safe.pickup_location, safe.delivery_location, expectTime, safe.fee, itemNote, S.pendingReview,
  ], { action: "update", toStatus: S.pendingReview, detail: { resubmitted: previousStatus === S.rejected } });
  /* 已驳回任务重新提交时通知审核队列, 待审核期间的修正不重复提醒 */
  if (previousStatus === S.rejected) {
    await safeNotifyEvent("task.submitted", { title: "新任务待审核", body: "任务「" + title + "」已重新提交, 等待审核", refType: "task", refId: task.order_id, dedupeKey: String(Date.now()) }, { publisherId: user.user_id, operatorId: user.user_id });
  }
  return task;
}

export type AdminTaskFilter = { status?: TaskStatus | null; keyword?: string | null; page: number; pageSize: number };

export type AdminTaskPage = { items: Task[]; total: number; page: number; pageSize: number };

export async function listAdminTasks(filter: AdminTaskFilter, actor: User): Promise<AdminTaskPage> {
  requireAdminActor(actor);
  const params: unknown[] = [];
  const where: string[] = [];
  if (filter.status) {
    params.push(filter.status);
    where.push("t.status = $" + params.length);
  }
  const keyword = (filter.keyword || "").trim();
  if (keyword) {
    params.push(likePattern(keyword));
    const slot = "$" + params.length;
    where.push("(t.title ILIKE " + slot + " OR t.order_id ILIKE " + slot + " OR t.publisher_id ILIKE " + slot
      + " OR p.display_name ILIKE " + slot + " OR t.taker_id ILIKE " + slot + " OR k.display_name ILIKE " + slot + ")");
  }
  const condition = where.length ? " WHERE " + where.join(" AND ") : "";
  const counted = await getPool().query("SELECT count(*)::int AS total" + TASK_SOURCE + condition, params);
  const total = Number((counted.rows[0] as { total: number }).total);
  const sql = SELECT_TASK_ADMIN + condition + " ORDER BY t.created_at DESC LIMIT $" + (params.length + 1) + " OFFSET $" + (params.length + 2);
  const result = await getPool().query(sql, [...params, filter.pageSize, (filter.page - 1) * filter.pageSize]);
  return {
    items: (result.rows as unknown as TaskRow[]).map(row => viewTask(row, actor)),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

/* 管理端强制取消与软删除共用同一迁移: 保留原 taker_id 与取消原因, cancel_by 记录操作的管理员 */
async function adminCancel(
  id: string,
  reason: string,
  actor: User,
  action: string,
  allowCancelled: boolean,
): Promise<Task> {
  requireAdminActor(actor);
  /* 服务层独立校验原因, 不依赖调用方是否已经归一化 */
  const trimmed = (typeof reason === "string" ? reason : "").trim();
  if (!trimmed || trimmed.length > 200) throw new ApiError(400, "请填写1到200字的原因");
  const task = await withClient(async client => {
    await client.query("BEGIN");
    try {
      const locked = await client.query(SELECT_TASK + " WHERE t.order_id = $1 FOR UPDATE OF t", [id]);
      const row = locked.rows[0] as TaskRow | undefined;
      if (!row) throw new ApiError(404, "任务不存在或已经移除，请刷新后重试");
      if (row.status === S.done) throw new ApiError(409, "已完成的任务不能强制取消");
      if (row.status === S.cancelled && !allowCancelled) throw new ApiError(409, "任务已是已取消状态，无需重复操作");
      await client.query(
        "UPDATE tasks SET status = $1, cancel_reason = $2, cancel_by = $3, updated_at = now() WHERE order_id = $4",
        [S.cancelled, trimmed, actor.user_id, id],
      );
      await recordTaskEvent({ orderId: id, actorId: actor.user_id, action: "cancel", fromStatus: row.status, toStatus: S.cancelled, detail: { reason: trimmed, admin: true } }, client);
      await writeAudit({
        actorId: actor.user_id,
        actorRole: actor.role,
        action,
        targetType: "task",
        targetId: id,
        detail: { reason: trimmed, fromStatus: row.status, publisherId: row.publisher_id, takerId: row.taker_id, cancelBy: actor.user_id },
      }, client);
      const updated = await client.query<TaskRow>(SELECT_TASK + " WHERE t.order_id = $1", [id]);
      const changed = viewTask(updated.rows[0], actor);
      await client.query("COMMIT");
      return changed;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* 回滚失败时仅保留原异常 */ }
      throw error;
    }
  });
  await safeNotifyEvent("task.cancelled", { title: "任务已被下架", body: "任务「" + task.title + "」已被管理端取消", refType: "task", refId: task.order_id }, { publisherId: task.publisher_id, takerId: task.taker_id, operatorId: actor.user_id });
  return task;
}

export async function forceCancelTask(id: string, reason: string, actor: User): Promise<Task> {
  return adminCancel(id, reason, actor, "task.force-cancel", false);
}

/* 软删除: 数据库不提供物理删除, 以强制取消的方式下架并保留审计与取消原因 */
export async function softDeleteTask(id: string, reason: string, actor: User): Promise<Task> {
  return adminCancel(id, reason, actor, "task.delete", true);
}
